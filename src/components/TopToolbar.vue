<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import NewDesignModal from "./NewDesignModal.vue";
import {
  Undo2,
  Redo2,
  Save,
  FolderOpen,
  FilePlus,
  Share2,
  Maximize,
  Settings,
  HelpCircle,
  LogIn,
} from "lucide-vue-next";

const props = withDefaults(
  defineProps<{
    saveStatus?: "idle" | "saving" | "saved" | "unauthenticated" | "error";
  }>(),
  {
    saveStatus: "idle",
  }
);

const route = useRoute();
const router = useRouter();

const emit = defineEmits<{
  (e: "new"): void;
  (e: "open"): void;
  (e: "save"): void;
  (e: "undo"): void;
  (e: "redo"): void;
  (e: "share"): void;
  (e: "fullscreen"): void;
  (e: "settings"): void;
  (e: "help"): void;
}>();

const isNewDesignModalOpen = ref(false);

function handleNew() {
  isNewDesignModalOpen.value = true;
}

function handleNewDesignCreated() {
  emit("new");
  if (route.path !== "/closet/build") {
    router.push("/closet/build");
  }
}
</script>

<template>
  <header class="toolbar">
    <div class="toolbar-left">
      <div class="toolbar-logo" @click="router.push('/')">
        <span class="logo-text"
          >closet<span class="logo-accent">designer</span></span
        >
      </div>

      <div class="toolbar-divider" />

      <div class="toolbar-actions">
        <button class="toolbar-btn" title="New Design" @click="handleNew">
          <FilePlus :size="18" />
        </button>
        <button class="toolbar-btn" title="Open Design" @click="$emit('open')">
          <FolderOpen :size="18" />
        </button>
        <button
          class="toolbar-btn"
          :class="{
            'is-saving': props.saveStatus === 'saving',
            'is-saved': props.saveStatus === 'saved',
            'is-save-warn': props.saveStatus === 'unauthenticated' || props.saveStatus === 'error',
          }"
          :disabled="props.saveStatus === 'saving'"
          :title="
            props.saveStatus === 'saving'
              ? 'Saving Design...'
              : props.saveStatus === 'saved'
                ? 'Saved to Database'
                : props.saveStatus === 'unauthenticated'
                  ? 'Saved locally (Sign in to save to database)'
                  : props.saveStatus === 'error'
                    ? 'Save failed — try again'
                    : 'Save Design'
          "
          @click="$emit('save')"
        >
          <Save :size="18" />
        </button>
        <span
          v-if="props.saveStatus !== 'idle'"
          class="save-status-pill"
          :class="`status-${props.saveStatus}`"
        >
          {{
            props.saveStatus === "saving"
              ? "Saving..."
              : props.saveStatus === "saved"
                ? "Saved"
                : props.saveStatus === "unauthenticated"
                  ? "Sign in to save"
                  : "Save failed"
          }}
        </span>

        <div class="toolbar-divider" />

        <button
          class="toolbar-btn"
          title="Undo (Ctrl+Z)"
          @click="$emit('undo')"
        >
          <Undo2 :size="18" />
        </button>
        <button
          class="toolbar-btn"
          title="Redo (Ctrl+Shift+Z)"
          @click="$emit('redo')"
        >
          <Redo2 :size="18" />
        </button>

        <div class="toolbar-divider" />

        <button
          class="toolbar-btn"
          title="Share Design"
          @click="$emit('share')"
        >
          <Share2 :size="18" />
        </button>
      </div>
    </div>

    <div class="toolbar-center">
      <slot name="title" />
    </div>

    <div class="toolbar-right">
      <button
        class="toolbar-btn"
        title="Fullscreen"
        @click="$emit('fullscreen')"
      >
        <Maximize :size="18" />
      </button>
      <button class="toolbar-btn" title="Settings" @click="$emit('settings')">
        <Settings :size="18" />
      </button>
      <button class="toolbar-btn" title="Help" @click="$emit('help')">
        <HelpCircle :size="18" />
      </button>

      <div class="toolbar-divider" />

      <button class="toolbar-btn sign-in-btn" title="Sign In">
        <LogIn :size="18" />
        <span>Sign In</span>
      </button>
    </div>

    <NewDesignModal
      :open="isNewDesignModalOpen"
      @close="isNewDesignModalOpen = false"
      @created="handleNewDesignCreated"
    />
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 12px;
  background: linear-gradient(180deg, #1e293b 0%, #0f172a 100%);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  gap: 8px;
  flex-shrink: 0;
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.toolbar-center {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  color: #e2e8f0;
  letter-spacing: 0.01em;
}

:slotted(.toolbar-title-wrap),
:deep(.toolbar-title-wrap) {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  width: 100%;
  gap: 12px;
}

:slotted(.toolbar-title-text),
:deep(.toolbar-title-text) {
  grid-column: 2;
  justify-self: center;
  color: #e2e8f0;
  font-weight: 600;
  white-space: nowrap;
}

:slotted(.toolbar-title-badge),
:deep(.toolbar-title-badge) {
  grid-column: 1;
  justify-self: center;
  display: inline-flex;
  align-items: center;
  padding: 3px 12px;
  background: rgba(251, 191, 36, 0.14);
  border: 1px solid rgba(251, 191, 36, 0.45);
  border-radius: 9999px;
  color: #fbbf24;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toolbar-logo {
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
  transition: background 0.15s;
}

.toolbar-logo:hover {
  background: rgba(255, 255, 255, 0.06);
}

.logo-text {
  font-size: 16px;
  font-weight: 700;
  color: #f1f5f9;
  letter-spacing: -0.02em;
}

.logo-accent {
  color: #fbbf24;
}

.toolbar-divider {
  width: 1px;
  height: 24px;
  background: rgba(255, 255, 255, 0.1);
  margin: 0 4px;
}

.toolbar-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: none;
  background: transparent;
  color: #94a3b8;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
  font-size: 13px;
}

.toolbar-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #e2e8f0;
}

.toolbar-btn:active {
  background: rgba(255, 255, 255, 0.12);
  transform: scale(0.96);
}

.toolbar-btn.is-saving {
  color: #fbbf24;
  opacity: 0.7;
  cursor: wait;
}

.toolbar-btn.is-saved {
  background: rgba(34, 197, 94, 0.18);
  color: #4ade80;
}

.toolbar-btn.is-save-warn {
  background: rgba(251, 191, 36, 0.16);
  color: #fbbf24;
}

.save-status-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  margin-left: 4px;
  white-space: nowrap;
}

.save-status-pill.status-saving {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
}

.save-status-pill.status-saved {
  background: rgba(34, 197, 94, 0.18);
  color: #4ade80;
}

.save-status-pill.status-unauthenticated {
  background: rgba(251, 191, 36, 0.16);
  color: #fbbf24;
}

.save-status-pill.status-error {
  background: rgba(239, 68, 68, 0.18);
  color: #f87171;
}

.sign-in-btn {
  padding: 6px 12px;
  background: rgba(251, 191, 36, 0.12);
  color: #fbbf24;
  font-weight: 500;
}

.sign-in-btn:hover {
  background: rgba(251, 191, 36, 0.2);
  color: #fcd34d;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
</style>
