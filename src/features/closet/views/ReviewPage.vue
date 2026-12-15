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
  resolveAutoCustomPartGrain,
  resolveAutoDoorGrain,
  validateFormCompleteness,
} from '../../../composables/useMaterialHelpers';
import { buildClosetDetailsReport } from '../domain/closetDetailsReport';
import { downloadClosetDetailsPdf } from '../utils/generateClosetDetailsPdf';
import { sendClosetToCart } from '../utils/sendClosetToCart';
import { FileText, Layers, Pencil, Settings, ShoppingCart } from 'lucide-vue-next';
import { toast } from 'vue-sonner';

const closet = useClosetStore();
const appStore = useAppStore();
const historyStore = useHistoryStore();
const { saveStatus, handleSaveDesign, isOpenModalOpen, openDesignModal, closeDesignModal } = useSaveCloset();

const isEditingName = ref(false);
const editedClosetName = ref('');
const customRoomName = ref('');
const isEditingRoomName = ref(false);
const editedRoomName = ref('');

const orderId = computed(() => closet.currentClosetId || 'new-order');
const displayName = computed(() => closet.currentClosetName || 'Closet Order');
const effectiveRoomName = computed(() => customRoomName.value.trim() || displayName.value);

watch(
  () => closet.currentClosetId,
  () => {
    customRoomName.value = '';
    isEditingRoomName.value = false;
  }
);

const isFormValid = computed(() => {
  return validateFormCompleteness(closet.materials, closet.towers);
});

function syncMaterialDefaultsAndConstraints() {
  if (!closet.roomComponents) return;

  const patch: Record<string, any> = computeHiddenMaterialDefaultsPatch(
    closet.materials,
    closet.towers,
    closet.roomComponents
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

  if (Object.keys(patch).length > 0) {
    closet.setMaterials(patch);
  }
}

watch(
  [() => closet.roomComponents, () => closet.customPartMaterials, () => closet.towers],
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
  syncMaterialDefaultsAndConstraints();
});

function startRename() {
  editedClosetName.value = displayName.value;
  isEditingName.value = true;
}

function saveRename() {
  const name = editedClosetName.value.trim();
  if (!name || name.length < 2) {
    toast.warning('Closet name must be at least 2 characters long');
    return;
  }
  closet.currentClosetName = name;
  closet.syncCurrentCloset();
  isEditingName.value = false;
}

function cancelRename() {
  isEditingName.value = false;
}

function startRoomRename() {
  editedRoomName.value = effectiveRoomName.value;
  isEditingRoomName.value = true;
}

function saveRoomRename() {
  const name = editedRoomName.value.trim();
  if (!name || name.length < 2) {
    toast.warning('Room name must be at least 2 characters long');
    return;
  }
  customRoomName.value = name;
  isEditingRoomName.value = false;
}

function cancelRoomRename() {
  isEditingRoomName.value = false;
}

function onMaterialUpdate(key: string, value: any) {
  closet.updateMaterial(key, value);
}

const isGeneratingDetailsPdf = ref(false);
const isSendingToCart = ref(false);
const actionError = ref('');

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

    const report = buildClosetDetailsReport({
      closetName: displayName.value,
      orderId: orderId.value,
      towers: closet.towers,
      materials: closet.materials,
      catalogCategories: closet.catalogCategories,
      customParts: closet.customParts,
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

    closet.syncCurrentCloset();
    await closet.saveCurrentClosetExplicitly();

    const result = await sendClosetToCart({
      closetId: closet.currentClosetId,
      orderName: displayName.value,
      roomName: effectiveRoomName.value,
      closetName: displayName.value,
      towers: closet.towers,
      materials: closet.materials,
      catalogCategories: closet.catalogCategories,
      customParts: closet.customParts,
    });

    const formattedTotal = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(result.totalPrice);

    toast.success('Sent to Sierra Cart', {
      description: `${result.itemCount} ${result.itemCount === 1 ? 'item' : 'items'} (${formattedTotal}) added. Redirecting to Cart...`,
    });

    setTimeout(() => {
      window.location.assign(result.cartUrl);
    }, 800);
  } catch (err: any) {
    const message = err?.message || 'Please try again';
    actionError.value = `Failed to send closet to cart: ${message}`;
    toast.error('Failed to send closet to cart', {
      description: message,
    });
  } finally {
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
        <!-- Order Header Card (matches Dia-Website layout) -->
        <div class="order-header-card">
          <div class="flex items-center justify-between">
            <div class="flex-1">
              <div v-if="!isEditingName" class="flex items-center gap-3">
                <h1 class="text-3xl font-bold tracking-tight text-white">
                  {{ displayName }}
                </h1>
                <button
                  type="button"
                  @click="startRename"
                  class="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                  title="Rename order"
                >
                  <Pencil class="h-4 w-4" />
                </button>
              </div>
              <div v-else class="flex items-center gap-2 max-w-md">
                <input
                  v-model="editedClosetName"
                  type="text"
                  class="flex-1 text-2xl font-semibold bg-slate-900 border-b-2 border-sky-400 text-white px-2 py-1 focus:outline-none rounded-t"
                  @keyup.enter="saveRename"
                  @keyup.esc="cancelRename"
                  autofocus
                />
                <button
                  type="button"
                  @click="saveRename"
                  class="px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded-md text-sm transition-colors"
                >
                  Save
                </button>
                <button
                  type="button"
                  @click="cancelRename"
                  class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md text-sm transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 mt-4 text-sm text-slate-400">
            <Settings class="w-4 h-4 text-slate-500" />
            <span>Order ID: <strong class="text-slate-300 font-medium">{{ orderId }}</strong></span>
          </div>

          <div class="h-px w-full bg-slate-800/80 my-4" />

          <p class="text-sm text-slate-400 flex items-center gap-2">
            <Settings class="w-4 h-4 text-slate-500" />
            Configure your order specifications below
          </p>
        </div>

        <!-- Room Tab (Active Room / Closet indicator) -->
        <div class="room-tab-pill">
          <div v-if="!isEditingRoomName" class="tab-item active relative flex items-center justify-center">
            <button
              type="button"
              @click="startRoomRename"
              class="absolute left-2 p-1 rounded hover:bg-sky-500/20 text-slate-400 hover:text-sky-300 transition-colors"
              title="Rename room"
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
            <span class="truncate px-8">{{ effectiveRoomName }}</span>
          </div>
          <div v-else class="tab-item active flex items-center gap-2">
            <input
              v-model="editedRoomName"
              type="text"
              class="flex-1 text-sm font-medium bg-slate-900 border-b border-sky-400 text-white px-2 py-0.5 focus:outline-none rounded-t"
              @keyup.enter="saveRoomRename"
              @keyup.esc="cancelRoomRename"
              autofocus
            />
            <button
              type="button"
              @click="saveRoomRename"
              class="px-2.5 py-1 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded text-xs transition-colors"
            >
              Save
            </button>
            <button
              type="button"
              @click="cancelRoomRename"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs transition-colors"
            >
              Cancel
            </button>
          </div>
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

.room-tab-pill {
  display: flex;
  width: 100%;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.08);
  padding: 4px;
  margin-bottom: 20px;
}

.tab-item {
  flex: 1;
  text-align: center;
  padding: 8px 16px;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 500;
  color: #94a3b8;
  transition: all 0.2s ease;
}

.tab-item.active {
  background: rgba(56, 189, 248, 0.12);
  color: #38bdf8;
  font-weight: 600;
  border: 1px solid rgba(56, 189, 248, 0.25);
}

.materials-form-wrapper {
  margin-bottom: 24px;
}
</style>
