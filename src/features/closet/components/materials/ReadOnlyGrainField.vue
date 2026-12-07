<script setup lang="ts">
import { Label } from '@/components/ui/label';
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    label: string;
    grain: any;
    helperText?: string;
  }>(),
  {
    helperText: 'Automatically selected based on color (read-only)',
  }
);

const grainTitle = computed(() => props.grain?.title || 'N/A');
const isVertical = computed(() => grainTitle.value.trim().toLowerCase() === 'vertical');
</script>

<template>
  <div class="w-full space-y-2">
    <Label class="text-sm font-medium text-slate-200">{{ label }}</Label>
    <div
      class="w-full min-h-[60px] flex items-center justify-between border border-slate-800/90 bg-slate-900/40 rounded-lg px-3 py-2 text-slate-100 select-none cursor-default"
      aria-readonly="true"
    >
      <div class="flex items-center gap-3 px-2">
        <div
          class="w-12 h-12 rounded-md bg-slate-800/80 border border-slate-700/70 flex items-center justify-center flex-shrink-0"
        >
          <svg
            v-if="isVertical"
            class="w-6 h-6 text-sky-400"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <line x1="8" y1="2" x2="8" y2="14" />
            <line x1="5" y1="2" x2="5" y2="14" opacity="0.45" />
            <line x1="11" y1="2" x2="11" y2="14" opacity="0.45" />
          </svg>
          <svg
            v-else
            class="w-6 h-6 text-slate-400"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <line x1="4" y1="4" x2="12" y2="12" />
            <line x1="12" y1="4" x2="4" y2="12" />
          </svg>
        </div>
        <div class="flex flex-col text-left h-12 justify-center">
          <span class="font-medium text-base text-sky-400">{{ grainTitle }}</span>
          <span class="text-xs text-slate-400">{{ helperText }}</span>
        </div>
      </div>
      <span class="text-[11px] uppercase tracking-wider font-medium text-slate-500 px-2">
        Auto
      </span>
    </div>
  </div>
</template>
