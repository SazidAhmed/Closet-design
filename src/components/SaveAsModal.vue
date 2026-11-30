<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { toast } from "vue-sonner";
import { useClosetStore } from "../stores/useClosetStore";

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "saved", data: any): void;
}>();

const closetStore = useClosetStore();

const closetNameInput = ref("");
const closetNameInputRef = ref<HTMLInputElement | null>(null);
const isSaving = ref(false);
const errorMessage = ref("");

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      closetNameInput.value = "";
      errorMessage.value = "";
      isSaving.value = false;
      nextTick(() => {
        closetNameInputRef.value?.focus();
      });
    }
  },
  { immediate: true },
);

function handleCancel() {
  if (isSaving.value) return;
  emit("close");
}

async function handleSaveAs() {
  const name = closetNameInput.value.trim();
  if (!name || isSaving.value) return;

  isSaving.value = true;
  errorMessage.value = "";

  try {
    const result = await closetStore.saveClosetAs(name);
    if (result.saved) {
      toast.success("Design saved", {
        description: `Saved closet design as "${name}"`,
      });
      emit("saved", result.data);
      emit("close");
    } else if (result.reason === "unauthenticated") {
      errorMessage.value = "Please sign in to save this design to the database.";
    } else {
      errorMessage.value = "Failed to save closet design. Please try again.";
    }
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Save Closet Design As"
      @click.self="handleCancel"
    >
      <div class="dialog-box">
        <h3 class="dialog-title">Save As</h3>

        <div v-if="errorMessage" class="error-banner" role="alert">
          {{ errorMessage }}
        </div>

        <div class="dialog-input-group">
          <label for="save-as-closet-name" class="dialog-input-label">
            Save the closet design as
          </label>
          <input
            id="save-as-closet-name"
            ref="closetNameInputRef"
            v-model="closetNameInput"
            type="text"
            class="dialog-text-input"
            data-testid="save-as-name-input"
            placeholder="Enter closet design name"
            @keydown.enter.prevent="handleSaveAs"
            @keydown.esc="handleCancel"
          />
        </div>

        <div class="dialog-actions">
          <button
            type="button"
            class="dialog-btn cancel"
            data-testid="save-as-cancel"
            :disabled="isSaving"
            @click="handleCancel"
          >
            Cancel
          </button>
          <button
            type="button"
            class="dialog-btn apply"
            data-testid="save-as-submit"
            :disabled="!closetNameInput.trim() || isSaving"
            @click="handleSaveAs"
          >
            {{ isSaving ? "Saving..." : "Save" }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
}

.dialog-box {
  background: linear-gradient(180deg, #1e293b 0%, #0f172a 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  padding: 28px 32px;
  min-width: 380px;
  max-width: 440px;
  width: 100%;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}

.dialog-title {
  font-size: 18px;
  font-weight: 700;
  color: #f1f5f9;
  margin: 0 0 18px;
}

.error-banner {
  margin-bottom: 16px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.14);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fca5a5;
  font-size: 13px;
}

.dialog-input-group {
  margin-bottom: 24px;
}

.dialog-input-label {
  display: block;
  font-size: 13px;
  font-weight: 600;
  color: #cbd5e1;
  margin-bottom: 8px;
}

.dialog-text-input {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 14px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.85);
  color: #f1f5f9;
  font-size: 14px;
  font-weight: 500;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.dialog-text-input:focus {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.2);
}

.dialog-text-input::placeholder {
  color: #64748b;
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.dialog-btn {
  padding: 8px 20px;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}

.dialog-btn.cancel {
  background: rgba(255, 255, 255, 0.06);
  color: #94a3b8;
}

.dialog-btn.cancel:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  color: #e2e8f0;
}

.dialog-btn.apply {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
}

.dialog-btn.apply:hover:not(:disabled) {
  background: rgba(251, 191, 36, 0.25);
}

.dialog-btn:disabled,
.dialog-btn.apply:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  background: rgba(251, 191, 36, 0.08);
  color: #94a3b8;
}
</style>
