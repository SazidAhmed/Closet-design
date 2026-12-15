<script setup lang="ts">
import { computed } from 'vue';
import { toast } from 'vue-sonner';
import HierarchicalMaterialSelector from './HierarchicalMaterialSelector.vue';
import SelectComponent from './SelectComponent.vue';
import GlassMirrorTypeSelector from './GlassMirrorTypeSelector.vue';
import MultiLevelSelectComponent from './MultiLevelSelectComponent.vue';
import ReadOnlyGrainField from './ReadOnlyGrainField.vue';

import {
  allowsBothGlassAndMirror,
  areDrawerPrerequisitesMet,
  getCustomPartMaterialColors,
  getDrawerValidationMessage,
  getFilteredBoxMaterialColors,
  getFilteredCustomPartMaterials,
  getFilteredDoorFinishMaterials,
  getFilteredDoorMaterialColors,
  getFilteredDoorTypes,
  getFilteredDrawerTypes,
  getFilteredGlassDoorMaterials,
  hasBoxMaterialColors,
  hasCabinetsWithDoors,
  hasClosetRodCabinets,
  hasCustomParts,
  hasDrawerCabinets,
  hasGlassDoorCabinets,
  isDrawerTypeValid,
  resolveAutoCustomPartGrain,
  resolveAutoDoorGrain,
} from '@/composables/useMaterialHelpers';
import { UI_CONSTANTS, VALIDATION_MESSAGES } from '../../domain/materials/materialConstants';

const props = withDefaults(
  defineProps<{
    materials: any;
    roomComponents: any;
    towers?: any[];
    customPartMaterials?: any[];
    catalogCategories?: any[];
  }>(),
  {
    towers: () => [],
    customPartMaterials: () => [],
    catalogCategories: () => [],
  }
);

const emit = defineEmits<{
  (e: 'update:material', key: string, value: any): void;
}>();

const showDoorSection = computed(() => hasCabinetsWithDoors(props.towers));
const showGlassDoorSection = computed(() => hasGlassDoorCabinets(props.towers));
const showDrawerSection = computed(() => hasDrawerCabinets(props.towers));
const showClosetRodSection = computed(() => hasClosetRodCabinets(props.towers, props.catalogCategories));
const showCustomPartsSection = computed(() => hasCustomParts(props.towers));

const filteredDoorTypes = computed(() => getFilteredDoorTypes(props.roomComponents?.door_types || []));
const filteredDoorMaterials = computed(() =>
  getFilteredDoorFinishMaterials(props.materials?.door_types, props.roomComponents?.door_finish_materials || [])
);
const filteredDoorColors = computed(() =>
  getFilteredDoorMaterialColors(props.materials?.door_finish_materials, props.roomComponents)
);
const filteredGlassDoorMaterials = computed(() =>
  getFilteredGlassDoorMaterials(props.roomComponents?.door_finish_materials || [])
);
const filteredGlassDoorColors = computed(() =>
  getFilteredDoorMaterialColors(props.materials?.glass_door_materials, props.roomComponents)
);
const filteredCustomPartMaterials = computed(() =>
  getFilteredCustomPartMaterials(props.customPartMaterials || [])
);
const filteredCustomPartColors = computed(() =>
  getCustomPartMaterialColors(props.materials?.custom_part_material, props.customPartMaterials || [])
);

const autoDoorGrain = computed(() =>
  resolveAutoDoorGrain(props.materials?.door_finish_material_colors, props.roomComponents?.grains || [])
);
const autoGlassDoorGrain = computed(() =>
  resolveAutoDoorGrain(props.materials?.glass_door_material_colors, props.roomComponents?.grains || [])
);
const autoCustomPartGrain = computed(() =>
  resolveAutoCustomPartGrain(props.materials?.custom_part_material_color, props.materials?.custom_part_material)
);

function update(key: string, value: any) {
  emit('update:material', key, value);
}

function handleBoxMaterialUpdate(boxMaterial: any) {
  const currentDoorFinishMaterial = props.materials?.door_finish_materials;
  const currentDrawerType = props.materials?.drawer_types;

  update('box_materials', boxMaterial);
  update('box_material_colors', null);

  // Validate drawer type compatibility only when drawer section is visible
  if (
    showDrawerSection.value &&
    currentDrawerType &&
    !isDrawerTypeValid(
      currentDrawerType,
      boxMaterial,
      currentDoorFinishMaterial,
      props.roomComponents?.drawer_types
    )
  ) {
    update('drawer_types', null);
    update('drawer_materials', null);
    toast.info('Drawer selection reset', {
      description: VALIDATION_MESSAGES.INFO_MESSAGES.DRAWER_RESET_BOX,
    });
  }
}

function handleDoorTypeUpdate(val: any) {
  const currentDoorType = props.materials?.door_types;
  update('door_types', val);
  update('_autoDoorDefaults', false);

  if (currentDoorType?.id !== val?.id) {
    update('door_finish_materials', null);
    update('door_finish_material_colors', null);
    update('grains', null);
  }
}

function handleDoorFinishMaterialUpdate(doorFinishMaterial: any) {
  const currentDoorFinishMaterial = props.materials?.door_finish_materials;
  const boxMaterial = props.materials?.box_materials;
  const currentDrawerType = props.materials?.drawer_types;

  update('door_finish_materials', doorFinishMaterial);
  update('door_finish_material_colors', null);
  update('grains', null);

  if (
    showDrawerSection.value &&
    currentDoorFinishMaterial?.id !== doorFinishMaterial?.id &&
    currentDrawerType &&
    !isDrawerTypeValid(
      currentDrawerType,
      boxMaterial,
      doorFinishMaterial,
      props.roomComponents?.drawer_types
    )
  ) {
    update('drawer_types', null);
    update('drawer_materials', null);
    toast.info('Drawer selection reset', {
      description: VALIDATION_MESSAGES.INFO_MESSAGES.DRAWER_RESET_DOOR,
    });
  }
}

function handleDoorFinishMaterialColorUpdate(color: any) {
  update('door_finish_material_colors', color);
  const grain = resolveAutoDoorGrain(color, props.roomComponents?.grains || []);
  update('grains', grain);
}

function handleGlassDoorMaterialUpdate(glassDoorMaterial: any) {
  const current = props.materials?.glass_door_materials;
  update('glass_door_materials', glassDoorMaterial);

  if (current?.id !== glassDoorMaterial?.id) {
    update('glass_or_mirror', null);
    update('glass_mirror_type', null);
    update('glass_door_material_colors', null);
    update('glass_door_grain', null);
  }
}

function handleGlassDoorMaterialColorUpdate(color: any) {
  update('glass_door_material_colors', color);
  const grain = resolveAutoDoorGrain(color, props.roomComponents?.grains || []);
  update('glass_door_grain', grain);
}

function handleDrawerMaterialUpdate(values: any[]) {
  const [drawerType, drawerMaterial] = values || [];
  update('drawer_types', drawerType || null);
  update('drawer_materials', drawerMaterial || null);
  update('_autoDrawerDefaults', false);
}

function handleCustomPartMaterialUpdate(material: any) {
  const current = props.materials?.custom_part_material;
  update('custom_part_material', material);

  if (current?.id !== material?.id) {
    update('custom_part_material_color', null);
    update('custom_part_grain', null);
  }
}

function handleCustomPartMaterialColorUpdate(color: any) {
  update('custom_part_material_color', color);
  const grain = resolveAutoCustomPartGrain(color, props.materials?.custom_part_material);
  update('custom_part_grain', grain);
}
</script>

<template>
  <div class="space-y-4 pt-2">
    <!-- 1. Box Material & Color -->
    <HierarchicalMaterialSelector
      :model-value="materials?.box_materials"
      @update:model-value="handleBoxMaterialUpdate"
      :options="roomComponents?.box_materials || []"
      label="Box Material"
    />

    <SelectComponent
      v-if="hasBoxMaterialColors(materials?.box_materials)"
      :model-value="materials?.box_material_colors"
      @update:model-value="(val) => update('box_material_colors', val)"
      :options="getFilteredBoxMaterialColors(materials?.box_materials, roomComponents?.box_material_colors)"
      label="Box Material Color"
    />

    <!-- 2-5. Regular Door Section (only visible when cabinets with doors are present) -->
    <template v-if="showDoorSection">
      <SelectComponent
        :model-value="materials?.door_types"
        @update:model-value="handleDoorTypeUpdate"
        :options="filteredDoorTypes"
        label="Door Type"
      />

      <SelectComponent
        v-if="materials?.door_types"
        :model-value="materials?.door_finish_materials"
        @update:model-value="handleDoorFinishMaterialUpdate"
        :options="filteredDoorMaterials"
        label="Door Material"
        :is-child="true"
        :parent-selected="!!materials?.door_types"
      />

      <SelectComponent
        v-if="materials?.door_finish_materials"
        :model-value="materials?.door_finish_material_colors"
        @update:model-value="handleDoorFinishMaterialColorUpdate"
        :options="filteredDoorColors"
        label="Door Color"
        :is-child="true"
        :parent-selected="!!materials?.door_finish_materials"
      />

      <!-- Read-only informational Door Grain field -->
      <ReadOnlyGrainField
        v-if="materials?.door_finish_material_colors"
        label="Door Grain"
        :grain="materials?.grains || autoDoorGrain"
      />
    </template>

    <!-- 6-8. Glass Door Section (only visible when glass door cabinets are present) -->
    <template v-if="showGlassDoorSection">
      <SelectComponent
        :model-value="materials?.glass_door_materials"
        @update:model-value="handleGlassDoorMaterialUpdate"
        :options="filteredGlassDoorMaterials"
        label="Glass Door Material"
      />

      <GlassMirrorTypeSelector
        :model-glass="materials?.glass_or_mirror"
        :model-type="materials?.glass_mirror_type"
        :allow-both="allowsBothGlassAndMirror(materials?.glass_door_materials)"
        :room-components="roomComponents"
        :door-finish-material="materials?.glass_door_materials"
        parent-label="Glass Door Material"
        @update:glass="(val) => update('glass_or_mirror', val)"
        @update:type="(val) => update('glass_mirror_type', val)"
      />

      <SelectComponent
        :model-value="materials?.glass_door_material_colors"
        @update:model-value="handleGlassDoorMaterialColorUpdate"
        :options="filteredGlassDoorColors"
        label="Glass Door Color"
        :is-child="true"
        :parent-selected="!!materials?.glass_door_materials"
        @check-parent="
          () => {
            if (!materials?.glass_door_materials) {
              toast.warning('Please select Glass Door Material first', { position: UI_CONSTANTS.TOAST_POSITION });
            }
          }
        "
      />

      <!-- Read-only informational Glass Door Grain field -->
      <ReadOnlyGrainField
        v-if="materials?.glass_door_material_colors"
        label="Glass Door Grain"
        :grain="materials?.glass_door_grain || autoGlassDoorGrain"
      />
    </template>

    <!-- 9-10. Drawer Section (only visible when drawer cabinets are present) -->
    <div v-if="showDrawerSection" class="space-y-2">
      <div
        v-if="!areDrawerPrerequisitesMet(materials?.box_materials, materials?.door_finish_materials)"
        class="p-3 bg-amber-950/30 border border-amber-800/50 rounded-lg text-amber-200 text-sm flex items-center gap-2"
      >
        <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
          <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd" />
        </svg>
        <span>{{ getDrawerValidationMessage(materials?.box_materials, materials?.door_finish_materials) }}</span>
      </div>

      <MultiLevelSelectComponent
        v-if="areDrawerPrerequisitesMet(materials?.box_materials, materials?.door_finish_materials)"
        :levels="[
          {
            value: materials?.drawer_types,
            options: getFilteredDrawerTypes(materials?.box_materials, materials?.door_finish_materials, roomComponents?.drawer_types || []),
            label: 'Drawer Type',
          },
          {
            value: materials?.drawer_materials,
            options: roomComponents?.drawer_materials || [],
            label: 'Drawer Material',
            relationKey: 'drawer_type_id',
          },
        ]"
        @update="handleDrawerMaterialUpdate"
      />

      <div v-else class="space-y-4">
        <div class="relative">
          <label class="block text-sm font-medium text-slate-400 mb-2">Drawer Type</label>
          <div class="w-full p-3 border border-slate-800 rounded-lg bg-slate-900/40 text-slate-500 cursor-not-allowed">
            {{ getDrawerValidationMessage(materials?.box_materials, materials?.door_finish_materials) }}
          </div>
        </div>
        <div class="relative">
          <label class="block text-sm font-medium text-slate-400 mb-2">Drawer Material</label>
          <div class="w-full p-3 border border-slate-800 rounded-lg bg-slate-900/40 text-slate-500 cursor-not-allowed">
            Select Drawer Type first
          </div>
        </div>
      </div>
    </div>

    <!-- 11. Closet Rod (only visible when at least one cabinet catalog has a closet rod) -->
    <SelectComponent
      v-if="showClosetRodSection"
      :model-value="materials?.closet_rod_style"
      @update:model-value="(val) => update('closet_rod_style', val)"
      :options="roomComponents?.closet_rod_styles || []"
      label="Closet Rod"
    />

    <!-- 12-14. Custom Parts Material, Color & Read-Only Grain (only visible when custom parts are present) -->
    <template v-if="showCustomPartsSection">
      <SelectComponent
        :model-value="materials?.custom_part_material"
        @update:model-value="handleCustomPartMaterialUpdate"
        :options="filteredCustomPartMaterials"
        label="Custom Parts Material"
      />

      <SelectComponent
        :model-value="materials?.custom_part_material_color"
        @update:model-value="handleCustomPartMaterialColorUpdate"
        :options="filteredCustomPartColors"
        label="Custom Parts Material Color"
        :is-child="true"
        :parent-selected="!!materials?.custom_part_material"
        @check-parent="
          () => {
            if (!materials?.custom_part_material) {
              toast.warning('Please select Custom Parts Material first', { position: UI_CONSTANTS.TOAST_POSITION });
            }
          }
        "
      />

      <ReadOnlyGrainField
        v-if="materials?.custom_part_material_color"
        label="Custom Parts Grain"
        :grain="materials?.custom_part_grain || autoCustomPartGrain"
      />
    </template>
  </div>
</template>
