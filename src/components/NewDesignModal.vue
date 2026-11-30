<script setup lang="ts">
import { ref, watch } from "vue";
import { AlertTriangle } from "lucide-vue-next";
import { useClosetStore } from "../stores/useClosetStore";

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "confirm"): void;
}>();

const closetStore = useClosetStore();
const isSubmitting = ref(false);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      isSubmitting.value = false;
    }
  },
  { immediate: true },
);

function handleNo() {
  if (isSubmitting.value) return;
  emit("close");
}

async function handleYes() {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  try {
    await closetStore.startNewDesign();
    emit("confirm");
    emit("close");
  } finally {
    isSubmitting.value = false;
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
      aria-label="Start New Design"
      @click.self="handleNo"
    >
      <div class="dialog-box closet-name-dialog-box">
        <div class="confirm-header">
          <div class="confirm-icon-wrap">
            <AlertTriangle :size="24" class="confirm-icon" />
          </div>
          <div>
            <h3 class="dialog-title">Start New Design</h3>
            <p class="dialog-desc confirm-desc">
              Are you sure you want to start a new design?. All unsaved designs will be lost.
            </p>
          </div>
        </div>

        <div class="dialog-actions">
          <button
            type="button"
            class="dialog-btn cancel"
            data-testid="new-design-no"
            :disabled="isSubmitting"
            @click="handleNo"
          >
            No
          </button>
          <button
            type="button"
            class="dialog-btn apply"
            data-testid="new-design-yes"
            :disabled="isSubmitting"
            @click="handleYes"
          >
            Yes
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

.confirm-header {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  margin-bottom: 24px;
}

.confirm-icon-wrap {
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: rgba(251, 191, 36, 0.12);
  border: 1px solid rgba(251, 191, 36, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.confirm-icon {
  color: #fbbf24;
}

.dialog-title {
  font-size: 18px;
  font-weight: 700;
  color: #f1f5f9;
  margin: 0 0 8px;
}

.dialog-desc {
  font-size: 13px;
  color: #64748b;
  margin: 0 0 20px;
  line-height: 1.5;
}

.confirm-desc {
  color: #94a3b8;
  margin-bottom: 0;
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
