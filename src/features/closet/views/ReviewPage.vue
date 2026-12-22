<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import TopToolbar from '../../../components/TopToolbar.vue';
import OpenDesignModal from '../../../components/OpenDesignModal.vue';
import FooterBar from '../../../components/FooterBar.vue';
import MaterialSelectionForm from '../components/materials/MaterialSelectionForm.vue';
import { useClosetStore } from '../../../stores/useClosetStore';
import { useAppStore } from '../../../stores/useAppStore';
import { useHistoryStore } from '../../../stores/useHistoryStore';
import { useSaveCloset } from '../../../composables/useSaveCloset';
import {
  computeHiddenMaterialDefaultsPatch,
  getFilteredCustomPartMaterials,
  getFilteredDoorFinishMaterials,
  getFilteredDoorTypes,
  hasCabinetsWithDoors,
  hasCustomParts,
  hasGlassDoorCabinets,
  resolveAutoCustomPartGrain,
  resolveAutoDoorGrain,
  validateFormCompleteness,
} from '../../../composables/useMaterialHelpers';
import { buildClosetDetailsReport } from '../domain/closetDetailsReport';
import { findMatchingSierraOrder, type MatchedSierraOrder } from '../domain/sierraCartMapper';
import { downloadClosetDetailsPdf } from '../utils/generateClosetDetailsPdf';
import { sendClosetToCart } from '../utils/sendClosetToCart';
import ClosetService from '../../../services/ClosetService';
import { FileText, Layers, ShoppingCart, X } from 'lucide-vue-next';
import { toast } from 'vue-sonner';

const closet = useClosetStore();
const appStore = useAppStore();
const historyStore = useHistoryStore();
const { saveStatus, handleSaveDesign, isOpenModalOpen, openDesignModal, closeDesignModal } = useSaveCloset();

const orderId = computed(() => closet.currentClosetId || 'new-order');
const displayName = computed(() => closet.currentClosetName || 'Closet Order');

const isFormValid = computed(() => {
  return validateFormCompleteness(closet.materials, closet.towers, closet.catalogCategories);
});

const isResettingAfterSend = ref(false);

function syncMaterialDefaultsAndConstraints() {
  if (isResettingAfterSend.value || !closet.roomComponents) return;

  const patch: Record<string, any> = computeHiddenMaterialDefaultsPatch(
    closet.materials,
    closet.towers,
    closet.roomComponents,
    closet.catalogCategories
  );

  // Enforce allowed Door Type / Door Material restrictions if visible
  if (hasCabinetsWithDoors(closet.towers) && !patch._autoDoorDefaults) {
    const currentDoorType = patch.door_types !== undefined ? patch.door_types : closet.materials?.door_types;
    if (currentDoorType) {
      const allowedTypes = getFilteredDoorTypes(closet.roomComponents?.door_types || []);
      if (!allowedTypes.some((dt: any) => dt.id === currentDoorType.id)) {
        patch.door_types = null;
        patch.door_finish_materials = null;
        patch.door_finish_material_colors = null;
        patch.grains = null;
      } else {
        const currentDoorMat =
          patch.door_finish_materials !== undefined
            ? patch.door_finish_materials
            : closet.materials?.door_finish_materials;
        if (currentDoorMat) {
          const allowedMats = getFilteredDoorFinishMaterials(
            currentDoorType,
            closet.roomComponents?.door_finish_materials || []
          );
          if (!allowedMats.some((m: any) => m.id === currentDoorMat.id)) {
            patch.door_finish_materials = null;
            patch.door_finish_material_colors = null;
            patch.grains = null;
          }
        }
      }
    }

    // Ensure Door Grain stays auto-synced when Door Color is present
    const effectiveDoorColor =
      patch.door_finish_material_colors !== undefined
        ? patch.door_finish_material_colors
        : closet.materials?.door_finish_material_colors;
    if (effectiveDoorColor) {
      const expectedGrain = resolveAutoDoorGrain(effectiveDoorColor, closet.roomComponents?.grains || []);
      if (expectedGrain && closet.materials?.grains?.id !== expectedGrain.id) {
        patch.grains = expectedGrain;
      }
    }
  }

  // Enforce allowed Custom Parts Material & auto-sync Custom Parts Grain when custom parts exist
  if (hasCustomParts(closet.towers) && closet.customPartMaterials?.length > 0 && closet.materials?.custom_part_material) {
    const allowedPartMats = getFilteredCustomPartMaterials(closet.customPartMaterials);
    const currentPartMat = closet.materials.custom_part_material;
    if (!allowedPartMats.some((m: any) => m.id === currentPartMat.id)) {
      patch.custom_part_material = null;
      patch.custom_part_material_color = null;
      patch.custom_part_grain = null;
    } else if (closet.materials?.custom_part_material_color) {
      const expectedPartGrain = resolveAutoCustomPartGrain(
        closet.materials.custom_part_material_color,
        currentPartMat
      );
      if (expectedPartGrain && closet.materials?.custom_part_grain?.id !== expectedPartGrain.id) {
        patch.custom_part_grain = expectedPartGrain;
      }
    }
  }

  // Ensure Glass Door Grain stays auto-synced when Glass Door Color is present
  if (hasGlassDoorCabinets(closet.towers) && closet.materials?.glass_door_material_colors) {
    const expectedGlassGrain = resolveAutoDoorGrain(
      closet.materials.glass_door_material_colors,
      closet.roomComponents?.grains || []
    );
    if (expectedGlassGrain && closet.materials?.glass_door_grain?.id !== expectedGlassGrain.id) {
      patch.glass_door_grain = expectedGlassGrain;
    }
  }

  if (Object.keys(patch).length > 0) {
    closet.setMaterials(patch);
  }
}

watch(
  [() => closet.roomComponents, () => closet.customPartMaterials, () => closet.towers, () => closet.catalogCategories],
  () => {
    syncMaterialDefaultsAndConstraints();
  },
  { immediate: true, deep: true }
);

onMounted(async () => {
  appStore.setStep('review');
  await Promise.all([
    closet.loadRoomComponents(),
    closet.loadCustomPartMaterials(),
    closet.loadCatalogs(),
    closet.loadCustomParts(),
  ]);
  await closet.loadCustomPartMaterialsForTowers?.();
  syncMaterialDefaultsAndConstraints();
});

function onMaterialUpdate(key: string, value: any) {
  closet.updateMaterial(key, value);
}

const isGeneratingDetailsPdf = ref(false);
const isSendingToCart = ref(false);
const actionError = ref('');
const showOrderChoiceDialog = ref(false);
const matchedExistingOrder = ref<MatchedSierraOrder | null>(null);

async function handleDownloadClosetDetailsPdf() {
  if (!isFormValid.value || isGeneratingDetailsPdf.value) return;

  actionError.value = '';
  isGeneratingDetailsPdf.value = true;
  try {
    if (!closet.catalogCategories || closet.catalogCategories.length === 0) {
      await closet.loadCatalogs();
    }
    if (!closet.customParts || closet.customParts.length === 0) {
      await closet.loadCustomParts();
    }
    if (!closet.customPartMaterials || closet.customPartMaterials.length === 0) {
      await closet.loadCustomPartMaterials();
    }
    await closet.loadCustomPartMaterialsForTowers?.();

    const report = buildClosetDetailsReport({
      closetName: displayName.value,
      orderId: orderId.value,
      towers: closet.towers,
      materials: closet.materials,
      catalogCategories: closet.catalogCategories,
      customParts: closet.customParts,
      customPartMaterials: closet.customPartMaterials,
      customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
    });

    const filename = downloadClosetDetailsPdf(report);
    toast.success('Closet Details PDF downloaded', {
      description: filename,
    });
  } catch (err: any) {
    const message = err?.message || 'Please try again';
    actionError.value = `Failed to generate Closet Details PDF: ${message}`;
    toast.error('Failed to generate Closet Details PDF', {
      description: message,
    });
  } finally {
    isGeneratingDetailsPdf.value = false;
  }
}

function handleGenerateDrawings() {
  if (!isFormValid.value) return;
  toast.info('Generate Drawings', {
    description: '3D PDF drawing generation will be implemented next.',
  });
}

async function executeSendToCart(targetOrderId: string | null) {
  isSendingToCart.value = true;
  showOrderChoiceDialog.value = false;
  try {
    const result = await sendClosetToCart({
      closetId: closet.currentClosetId,
      targetOrderId,
      orderName: displayName.value,
      roomName: displayName.value,
      closetName: displayName.value,
      towers: closet.towers,
      materials: closet.materials,
      catalogCategories: closet.catalogCategories,
      customParts: closet.customParts,
      customPartMaterials: closet.customPartMaterials,
      customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
    });

    const formattedTotal = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(result.totalPrice);

    // Clear active workspace (title, cabinets, custom parts, room) while keeping saved design in DB & Open Design
    isResettingAfterSend.value = true;
    await closet.startNewDesign();

    toast.success(result.wasUpdate ? 'Updated Sierra Order' : 'Sent to Sierra Cart', {
      description: `${result.itemCount} ${result.itemCount === 1 ? 'item' : 'items'} (${formattedTotal}) ${result.wasUpdate ? 'updated in' : 'added to'} cart. Redirecting...`,
    });

    setTimeout(() => {
      window.location.assign(result.cartUrl);
    }, 800);
  } catch (err: any) {
    isResettingAfterSend.value = false;
    const message = err?.message || 'Please try again';
    actionError.value = `Failed to send closet to cart: ${message}`;
    toast.error('Failed to send closet to cart', {
      description: message,
    });
  } finally {
    isSendingToCart.value = false;
  }
}

async function handleSendToCart() {
  if (!isFormValid.value || isSendingToCart.value) return;

  actionError.value = '';
  isSendingToCart.value = true;
  try {
    if (!closet.catalogCategories || closet.catalogCategories.length === 0) {
      await closet.loadCatalogs();
    }
    if (!closet.customParts || closet.customParts.length === 0) {
      await closet.loadCustomParts();
    }
    if (!closet.customPartMaterials || closet.customPartMaterials.length === 0) {
      await closet.loadCustomPartMaterials();
    }
    await closet.loadCustomPartMaterialsForTowers?.();

    closet.syncCurrentCloset();
    const saveResult = await closet.saveCurrentClosetExplicitly();
    if (!saveResult.saved) {
      throw new Error(
        saveResult.reason === 'unauthenticated'
          ? 'Please sign in before sending your closet design to cart.'
          : 'Could not save your closet design to the database. Please try again.',
      );
    }

    const snapshot = await ClosetService.getCartSnapshot();
    const existingMatch = findMatchingSierraOrder(snapshot, {
      closetId: closet.currentClosetId,
      orderName: displayName.value,
      closetName: displayName.value,
    });

    if (existingMatch) {
      matchedExistingOrder.value = existingMatch;
      showOrderChoiceDialog.value = true;
      isSendingToCart.value = false;
      return;
    }

    await executeSendToCart(null);
  } catch (err: any) {
    const message = err?.message || 'Please try again';
    actionError.value = `Failed to send closet to cart: ${message}`;
    toast.error('Failed to send closet to cart', {
      description: message,
    });
    isSendingToCart.value = false;
  }
}
</script>

<template>
  <div class="review-page">
    <TopToolbar
      :save-status="saveStatus"
      @undo="historyStore.undo()"
      @redo="historyStore.redo()"
      @save="handleSaveDesign"
      @open="openDesignModal"
    >
      <template #title>Material Selection</template>
    </TopToolbar>
    <OpenDesignModal :open="isOpenModalOpen" @close="closeDesignModal" />

    <div class="review-body">
      <div class="material-container">
        <!-- Design Title Header -->
        <div class="order-header-card">
          <h1 class="text-3xl font-bold tracking-tight text-white">
            {{ displayName }}
          </h1>
        </div>

        <!-- Material Selection Form -->
        <div class="materials-form-wrapper">
          <div v-if="closet.roomComponentsLoading || closet.customPartMaterialsLoading" class="py-12 text-center text-slate-400">
            Loading materials catalog...
          </div>
          <MaterialSelectionForm
            v-else
            :materials="closet.materials"
            :room-components="closet.roomComponents"
            :towers="closet.towers"
            :custom-part-materials="closet.customPartMaterials"
            :custom-part-materials-by-part-id="closet.customPartMaterialsByPartId"
            :custom-parts="closet.customParts"
            :catalog-categories="closet.catalogCategories"
            @update:material="onMaterialUpdate"
          />
        </div>

        <!-- Bottom Review Action Buttons -->
        <div class="pt-4 pb-12 space-y-3">
          <p v-if="!isFormValid" class="text-center text-xs text-slate-400">
            Select all material options above to enable these actions.
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              :disabled="!isFormValid || isGeneratingDetailsPdf"
              :class="[
                'flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold tracking-wide transition-all duration-200 shadow-lg rounded-xl border',
                isFormValid && !isGeneratingDetailsPdf
                  ? 'bg-slate-800/90 hover:bg-slate-700 text-white border-slate-600/80 hover:border-sky-400/60 cursor-pointer'
                  : 'bg-slate-900/60 text-slate-500 border-slate-800 opacity-50 cursor-not-allowed',
              ]"
              @click="handleDownloadClosetDetailsPdf"
            >
              <FileText class="w-4 h-4 shrink-0" />
              <span>{{ isGeneratingDetailsPdf ? 'Generating...' : 'Closet Details' }}</span>
            </button>

            <button
              type="button"
              :disabled="!isFormValid"
              :class="[
                'flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold tracking-wide transition-all duration-200 shadow-lg rounded-xl border',
                isFormValid
                  ? 'bg-slate-800/90 hover:bg-slate-700 text-white border-slate-600/80 hover:border-sky-400/60 cursor-pointer'
                  : 'bg-slate-900/60 text-slate-500 border-slate-800 opacity-50 cursor-not-allowed',
              ]"
              @click="handleGenerateDrawings"
            >
              <Layers class="w-4 h-4 shrink-0" />
              <span>Generate Drawings</span>
            </button>

            <button
              type="button"
              :disabled="!isFormValid || isSendingToCart"
              :class="[
                'flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold tracking-wide transition-all duration-200 shadow-lg rounded-xl border',
                isFormValid && !isSendingToCart
                  ? 'bg-sky-500/90 hover:bg-sky-400 text-slate-950 border-sky-400 cursor-pointer'
                  : 'bg-slate-900/60 text-slate-500 border-slate-800 opacity-50 cursor-not-allowed',
              ]"
              @click="handleSendToCart"
            >
              <ShoppingCart class="w-4 h-4 shrink-0" />
              <span>{{ isSendingToCart ? 'Sending...' : 'Send to Cart' }}</span>
            </button>
          </div>
          <p
            v-if="actionError"
            class="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
          >
            {{ actionError }}
          </p>
        </div>
      </div>
    </div>

    <FooterBar
      back-label="Back to Build Closet"
      back-route="/closet/build"
      forward-label=""
      forward-route=""
      :show-view-toggle="false"
      :show-forward="false"
    />

    <div
      v-if="showOrderChoiceDialog"
      class="update-modal-overlay"
      @click.self="showOrderChoiceDialog = false"
    >
      <div
        class="update-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-order-modal-title"
      >
        <div class="update-modal-header">
          <h2 id="update-order-modal-title" class="update-modal-title">
            Update Existing Sierra Order?
          </h2>
          <button
            type="button"
            class="update-modal-close"
            title="Close"
            @click="showOrderChoiceDialog = false"
          >
            <X :size="18" />
          </button>
        </div>

        <div class="update-modal-body">
          <p class="update-modal-description">
            An imported order
            <strong class="update-modal-highlight">"{{ matchedExistingOrder?.name }}"</strong>
            already exists in Sierra. Update it with your latest closet changes?
          </p>
          <div class="update-modal-meta">
            <span>Order ID: <strong>{{ matchedExistingOrder?.id?.split('-')[0] }}</strong></span>
            <span>•</span>
            <span>
              <strong>{{ matchedExistingOrder?.itemCount ?? 0 }}</strong>
              {{ matchedExistingOrder?.itemCount === 1 ? 'item' : 'items' }} in cart
            </span>
          </div>
        </div>

        <div class="update-modal-footer">
          <button
            type="button"
            class="update-modal-btn-cancel"
            @click="showOrderChoiceDialog = false"
          >
            Cancel
          </button>
          <button
            type="button"
            class="update-modal-btn-confirm"
            @click="executeSendToCart(matchedExistingOrder?.id ?? null)"
          >
            Update Existing Order
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.review-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #020617;
  color: #e2e8f0;
}

.review-body {
  flex: 1;
  overflow-y: auto;
  display: flex;
  justify-content: center;
  padding: 32px 16px;
}

.material-container {
  max-width: 760px;
  width: 100%;
}

.order-header-card {
  padding: 24px;
  border-radius: 14px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  margin-bottom: 24px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
}

.materials-form-wrapper {
  margin-bottom: 24px;
}

.update-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(2, 6, 23, 0.78);
  backdrop-filter: blur(4px);
}

.update-modal-card {
  width: 100%;
  max-width: 460px;
  background: #0f172a;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 14px;
  box-shadow: 0 24px 50px rgba(0, 0, 0, 0.55);
  overflow: hidden;
  color: #e2e8f0;
}

.update-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px;
  background: rgba(15, 23, 42, 0.95);
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.update-modal-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: #f8fafc;
}

.update-modal-close {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #94a3b8;
  cursor: pointer;
}

.update-modal-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
}

.update-modal-body {
  padding: 20px 22px;
}

.update-modal-description {
  margin: 0 0 14px;
  font-size: 14px;
  line-height: 1.6;
  color: #cbd5e1;
}

.update-modal-highlight {
  color: #f8fafc;
  font-weight: 600;
}

.update-modal-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.16);
  font-size: 12.5px;
  color: #94a3b8;
}

.update-modal-meta strong {
  color: #e2e8f0;
  font-weight: 600;
}

.update-modal-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 22px 20px;
  border-top: 1px solid rgba(148, 163, 184, 0.12);
  background: rgba(15, 23, 42, 0.6);
}

.update-modal-btn-cancel,
.update-modal-btn-confirm {
  padding: 10px 18px;
  border-radius: 9px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.update-modal-btn-cancel {
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: #1e293b;
  color: #e2e8f0;
}

.update-modal-btn-cancel:hover {
  background: #334155;
}

.update-modal-btn-confirm {
  border: 1px solid #38bdf8;
  background: #38bdf8;
  color: #020617;
}

.update-modal-btn-confirm:hover {
  background: #7dd3fc;
}
</style>
