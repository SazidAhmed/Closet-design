import { describe, it, expect } from 'vitest'
import { useGrainSelector } from '../src/composables/useGrainSelector'
import { useGlassMirrorSelector } from '../src/composables/useGlassMirrorSelector'
import {
  isGlassDoorType,
  allowsBothGlassAndMirror,
  hasBoxMaterialColors,
  getFilteredBoxMaterialColors,
  getFilteredDrawerTypes,
  areDrawerPrerequisitesMet,
  getDrawerValidationMessage,
  validateFormCompleteness,
  hasCabinetsWithDoors,
  hasClosetRodCabinets,
  hasCustomParts,
  hasGlassDoorCabinets,
  hasDrawerCabinets,
  getFilteredDoorTypes,
  getFilteredDoorFinishMaterials,
  resolveAutoDoorGrain,
  getFilteredGlassDoorMaterials,
  getFilteredCustomPartMaterials,
  resolveAutoCustomPartGrain,
  resolveCustomPartSizeConstraint,
  getCustomPartDefaultMaxLimits,
  computeHiddenMaterialDefaultsPatch,
} from '../src/composables/useMaterialHelpers'
import { MATERIAL_IDS, GRAIN_IDS, GRAIN_FLAGS } from '../src/features/closet/domain/materials/materialConstants'

describe('Material Selection Logic', () => {
  describe('useGrainSelector', () => {
    const allGrains = [
      { id: GRAIN_IDS.N_A, name: 'N/A', title: 'N/A' },
      { id: GRAIN_IDS.VERTICAL, name: 'Vertical', title: 'Vertical' },
      { id: GRAIN_IDS.HORIZONTAL_UPCHARGE, name: 'Horizontal', title: 'Horizontal(Upcharge)' },
    ]

    it('returns only N/A when color does not have grain', () => {
      const { getFilteredGrains, isGrainSelectionDisabled } = useGrainSelector()
      const color = { id: 1, name: 'Solid White', has_grain: GRAIN_FLAGS.NO_GRAIN }
      const filtered = getFilteredGrains(color, allGrains)
      expect(filtered).toHaveLength(1)
      expect(filtered[0]?.id).toBe(GRAIN_IDS.N_A)
      expect(isGrainSelectionDisabled(color)).toBe(true)
    })

    it('returns both vertical and horizontal when color has grain and allows both', () => {
      const { getFilteredGrains, getGrainSelectionMessage, isGrainSelectionDisabled } = useGrainSelector()
      const color = {
        id: 2,
        name: 'Woodline 3',
        has_grain: GRAIN_FLAGS.HAS_GRAIN,
        only_vertical_grain: GRAIN_FLAGS.ALLOWS_BOTH,
      }
      const filtered = getFilteredGrains(color, allGrains)
      expect(filtered).toHaveLength(2)
      expect(filtered.map((g: any) => g.id)).toContain(GRAIN_IDS.VERTICAL)
      expect(filtered.map((g: any) => g.id)).toContain(GRAIN_IDS.HORIZONTAL_UPCHARGE)
      expect(getGrainSelectionMessage(color)).toBe('Vertical and horizontal grain options available')
      expect(isGrainSelectionDisabled(color)).toBe(false)
    })

    it('returns only vertical when color has only_vertical_grain', () => {
      const { getFilteredGrains, getGrainSelectionMessage } = useGrainSelector()
      const color = {
        id: 3,
        name: 'Oak',
        has_grain: GRAIN_FLAGS.HAS_GRAIN,
        only_vertical_grain: GRAIN_FLAGS.ONLY_VERTICAL,
      }
      const filtered = getFilteredGrains(color, allGrains)
      expect(filtered).toHaveLength(1)
      expect(filtered[0]?.id).toBe(GRAIN_IDS.VERTICAL)
      expect(getGrainSelectionMessage(color)).toBe('Only vertical grain available for this color')
    })
  })

  describe('useGlassMirrorSelector', () => {
    it('returns parent options including mirror only when allowBoth is true', () => {
      const { getParentOptions } = useGlassMirrorSelector(null)

      const onlyGlass = getParentOptions(false)
      expect(onlyGlass).toHaveLength(1)
      expect(onlyGlass[0]?.key).toBe('glass')

      const both = getParentOptions(true)
      expect(both).toHaveLength(2)
      expect(both.map((p: any) => p.key)).toEqual(['glass', 'mirror'])
    })

    it('returns child options matching parentKey', () => {
      const { getChildOptions } = useGlassMirrorSelector(null)
      const glassChildren = getChildOptions('glass')
      expect(glassChildren.length).toBeGreaterThan(0)
      const mirrorChildren = getChildOptions('mirror')
      expect(mirrorChildren.length).toBeGreaterThan(0)
    })
  })

  describe('useMaterialHelpers', () => {
    it('detects glass door type correctly', () => {
      expect(isGlassDoorType({ id: 1, name: 'Standard' })).toBe(false)
      expect(isGlassDoorType({ id: MATERIAL_IDS.GLASS_DOOR_TYPE_ID, name: 'Glass Door' })).toBe(true)
    })

    it('detects mirror support only on Aluminum Glass Door (ID 57)', () => {
      expect(allowsBothGlassAndMirror({ id: 10, name: 'Wood Shaker' })).toBe(false)
      expect(allowsBothGlassAndMirror({ id: MATERIAL_IDS.ALUMINUM_GLASS_DOOR_ID, name: 'Aluminum Frame' })).toBe(true)
    })

    it('detects box material color requirements', () => {
      expect(hasBoxMaterialColors({ id: 1 })).toBe(false)
      expect(hasBoxMaterialColors({ id: 5 })).toBe(true)
      expect(hasBoxMaterialColors({ id: 8 })).toBe(true)
    })

    it('filters box material colors for selected box material', () => {
      const colors = [
        { id: 101, color: 'White', box_material_id: 5 },
        { id: 102, color: 'Black', box_material_id: 5 },
        { id: 103, color: 'Grey', box_material_id: 8 },
      ]
      const filtered = getFilteredBoxMaterialColors({ id: 5 }, colors)
      expect(filtered).toHaveLength(2)
      expect(filtered.map((c: any) => c.id)).toEqual([101, 102])
    })

    it('filters drawer types when box material is NOT finished interior', () => {
      const drawerTypes = [
        { id: 1, name: 'Standard Drawer' },
        { id: MATERIAL_IDS.FINISHED_INTERIOR_SPECIAL_DRAWER_ID, name: 'Matches Selected Box Material Color' },
      ]
      const filteredNormal = getFilteredDrawerTypes({ id: 1 }, null, drawerTypes)
      expect(filteredNormal.map((d: any) => d.id)).not.toContain(MATERIAL_IDS.FINISHED_INTERIOR_SPECIAL_DRAWER_ID)

      const filteredFinished = getFilteredDrawerTypes({ id: 8 }, null, drawerTypes)
      expect(filteredFinished.map((d: any) => d.id)).toContain(MATERIAL_IDS.FINISHED_INTERIOR_SPECIAL_DRAWER_ID)
    })

    it('drawer prerequisites requirement and messages', () => {
      expect(areDrawerPrerequisitesMet(null, null)).toBe(false)
      expect(areDrawerPrerequisitesMet({ id: 1 }, null)).toBe(false)
      expect(areDrawerPrerequisitesMet(null, { id: 10 })).toBe(false)
      expect(areDrawerPrerequisitesMet({ id: 1 }, { id: 10 })).toBe(true)

      expect(getDrawerValidationMessage(null, null)).toContain('Box Material and Door Material')
      expect(getDrawerValidationMessage(null, { id: 10 })).toContain('Box Material')
      expect(getDrawerValidationMessage({ id: 1 }, null)).toContain('Door Material')
      expect(getDrawerValidationMessage({ id: 1 }, { id: 10 })).toBe('')
    })

    it('detects door, glass door, and drawer cabinets from towers', () => {
      const openOnly = [{ id: 't1', doorMode: 'without_doors', categoryCode: 'CAS', accessories: [] }]
      expect(hasCabinetsWithDoors(openOnly)).toBe(false)
      expect(hasGlassDoorCabinets(openOnly)).toBe(false)
      expect(hasDrawerCabinets(openOnly)).toBe(false)

      const withRegularAndDrawer = [
        { id: 't1', doorMode: 'with_doors', isGlassDoor: false, categoryCode: 'CAS', accessories: [] },
        { id: 't2', doorMode: 'without_doors', categoryCode: 'CRD', accessories: [{ type: 'drawer', count: 5 }] },
        { id: 'p1', partType: 'panel', doorMode: 'with_doors' }, // custom part ignored
      ]
      expect(hasCabinetsWithDoors(withRegularAndDrawer)).toBe(true)
      expect(hasGlassDoorCabinets(withRegularAndDrawer)).toBe(false)
      expect(hasDrawerCabinets(withRegularAndDrawer)).toBe(true)

      const glassOnly = [{ id: 't3', doorMode: 'with_doors', isGlassDoor: true, categoryCode: 'CAS', accessories: [] }]
      expect(hasCabinetsWithDoors(glassOnly)).toBe(false)
      expect(hasGlassDoorCabinets(glassOnly)).toBe(true)
      expect(hasCustomParts(glassOnly)).toBe(false)
      expect(hasCustomParts(withRegularAndDrawer)).toBe(true)
      expect(hasCustomParts([])).toBe(false)

      const catalogsWithAndWithoutRod = [
        {
          doorMode: 'without_doors',
          categoryCode: 'CAS',
          catalogs: [{ catalogId: 205, code: 'CAS128415-459615', has_closet_rod: 0, cabinets: [] }],
        },
        {
          doorMode: 'without_doors',
          categoryCode: 'CDH',
          catalogs: [{ catalogId: 206, code: 'CDH128418-459618', has_closet_rod: 1, cabinets: [] }],
        },
      ]
      expect(
        hasClosetRodCabinets(
          [{ id: 't1', catalogId: 205, categoryCode: 'CAS', accessories: [] }],
          catalogsWithAndWithoutRod,
        ),
      ).toBe(false)
      expect(
        hasClosetRodCabinets(
          [{ id: 't2', catalogId: 206, categoryCode: 'CDH', accessories: [] }],
          catalogsWithAndWithoutRod,
        ),
      ).toBe(true)
      // Unplaced legacy placeholder with rod accessory is ignored
      expect(
        hasClosetRodCabinets(
          [{ id: 'legacy', label: 'Tower 1', accessories: [{ type: 'rod', count: 1 }] }],
          catalogsWithAndWithoutRod,
        ),
      ).toBe(false)
    })

    it('filters door types to Slab, Cava Shaker, and Mini Shaker only', () => {
      const dbDoorTypes = [
        { id: 1, title: 'Slab' },
        { id: 2, title: 'Cava Shaker' },
        { id: 3, title: 'Mini Shaker' },
        { id: 4, title: 'Shaker' },
        { id: 5, title: 'Slatted Slab' },
        { id: 6, title: 'No Doors' },
        { id: 7, title: 'Glass Doors' },
      ]
      const filtered = getFilteredDoorTypes(dbDoorTypes)
      expect(filtered.map((d: any) => d.title)).toEqual(['Slab', 'Cava Shaker', 'Mini Shaker'])
    })

    it('excludes Painted, Walnut, and RW Oak options for Mini Shaker', () => {
      const miniShaker = { id: 3, title: 'Mini Shaker' }
      const materials = [
        { id: 1, door_type_id: 1, title: 'Melamine' },
        { id: 20, door_type_id: 3, title: 'Charisma Painted' },
        { id: 21, door_type_id: 3, title: 'Charisma Walnut' },
        { id: 22, door_type_id: 3, title: 'Charisma RW Oak' },
        { id: 23, door_type_id: 3, title: 'Ethereal Painted' },
        { id: 32, door_type_id: 3, title: 'Luxe Mini Shaker Butt-Joint' },
        { id: 34, door_type_id: 3, title: 'Zenit Mini Shaker Butt-Joint' },
      ]
      const filtered = getFilteredDoorFinishMaterials(miniShaker, materials)
      expect(filtered.map((m: any) => m.title)).toEqual([
        'Luxe Mini Shaker Butt-Joint',
        'Zenit Mini Shaker Butt-Joint',
      ])
    })

    it('filters glass door materials only by GLASS_DOOR_TYPE_ID', () => {
      const materials = [
        { id: 1, door_type_id: 1, title: 'Melamine' },
        { id: 44, door_type_id: 7, title: 'Luxe Glass Door' },
        { id: 57, door_type_id: 7, title: 'Aluminum Glass Door' },
      ]
      const filtered = getFilteredGlassDoorMaterials(materials)
      expect(filtered.map((m: any) => m.id)).toEqual([44, 57])
    })

    it('auto-selects Door Grain as N/A or Vertical based on color has_grain', () => {
      const grains = [
        { id: 1, title: 'N/A' },
        { id: 2, title: 'Vertical' },
        { id: 4, title: 'Horizontal(Upcharge)' },
      ]
      expect(resolveAutoDoorGrain({ id: 10, has_grain: 0 }, grains)?.title).toBe('N/A')
      expect(resolveAutoDoorGrain({ id: 11, has_grain: 1 }, grains)?.title).toBe('Vertical')
    })

    it('excludes Plywood, Painted, Walnut Veneer, Oak Veneer, and Raw MDF from Custom Parts Materials', () => {
      const partMaterials = [
        { id: 1, material_id: 1, title: 'Shinoki' },
        { id: 3, material_id: 3, title: 'Oak Veneer' },
        { id: 4, material_id: 4, title: 'Walnut Veneer' },
        { id: 18, material_id: 18, title: 'Painted' },
        { id: 20, material_id: 20, title: 'Luxe' },
        { id: 27, material_id: 27, title: 'Plywood' },
        { id: 31, material_id: 31, title: 'White Melamine' },
        { id: 119, material_id: 119, title: 'Raw MDF' },
      ]
      const filtered = getFilteredCustomPartMaterials(partMaterials)
      expect(filtered.map((m: any) => m.title)).toEqual(['Shinoki', 'Luxe', 'White Melamine'])
    })

    it('auto-selects Custom Parts Grain as N/A or Vertical', () => {
      expect(resolveAutoCustomPartGrain({ has_grain: 0 }, { vertical_grain: 1 })?.title).toBe('N/A')
      expect(resolveAutoCustomPartGrain({ has_grain: 1 }, { vertical_grain: 1 })?.title).toBe('Vertical')
      expect(resolveAutoCustomPartGrain({ has_grain: 1 }, { vertical_grain: 0 })?.title).toBe('N/A')
    })

    it('populates background defaults for hidden Door and Drawer dropdowns without defaulting Glass Door fields', () => {
      const roomComponents = {
        door_types: [{ id: 1, title: 'Slab' }, { id: 2, title: 'Cava Shaker' }, { id: 7, title: 'Glass Doors' }],
        door_finish_materials: [{ id: 1, door_type_id: 1, title: 'Melamine' }],
        door_finish_material_colors: [{ id: 1177, door_finish_material_id: 1, color: 'White Melamine', has_grain: 0 }],
        grains: [{ id: 1, title: 'N/A' }, { id: 2, title: 'Vertical' }],
        drawer_types: [{ id: 8, title: 'Blum Undermount Melamine' }],
        drawer_materials: [{ id: 30, drawer_type_id: 8, title: 'White Melamine' }],
      }
      const openClosetTowers = [{ id: 't1', doorMode: 'without_doors', categoryCode: 'CAS', accessories: [] }]

      const patch = computeHiddenMaterialDefaultsPatch({}, openClosetTowers, roomComponents)
      expect(patch.door_types?.title).toBe('Slab')
      expect(patch.door_finish_materials?.title).toBe('Melamine')
      expect(patch.door_finish_material_colors?.color).toBe('White Melamine')
      expect(patch.grains?.title).toBe('N/A')
      expect(patch.drawer_types?.title).toBe('Blum Undermount Melamine')
      expect(patch.drawer_materials?.title).toBe('White Melamine')
      expect(patch.glass_door_type).toBeUndefined()
      expect(patch.glass_door_materials).toBeUndefined()
      expect(patch.glass_or_mirror).toBeUndefined()
      expect(patch.glass_door_material_colors).toBeUndefined()
      expect(patch.glass_door_grain).toBeUndefined()

      // When glass door cabinets are present (no regular door cabinets), glass_door_type defaults to Glass Doors
      // while hidden regular door_types stays Slab (consistent with Melamine/White Melamine defaults)
      const glassOnlyTowers = [{ id: 'g1', doorMode: 'with_doors', isGlassDoor: true, categoryCode: 'CAS', accessories: [] }]
      const glassPatch = computeHiddenMaterialDefaultsPatch({}, glassOnlyTowers, roomComponents)
      expect(glassPatch.door_types?.title).toBe('Slab')
      expect(glassPatch.glass_door_type).toEqual({ id: 7, title: 'Glass Doors' })

      // Stale glass door fields are cleared when glass door cabinets are absent
      const staleGlassPatch = computeHiddenMaterialDefaultsPatch(
        { glass_door_type: { id: 7, title: 'Glass Doors' }, glass_door_grain: { id: 2, title: 'Vertical' } },
        openClosetTowers,
        roomComponents,
      )
      expect(staleGlassPatch.glass_door_type).toBeNull()
      expect(staleGlassPatch.glass_door_grain).toBeNull()

      // When user later adds a door cabinet, auto-applied door defaults clear for explicit selection
      const withDoorTowers = [{ id: 't1', doorMode: 'with_doors', isGlassDoor: false, categoryCode: 'CAS', accessories: [] }]
      const clearPatch = computeHiddenMaterialDefaultsPatch({ ...patch }, withDoorTowers, roomComponents)
      expect(clearPatch.door_types).toBeNull()
      expect(clearPatch.door_finish_materials).toBeNull()
      expect(clearPatch._autoDoorDefaults).toBe(false)

      // When no custom parts exist, stale custom part material selections are cleared
      const staleCustomPatch = computeHiddenMaterialDefaultsPatch(
        {
          custom_part_material: { id: 20, title: 'Luxe' },
          custom_part_material_color: { id: 500, title: 'Negro' },
          custom_part_grain: { id: 'na', title: 'N/A' },
        },
        openClosetTowers,
        roomComponents,
      )
      expect(staleCustomPatch.custom_part_material).toBeNull()
      expect(staleCustomPatch.custom_part_material_color).toBeNull()
      expect(staleCustomPatch.custom_part_grain).toBeNull()

      // When no cabinet catalog has a closet rod, stale closet_rod_style is cleared
      const staleRodPatch = computeHiddenMaterialDefaultsPatch(
        { closet_rod_style: { id: 2, title: 'Matte Chrome' } },
        [{ id: 't1', catalogId: 205, categoryCode: 'CAS', accessories: [] }],
        roomComponents,
        [
          {
            doorMode: 'without_doors',
            categoryCode: 'CAS',
            catalogs: [{ catalogId: 205, code: 'CAS128415-459615', has_closet_rod: 0, cabinets: [] }],
          },
        ],
      )
      expect(staleRodPatch.closet_rod_style).toBeNull()
    })

    it('validates form completeness including conditional closet rod, glass doors, and custom parts', () => {
      expect(validateFormCompleteness(null)).toBe(false)

      const incomplete = {
        box_materials: { id: 1 },
        door_types: { id: 1 },
        door_finish_materials: null,
      }
      expect(validateFormCompleteness(incomplete)).toBe(false)

      const validWithoutOptionalSections = {
        box_materials: { id: 1 },
        box_material_colors: null,
        door_types: { id: 1 },
        door_finish_materials: { id: 10 },
        door_finish_material_colors: { id: 100 },
        grains: { id: 1 },
        drawer_types: { id: 2 },
        drawer_materials: { id: 1 },
      }
      expect(validateFormCompleteness(validWithoutOptionalSections, [])).toBe(true)

      const rodCatalogs = [
        {
          doorMode: 'without_doors',
          categoryCode: 'CDH',
          catalogs: [{ catalogId: 206, code: 'CDH128418-459618', has_closet_rod: 1, cabinets: [] }],
        },
      ]
      const rodTowers = [{ id: 'r1', catalogId: 206, categoryCode: 'CDH', accessories: [] }]
      expect(validateFormCompleteness(validWithoutOptionalSections, rodTowers, rodCatalogs)).toBe(false)
      expect(
        validateFormCompleteness(
          { ...validWithoutOptionalSections, closet_rod_style: { id: 2, title: 'Matte Chrome' } },
          rodTowers,
          rodCatalogs,
        ),
      ).toBe(true)

      const customPartTowers = [{ id: 'p1', partType: 'panel', width: 0.75, height: 84, depth: 15, accessories: [] }]
      expect(validateFormCompleteness(validWithoutOptionalSections, customPartTowers)).toBe(false)
      expect(
        validateFormCompleteness(
          {
            ...validWithoutOptionalSections,
            custom_part_material: { id: 20, title: 'Luxe' },
            custom_part_material_color: { id: 500, title: 'Negro' },
          },
          customPartTowers,
        ),
      ).toBe(true)

      const glassTowers = [{ id: 'g1', doorMode: 'with_doors', isGlassDoor: true, categoryCode: 'CAS', accessories: [] }]
      expect(validateFormCompleteness(validWithoutOptionalSections, glassTowers)).toBe(false)
      expect(
        validateFormCompleteness(
          {
            ...validWithoutOptionalSections,
            glass_door_materials: { id: 57 },
            glass_or_mirror: { id: 'glass', key: 'glass' },
            glass_mirror_type: { id: 'clear', key: 'clear' },
            glass_door_material_colors: { id: 874 },
          },
          glassTowers,
        ),
      ).toBe(true)
    })

    it('applies API max size restriction for custom parts and sets quantity to 2 when oversized', () => {
      const partMaterials = [
        {
          id: 21,
          material_id: 21,
          part_id: 1,
          title: 'Finsa',
          vertical_grain: 1,
          no_grain_max_w: 48,
          no_grain_max_h: 96,
          no_grain_max_d: null,
          vert_max_w: 48,
          vert_max_h: 96,
          vert_max_d: null,
        },
      ]

      const materialsNA = {
        custom_part_material: { id: 21, material_id: 21, title: 'Finsa' },
        custom_part_material_color: { id: 601, color: 'Biscuit 36W', has_grain: 0 },
        custom_part_grain: { id: 'na', title: 'N/A', value: 'na' },
      }

      // Within max size -> keeps original dimensions & qty 1
      const withinLimit = resolveCustomPartSizeConstraint({
        tower: { id: 'p1', partType: 'panel', width: 0.75, height: 84, depth: 23 },
        partDef: { id: 1, title: 'Panel' },
        materials: materialsNA,
        customPartMaterials: partMaterials,
      })
      expect(withinLimit.isOversized).toBe(false)
      expect(withinLimit.quantity).toBe(1)
      expect(withinLimit.height).toBe(84)
      expect(withinLimit.depth).toBe(23)

      // Oversized height (108 > 96) -> capped to 96 and qty 2
      const oversizedHeight = resolveCustomPartSizeConstraint({
        tower: { id: 'p2', partType: 'panel', width: 0.75, height: 108, depth: 23 },
        partDef: { id: 1, title: 'Panel' },
        materials: materialsNA,
        customPartMaterials: partMaterials,
      })
      expect(oversizedHeight.isOversized).toBe(true)
      expect(oversizedHeight.quantity).toBe(2)
      expect(oversizedHeight.width).toBe(0.75)
      expect(oversizedHeight.height).toBe(96)
      expect(oversizedHeight.depth).toBe(23)

      // Oversized panel depth (60 > max_w 48) -> capped to 48 and qty 2
      const oversizedPanelDepth = resolveCustomPartSizeConstraint({
        tower: { id: 'p3', partType: 'panel', width: 0.75, height: 84, depth: 60 },
        partDef: { id: 1, title: 'Panel' },
        materials: materialsNA,
        customPartMaterials: partMaterials,
      })
      expect(oversizedPanelDepth.isOversized).toBe(true)
      expect(oversizedPanelDepth.quantity).toBe(2)
      expect(oversizedPanelDepth.depth).toBe(48)

      // Toe Kick oversized horizontal length (width 110 > vert_max_h 96) -> capped to 96 and qty 2
      const toeKickMaterials = [
        {
          id: 21,
          material_id: 21,
          part_id: 3,
          title: 'Shinoki',
          vertical_grain: 1,
          vert_max_w: 10,
          vert_max_h: 96,
          vert_max_d: null,
        },
      ]
      const oversizedToeKick = resolveCustomPartSizeConstraint({
        tower: { id: 'tk1', partType: 'toe kick', width: 110, height: 4.5, depth: 0.75 },
        partDef: { id: 3, title: 'Toe Kick' },
        materials: {
          custom_part_material: { id: 21, material_id: 21, title: 'Shinoki' },
          custom_part_material_color: { id: 602, color: 'Cinnamon Triba', has_grain: 1 },
          custom_part_grain: { id: 'vertical', title: 'Vertical', value: 'vertical' },
        },
        customPartMaterialsByPartId: { 3: toeKickMaterials },
      })
      expect(oversizedToeKick.isOversized).toBe(true)
      expect(oversizedToeKick.quantity).toBe(2)
      expect(oversizedToeKick.width).toBe(96)
      expect(oversizedToeKick.height).toBe(4.5)

      // Default max limits across allowed materials (e.g., in BuildCloset before material selection)
      const mixedMaterials = [
        ...partMaterials,
        {
          id: 1,
          material_id: 1,
          part_id: 1,
          title: 'Shinoki',
          vertical_grain: 1,
          no_grain_max_w: 48,
          no_grain_max_h: 107,
          no_grain_max_d: null,
        },
      ]
      const defaultPanelLimits = getCustomPartDefaultMaxLimits({
        partType: 'panel',
        partDef: { id: 1, title: 'Panel' },
        customPartMaterials: mixedMaterials,
      })
      expect(defaultPanelLimits.maxHeight).toBe(96)
      expect(defaultPanelLimits.maxDepth).toBe(48)

      // When BuildCloset clamps height to 96 and records requestedHeight: 100, PDF resolves qty 2 at max 96
      const clampedInBuild = resolveCustomPartSizeConstraint({
        tower: { id: 'p4', partType: 'panel', width: 1, height: 96, depth: 15, requestedHeight: 100 },
        partDef: { id: 1, title: 'Panel' },
        materials: materialsNA,
        customPartMaterials: partMaterials,
      })
      expect(clampedInBuild.isOversized).toBe(true)
      expect(clampedInBuild.quantity).toBe(2)
      expect(clampedInBuild.height).toBe(96)

      // L Shape Horizontal swaps W and H limits against L Shape Vertical (Closet W -> max_h, Closet H -> max_w)
      const lShapeMaterials = [
        {
          id: 21,
          material_id: 21,
          part_id: 4,
          title: 'Finsa',
          vertical_grain: 1,
          no_grain_max_w: 48,
          no_grain_max_h: 96,
          no_grain_max_d: 48,
        },
      ]
      const lHorizOversizedWidth = resolveCustomPartSizeConstraint({
        tower: { id: 'lh1', partType: 'l shape horizontal', width: 100, height: 3, depth: 3 },
        partDef: { id: 4, title: 'L Shape Vertical' },
        materials: materialsNA,
        customPartMaterialsByPartId: { 4: lShapeMaterials },
      })
      expect(lHorizOversizedWidth.isOversized).toBe(true)
      expect(lHorizOversizedWidth.quantity).toBe(2)
      expect(lHorizOversizedWidth.width).toBe(96)
      expect(lHorizOversizedWidth.height).toBe(3)
      expect(lHorizOversizedWidth.depth).toBe(3)
    })
  })
})
