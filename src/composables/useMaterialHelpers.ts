import {
  ALLOWED_CLOSET_DOOR_TYPE_TITLES,
  BOX_MATERIALS_WITH_COLORS,
  CUSTOM_PART_EXCLUDED_MATERIAL_IDS,
  CUSTOM_PART_EXCLUDED_MATERIALS,
  CUSTOM_PART_GRAIN_OPTIONS,
  EXCLUDED_DRAWER_TYPE_IDS,
  FINISHED_INTERIOR_IDS,
  GRAIN_FLAGS,
  GRAIN_IDS,
  HIDDEN_MATERIAL_DEFAULTS,
  MATERIAL_IDS,
  MINI_SHAKER_EXCLUDED_KEYWORDS,
  RESTRICTIVE_STYLE_IDS,
  VALIDATION_MESSAGES,
} from '../features/closet/domain/materials/materialConstants'
import { getImageUrl } from '../lib/utils'
import { useGrainSelector } from './useGrainSelector'

const { getFilteredGrains, isGrainSelectionValid, getGrainSelectionMessage } = useGrainSelector()

export function isCabinetTower(tower: any): boolean {
  return Boolean(tower) && (!tower.partType || String(tower.partType).toLowerCase() === 'cabinet')
}

export function hasCabinetsWithDoors(towers: any[]): boolean {
  if (!Array.isArray(towers)) return false
  return towers.some((t) => isCabinetTower(t) && t.doorMode === 'with_doors' && !t.isGlassDoor)
}

export function hasGlassDoorCabinets(towers: any[]): boolean {
  if (!Array.isArray(towers)) return false
  return towers.some((t) => isCabinetTower(t) && t.doorMode === 'with_doors' && Boolean(t.isGlassDoor))
}

export function hasDrawerCabinets(towers: any[]): boolean {
  if (!Array.isArray(towers)) return false
  return towers.some(
    (t) =>
      isCabinetTower(t) &&
      (t.categoryCode === 'CRD' ||
        (Array.isArray(t.accessories) &&
          t.accessories.some((a: any) => a.type === 'drawer' && Number(a.count) > 0))),
  )
}

export function hasCustomParts(towers: any[]): boolean {
  if (!Array.isArray(towers)) return false
  return towers.some((t) => Boolean(t) && !isCabinetTower(t))
}

function isUnplacedPlaceholder(tower: any): boolean {
  if (!tower) return true
  return (
    !tower.partType &&
    !tower.wallId &&
    !tower.catalogId &&
    !tower.cabinetId &&
    !tower.cabinetCode &&
    !tower.categoryCode
  )
}

function findCatalogForTower(tower: any, catalogCategories: any[] = []): any | null {
  if (!tower || !Array.isArray(catalogCategories) || catalogCategories.length === 0) return null
  const catalogId = Number(tower.catalogId ?? 0)
  const catalogCode = String(tower.catalogCode || '').trim().toLowerCase()
  const cabinetId = Number(tower.cabinetId ?? 0)
  const cabinetCode = String(tower.cabinetCode || '').trim().toLowerCase()

  for (const cat of catalogCategories) {
    const pools = [
      ...(cat?.catalogs || []),
      ...(cat?.cornerLeftCatalogs || []),
      ...(cat?.cornerRightCatalogs || []),
    ]
    for (const catalog of pools) {
      if (catalogId && Number(catalog.catalogId ?? catalog.id) === catalogId) {
        return catalog
      }
      if (catalogCode && String(catalog.code || '').trim().toLowerCase() === catalogCode) {
        return catalog
      }
      if (
        (cabinetId || cabinetCode) &&
        Array.isArray(catalog.cabinets) &&
        catalog.cabinets.some(
          (c: any) =>
            (cabinetId && Number(c.id) === cabinetId) ||
            (cabinetCode && String(c.code || '').trim().toLowerCase() === cabinetCode),
        )
      ) {
        return catalog
      }
    }
  }
  return null
}

export function hasClosetRodCabinets(towers: any[], catalogCategories: any[] = []): boolean {
  if (!Array.isArray(towers)) return false
  return towers.some((t) => {
    if (!isCabinetTower(t) || isUnplacedPlaceholder(t)) return false
    const matchedCatalog = findCatalogForTower(t, catalogCategories)
    if (matchedCatalog && matchedCatalog.has_closet_rod !== undefined) {
      return Boolean(Number(matchedCatalog.has_closet_rod))
    }
    if (t.has_closet_rod !== undefined) {
      return Boolean(Number(t.has_closet_rod))
    }
    const code = String(t.categoryCode || '').toUpperCase()
    if (['CDH', 'CLH', 'CCH', 'CCL'].includes(code)) return true
    return (
      Array.isArray(t.accessories) &&
      t.accessories.some((a: any) => a.type === 'rod' && Number(a.count) > 0)
    )
  })
}

export function getFilteredDoorTypes(allDoorTypes: any[]): any[] {
  if (!Array.isArray(allDoorTypes)) return []
  return allDoorTypes.filter((dt: any) =>
    ALLOWED_CLOSET_DOOR_TYPE_TITLES.includes(String(dt?.title || '').trim().toLowerCase()),
  )
}

export function getFilteredDoorFinishMaterials(doorType: any, allDoorFinishMaterials: any[]): any[] {
  if (!doorType || !Array.isArray(allDoorFinishMaterials)) return []
  const byDoorType = allDoorFinishMaterials.filter((m: any) => m.door_type_id === doorType.id)
  const isMiniShaker =
    String(doorType.title || '').trim().toLowerCase() === 'mini shaker' ||
    doorType.id === MATERIAL_IDS.MINI_SHAKER_DOOR_TYPE_ID

  if (!isMiniShaker) return byDoorType

  return byDoorType.filter((m: any) => {
    const titleLower = String(m.title || '').toLowerCase()
    return !MINI_SHAKER_EXCLUDED_KEYWORDS.some((kw) => titleLower.includes(kw))
  })
}

export function getFilteredDoorMaterialColors(doorFinishMaterial: any, roomComponents: any): any[] {
  if (!doorFinishMaterial || !roomComponents) return []
  const allColors = roomComponents.door_finish_material_colors || roomComponents.door_material_colors || []
  return allColors.filter(
    (c: any) =>
      c.door_finish_material_id === doorFinishMaterial.id ||
      c.door_material_id === doorFinishMaterial.id,
  )
}

export function getFilteredGlassDoorMaterials(allDoorFinishMaterials: any[]): any[] {
  if (!Array.isArray(allDoorFinishMaterials)) return []
  return allDoorFinishMaterials.filter((m: any) => m.door_type_id === MATERIAL_IDS.GLASS_DOOR_TYPE_ID)
}

export function resolveAutoDoorGrain(doorFinishMaterialColor: any, allGrains: any[]): any | null {
  if (!doorFinishMaterialColor) return null
  const hasGrain = Number(doorFinishMaterialColor.has_grain) === GRAIN_FLAGS.HAS_GRAIN
  const targetId = hasGrain ? GRAIN_IDS.VERTICAL : GRAIN_IDS.N_A
  const targetTitle = hasGrain ? 'Vertical' : 'N/A'

  const matched = (allGrains || []).find(
    (g: any) =>
      g.id === targetId ||
      String(g.title || '').trim().toLowerCase() === targetTitle.toLowerCase(),
  )
  return matched || { id: targetId, title: targetTitle }
}

export function getFilteredCustomPartMaterials(allPartMaterials: any[]): any[] {
  if (!Array.isArray(allPartMaterials)) return []
  return allPartMaterials.filter((m: any) => {
    const titleLower = String(m?.title || m?.material_name || '').trim().toLowerCase()
    const matId = Number(m?.material_id ?? m?.id ?? 0)
    if (CUSTOM_PART_EXCLUDED_MATERIAL_IDS.includes(matId)) return false
    return !CUSTOM_PART_EXCLUDED_MATERIALS.includes(titleLower)
  })
}

export function getCustomPartMaterialColors(selectedMaterial: any, allPartMaterials: any[] = []): any[] {
  if (!selectedMaterial) return []
  const liveMaterial =
    allPartMaterials.find(
      (m: any) =>
        m.id === selectedMaterial.id ||
        (m.material_id && m.material_id === selectedMaterial.material_id),
    ) || selectedMaterial

  const colors = liveMaterial?.material_colors || []
  return colors.map((c: any) => ({
    ...c,
    title: c.title || c.color,
    color: c.color || c.title,
    has_grain: Number(c.has_grain ?? 0),
  }))
}

export function resolveAutoCustomPartGrain(color: any, material: any): any | null {
  if (!color) return null
  const colorHasGrain = Number(color.has_grain) === GRAIN_FLAGS.HAS_GRAIN
  const supportsVertical = material?.vertical_grain === undefined || Number(material.vertical_grain) === 1
  if (colorHasGrain && supportsVertical) {
    return { ...CUSTOM_PART_GRAIN_OPTIONS.VERTICAL }
  }
  return { ...CUSTOM_PART_GRAIN_OPTIONS.NA }
}

export type CustomPartSizeResolution = {
  width: number
  height: number
  depth: number
  maxWidth: number | null
  maxHeight: number | null
  maxDepth: number | null
  isOversized: boolean
  quantity: number
}

function parsePositiveLimit(value: any): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return null
  return num
}

function findMaterialPartSpec(
  selectedMaterial: any,
  partId: number | undefined,
  customPartMaterials: any[] = [],
  customPartMaterialsByPartId: Record<number, any[]> = {},
): any | null {
  if (!selectedMaterial) return null
  const matId = Number(selectedMaterial.material_id ?? selectedMaterial.id ?? 0)
  const partPool =
    partId && Array.isArray(customPartMaterialsByPartId[partId]) && customPartMaterialsByPartId[partId].length > 0
      ? customPartMaterialsByPartId[partId]
      : customPartMaterials

  if (Array.isArray(partPool) && partPool.length > 0) {
    const matched = partPool.find(
      (m: any) =>
        (matId > 0 && Number(m?.material_id ?? m?.id ?? 0) === matId) ||
        (selectedMaterial.material_part_id && m?.material_part_id === selectedMaterial.material_part_id),
    )
    if (matched) return matched
  }
  return selectedMaterial
}

export type CustomPartMaxLimits = {
  maxWidth: number | null
  maxHeight: number | null
  maxDepth: number | null
  rawMaxWidth: number | null
  rawMaxHeight: number | null
  rawMaxDepth: number | null
}

function mapLimitsForPartAxes(
  partName: string,
  rawMaxW: number | null,
  rawMaxH: number | null,
  rawMaxD: number | null,
): CustomPartMaxLimits {
  const normalized = partName.trim().toLowerCase()
  if (normalized === 'panel') {
    // Panel: Closet W is thickness (NONE in Sierra/Report), Closet H -> H, Closet D -> W
    return {
      maxWidth: null,
      maxHeight: rawMaxH,
      maxDepth: rawMaxW,
      rawMaxWidth: rawMaxW,
      rawMaxHeight: rawMaxH,
      rawMaxDepth: rawMaxD,
    }
  }
  if (normalized === 'filler') {
    // Filler: Closet W -> W, Closet H -> H, Closet D is thickness (NONE in Sierra/Report)
    return {
      maxWidth: rawMaxW,
      maxHeight: rawMaxH,
      maxDepth: null,
      rawMaxWidth: rawMaxW,
      rawMaxHeight: rawMaxH,
      rawMaxDepth: rawMaxD,
    }
  }
  if (normalized === 'toe kick') {
    // Toe Kick: Closet W -> H, Closet H -> W, Closet D is thickness (NONE in Sierra/Report)
    return {
      maxWidth: rawMaxH,
      maxHeight: rawMaxW,
      maxDepth: null,
      rawMaxWidth: rawMaxW,
      rawMaxHeight: rawMaxH,
      rawMaxDepth: rawMaxD,
    }
  }
  if (normalized === 'l shape horizontal') {
    // L Shape Horizontal converts to L Shape Vertical: Closet W -> H, Closet H -> W, Closet D -> D
    return {
      maxWidth: rawMaxH,
      maxHeight: rawMaxW,
      maxDepth: rawMaxD,
      rawMaxWidth: rawMaxW,
      rawMaxHeight: rawMaxH,
      rawMaxDepth: rawMaxD,
    }
  }
  return {
    maxWidth: rawMaxW,
    maxHeight: rawMaxH,
    maxDepth: rawMaxD,
    rawMaxWidth: rawMaxW,
    rawMaxHeight: rawMaxH,
    rawMaxDepth: rawMaxD,
  }
}

export function getCustomPartMaxLimits(params: {
  partType?: string
  partDef?: any
  materials: any
  customPartMaterials?: any[]
  customPartMaterialsByPartId?: Record<number, any[]>
}): CustomPartMaxLimits {
  const { partType, partDef, materials, customPartMaterials = [], customPartMaterialsByPartId = {} } = params
  const selectedMaterial = materials?.custom_part_material
  if (!selectedMaterial) {
    return {
      maxWidth: null,
      maxHeight: null,
      maxDepth: null,
      rawMaxWidth: null,
      rawMaxHeight: null,
      rawMaxDepth: null,
    }
  }

  const partId = partDef?.id != null ? Number(partDef.id) : undefined
  const spec = findMaterialPartSpec(selectedMaterial, partId, customPartMaterials, customPartMaterialsByPartId)

  const effectiveGrain =
    materials?.custom_part_grain ||
    resolveAutoCustomPartGrain(materials?.custom_part_material_color, spec || selectedMaterial)
  const grainKey = String(effectiveGrain?.value || effectiveGrain?.title || 'na').trim().toLowerCase()

  let rawMaxW: number | null = null
  let rawMaxH: number | null = null
  let rawMaxD: number | null = null

  if (grainKey === 'vertical') {
    rawMaxW = parsePositiveLimit(spec?.vert_max_w)
    rawMaxH = parsePositiveLimit(spec?.vert_max_h)
    rawMaxD = parsePositiveLimit(spec?.vert_max_d)
  } else if (grainKey === 'horizontal') {
    rawMaxW = parsePositiveLimit(spec?.hor_max_w)
    rawMaxH = parsePositiveLimit(spec?.hor_max_h)
    rawMaxD = parsePositiveLimit(spec?.hor_max_d)
  } else {
    rawMaxW = parsePositiveLimit(spec?.no_grain_max_w)
    rawMaxH = parsePositiveLimit(spec?.no_grain_max_h)
    rawMaxD = parsePositiveLimit(spec?.no_grain_max_d)
  }

  return mapLimitsForPartAxes(
    String(partType || partDef?.title || ''),
    rawMaxW,
    rawMaxH,
    rawMaxD,
  )
}

/**
 * Resolves conservative (tightest) max part size limits across allowed API custom part materials
 * when a specific Custom Parts Material has not been chosen yet (e.g. in Build Closet).
 */
export function getCustomPartDefaultMaxLimits(params: {
  partType?: string
  partDef?: any
  customPartMaterials?: any[]
  customPartMaterialsByPartId?: Record<number, any[]>
}): CustomPartMaxLimits {
  const { partType, partDef, customPartMaterials = [], customPartMaterialsByPartId = {} } = params
  const partId = partDef?.id != null ? Number(partDef.id) : undefined
  const pool =
    partId && Array.isArray(customPartMaterialsByPartId[partId]) && customPartMaterialsByPartId[partId].length > 0
      ? customPartMaterialsByPartId[partId]
      : customPartMaterials

  const allowed = getFilteredCustomPartMaterials(pool)
  if (allowed.length === 0) {
    return {
      maxWidth: null,
      maxHeight: null,
      maxDepth: null,
      rawMaxWidth: null,
      rawMaxHeight: null,
      rawMaxDepth: null,
    }
  }

  const pickMin = (values: Array<number | null>): number | null => {
    const valid = values.filter((v): v is number => v !== null)
    return valid.length > 0 ? Math.min(...valid) : null
  }

  const rawMaxW = pickMin(allowed.map((m: any) => parsePositiveLimit(m?.no_grain_max_w)))
  const rawMaxH = pickMin(allowed.map((m: any) => parsePositiveLimit(m?.no_grain_max_h)))
  const rawMaxD = pickMin(allowed.map((m: any) => parsePositiveLimit(m?.no_grain_max_d)))

  return mapLimitsForPartAxes(
    String(partType || partDef?.title || ''),
    rawMaxW,
    rawMaxH,
    rawMaxD,
  )
}

/**
 * Applies API max part size limits (`no_grain_max_*`, `vert_max_*`, `hor_max_*`)
 * for a custom part based on the selected custom part material & grain.
 * When any dimension exceeds its max limit, the dimension is capped at max size
 * and quantity becomes 2 (1 part + 1 additional part at max size).
 */
export function resolveCustomPartSizeConstraint(params: {
  tower: any
  partDef?: any
  materials: any
  customPartMaterials?: any[]
  customPartMaterialsByPartId?: Record<number, any[]>
}): CustomPartSizeResolution {
  const { tower, partDef, materials, customPartMaterials = [], customPartMaterialsByPartId = {} } = params
  const baseW = Number(tower?.width || 0)
  const baseH = Number(tower?.height || 0)
  const baseD = Number(tower?.depth || 0)
  const rawW = Math.max(baseW, Number(tower?.requestedWidth || 0))
  const rawH = Math.max(baseH, Number(tower?.requestedHeight || 0))
  const rawD = Math.max(baseD, Number(tower?.requestedDepth || 0))

  const { maxWidth, maxHeight, maxDepth } = getCustomPartMaxLimits({
    partType: tower?.partType,
    partDef,
    materials,
    customPartMaterials,
    customPartMaterialsByPartId,
  })

  const overW = maxWidth !== null && rawW > maxWidth
  const overH = maxHeight !== null && rawH > maxHeight
  const overD = maxDepth !== null && rawD > maxDepth

  const clampedW = overW ? maxWidth! : baseW
  const clampedH = overH ? maxHeight! : baseH
  const clampedD = overD ? maxDepth! : baseD

  const isOversized = overW || overH || overD

  return {
    width: clampedW,
    height: clampedH,
    depth: clampedD,
    maxWidth,
    maxHeight,
    maxDepth,
    isOversized,
    quantity: isOversized ? 2 : 1,
  }
}

export function isGlassDoorType(doorType: any): boolean {
  return Boolean(doorType && doorType.id === MATERIAL_IDS.GLASS_DOOR_TYPE_ID)
}

export function allowsBothGlassAndMirror(doorFinishMaterial: any): boolean {
  return Boolean(doorFinishMaterial && doorFinishMaterial.id === MATERIAL_IDS.ALUMINUM_GLASS_DOOR_ID)
}

export function hasBoxMaterialColors(boxMaterial: any): boolean {
  return Boolean(boxMaterial && BOX_MATERIALS_WITH_COLORS.includes(boxMaterial.id))
}

export function getFilteredBoxMaterialColors(boxMaterial: any, boxMaterialColors: any[]) {
  if (!boxMaterial || !boxMaterialColors) return []
  return boxMaterialColors
    .filter((color: any) => color.box_material_id === boxMaterial.id)
    .map((color: any) => ({
      id: color.id,
      title: color.color,
      image: getImageUrl(color.image),
      box_material_id: color.box_material_id,
      category_id: color.category_id,
    }))
}

export function getFilteredDrawerTypes(boxMaterial: any, doorFinishMaterial: any, allDrawerTypes: any[]) {
  if (!allDrawerTypes) return []

  const isFinishedInterior = boxMaterial && FINISHED_INTERIOR_IDS.includes(boxMaterial.id)
  let filteredDrawerTypes = allDrawerTypes

  // Filter out special drawer type if not finished interior
  if (!isFinishedInterior) {
    filteredDrawerTypes = filteredDrawerTypes.filter(
      (drawerType: any) => drawerType.id !== MATERIAL_IDS.FINISHED_INTERIOR_SPECIAL_DRAWER_ID,
    )
  }

  // Filter out restricted drawer types if door finish material has restrictive style_id
  if (doorFinishMaterial && RESTRICTIVE_STYLE_IDS.includes(doorFinishMaterial.style_id)) {
    filteredDrawerTypes = filteredDrawerTypes.filter(
      (drawerType: any) => !EXCLUDED_DRAWER_TYPE_IDS.includes(drawerType.id),
    )
  }

  return filteredDrawerTypes
}

export function areDrawerPrerequisitesMet(boxMaterial: any, doorFinishMaterial: any): boolean {
  return Boolean(boxMaterial && doorFinishMaterial)
}

export function getDrawerValidationMessage(boxMaterial: any, doorFinishMaterial: any): string {
  const messages = VALIDATION_MESSAGES.DRAWER_PREREQUISITES

  if (!boxMaterial && !doorFinishMaterial) {
    return messages.BOTH_MISSING
  } else if (!boxMaterial) {
    return messages.BOX_MISSING
  } else if (!doorFinishMaterial) {
    return messages.DOOR_MISSING
  }
  return ''
}

export function isDrawerTypeValid(
  drawerType: any,
  boxMaterial: any,
  doorFinishMaterial: any,
  allDrawerTypes: any[],
): boolean {
  if (!drawerType) return true
  const validDrawerTypes = getFilteredDrawerTypes(boxMaterial, doorFinishMaterial, allDrawerTypes)
  return validDrawerTypes.some((validType: any) => validType.id === drawerType.id)
}

export function getFilteredGrainOptions(doorFinishMaterialColor: any, allGrains: any[]) {
  return getFilteredGrains(doorFinishMaterialColor, allGrains)
}

export function isValidGrainSelection(selectedGrain: any, doorFinishMaterialColor: any, allGrains: any[]) {
  return isGrainSelectionValid(selectedGrain, doorFinishMaterialColor, allGrains)
}

export function getGrainValidationMessage(doorFinishMaterialColor: any): string {
  return getGrainSelectionMessage(doorFinishMaterialColor)
}

export function createDefaultMaterialStructure() {
  return {
    box_materials: null,
    box_material_colors: null,
    door_types: null,
    door_finish_materials: null,
    glass_or_mirror: null,
    glass_mirror_type: null,
    door_finish_material_colors: null,
    grains: null,
    glass_door_type: null,
    glass_door_materials: null,
    glass_door_material_colors: null,
    glass_door_grain: null,
    drawer_types: null,
    drawer_materials: null,
    closet_rod_style: null,
    custom_part_material: null,
    custom_part_material_color: null,
    custom_part_grain: null,
  }
}

export function resolveAutoGlassDoorType(allDoorTypes: any[] = []): any {
  const matched = findByTitleOrId(allDoorTypes, 'Glass Doors', MATERIAL_IDS.GLASS_DOOR_TYPE_ID)
  return matched || { id: MATERIAL_IDS.GLASS_DOOR_TYPE_ID, title: 'Glass Doors' }
}

function findByTitleOrId(list: any[], title: string, fallbackId?: number) {
  if (!Array.isArray(list)) return null
  const lower = title.toLowerCase()
  return (
    list.find((item) => String(item?.title || item?.color || '').trim().toLowerCase() === lower) ||
    (fallbackId !== undefined ? list.find((item) => item?.id === fallbackId) : null) ||
    null
  )
}

/**
 * Computes background defaults for hidden dropdowns so Sierra pricing always has complete selections,
 * and clears auto-applied defaults if the user later adds cabinets that make those dropdowns visible.
 */
export function computeHiddenMaterialDefaultsPatch(
  materials: any,
  towers: any[],
  roomComponents: any,
  catalogCategories: any[] = [],
): Record<string, any> {
  if (!roomComponents) return {}
  const patch: Record<string, any> = {}

  const doorsVisible = hasCabinetsWithDoors(towers)
  const glassVisible = hasGlassDoorCabinets(towers)
  const drawersVisible = hasDrawerCabinets(towers)
  const closetRodVisible = hasClosetRodCabinets(towers, catalogCategories)
  const customPartsVisible = hasCustomParts(towers)

  const glassDoorType = glassVisible ? resolveAutoGlassDoorType(roomComponents.door_types) : null

  // 1. Door Type / Material / Color / Grain defaults when hidden
  if (!doorsVisible) {
    const slabTypeForMat =
      findByTitleOrId(roomComponents.door_types, HIDDEN_MATERIAL_DEFAULTS.DOOR_TYPE_TITLE, MATERIAL_IDS.SLAB_DOOR_TYPE_ID) ||
      { id: MATERIAL_IDS.SLAB_DOOR_TYPE_ID, title: HIDDEN_MATERIAL_DEFAULTS.DOOR_TYPE_TITLE }
    const defaultDoorType = slabTypeForMat

    const melamineMat =
      (roomComponents.door_finish_materials || []).find(
        (m: any) =>
          m.door_type_id === slabTypeForMat.id &&
          String(m.title || '').trim().toLowerCase() === HIDDEN_MATERIAL_DEFAULTS.DOOR_MATERIAL_TITLE.toLowerCase(),
      ) || { id: 1, title: HIDDEN_MATERIAL_DEFAULTS.DOOR_MATERIAL_TITLE, door_type_id: slabTypeForMat.id }

    const rawWhiteColor =
      getFilteredDoorMaterialColors(melamineMat, roomComponents).find(
        (c: any) =>
          String(c.color || c.title || '').trim().toLowerCase() ===
          HIDDEN_MATERIAL_DEFAULTS.DOOR_COLOR_TITLE.toLowerCase(),
      ) || { id: 1177, color: HIDDEN_MATERIAL_DEFAULTS.DOOR_COLOR_TITLE, has_grain: 0, door_finish_material_id: melamineMat.id }
    const whiteColor = rawWhiteColor.title
      ? rawWhiteColor
      : { ...rawWhiteColor, title: rawWhiteColor.color || HIDDEN_MATERIAL_DEFAULTS.DOOR_COLOR_TITLE }

    const naGrain =
      findByTitleOrId(roomComponents.grains, HIDDEN_MATERIAL_DEFAULTS.DOOR_GRAIN_TITLE, GRAIN_IDS.N_A) ||
      { id: GRAIN_IDS.N_A, title: HIDDEN_MATERIAL_DEFAULTS.DOOR_GRAIN_TITLE }

    if (materials?.door_types?.id !== defaultDoorType.id) patch.door_types = defaultDoorType
    if (materials?.door_finish_materials?.id !== melamineMat.id) patch.door_finish_materials = melamineMat
    if (materials?.door_finish_material_colors?.id !== whiteColor.id) patch.door_finish_material_colors = whiteColor
    if (materials?.grains?.id !== naGrain.id) patch.grains = naGrain
    if (!materials?._autoDoorDefaults) patch._autoDoorDefaults = true
  } else if (materials?._autoDoorDefaults) {
    patch.door_types = null
    patch.door_finish_materials = null
    patch.door_finish_material_colors = null
    patch.grains = null
    patch._autoDoorDefaults = false
  }

  // 2. Glass Door fields: auto-set Glass Doors door type when visible, clear when hidden
  if (glassVisible && glassDoorType) {
    if (materials?.glass_door_type?.id !== glassDoorType.id) {
      patch.glass_door_type = glassDoorType
    }
  } else if (!glassVisible) {
    if (materials?.glass_door_type) patch.glass_door_type = null
    if (materials?.glass_door_materials) patch.glass_door_materials = null
    if (materials?.glass_or_mirror) patch.glass_or_mirror = null
    if (materials?.glass_mirror_type) patch.glass_mirror_type = null
    if (materials?.glass_door_material_colors) patch.glass_door_material_colors = null
    if (materials?.glass_door_grain) patch.glass_door_grain = null
  }

  // 3. Drawer Type / Drawer Material defaults when hidden
  if (!drawersVisible) {
    const defaultDrawerType =
      findByTitleOrId(
        roomComponents.drawer_types,
        HIDDEN_MATERIAL_DEFAULTS.DRAWER_TYPE_TITLE,
        MATERIAL_IDS.DEFAULT_DRAWER_TYPE_ID,
      ) || { id: MATERIAL_IDS.DEFAULT_DRAWER_TYPE_ID, title: HIDDEN_MATERIAL_DEFAULTS.DRAWER_TYPE_TITLE }

    const defaultDrawerMat =
      (roomComponents.drawer_materials || []).find(
        (m: any) =>
          m.drawer_type_id === defaultDrawerType.id &&
          String(m.title || '').trim().toLowerCase() === HIDDEN_MATERIAL_DEFAULTS.DRAWER_MATERIAL_TITLE.toLowerCase(),
      ) ||
      findByTitleOrId(
        roomComponents.drawer_materials,
        HIDDEN_MATERIAL_DEFAULTS.DRAWER_MATERIAL_TITLE,
        MATERIAL_IDS.DEFAULT_DRAWER_MATERIAL_ID,
      ) || {
        id: MATERIAL_IDS.DEFAULT_DRAWER_MATERIAL_ID,
        drawer_type_id: defaultDrawerType.id,
        title: HIDDEN_MATERIAL_DEFAULTS.DRAWER_MATERIAL_TITLE,
      }

    if (materials?.drawer_types?.id !== defaultDrawerType.id) patch.drawer_types = defaultDrawerType
    if (materials?.drawer_materials?.id !== defaultDrawerMat.id) patch.drawer_materials = defaultDrawerMat
    if (!materials?._autoDrawerDefaults) patch._autoDrawerDefaults = true
  } else if (materials?._autoDrawerDefaults) {
    patch.drawer_types = null
    patch.drawer_materials = null
    patch._autoDrawerDefaults = false
  }

  // 4. Closet Rod field: clear when no cabinet catalog has a closet rod
  if (!closetRodVisible) {
    if (materials?.closet_rod_style) patch.closet_rod_style = null
  }

  // 5. Custom Parts fields: clear when no custom parts exist in the room
  if (!customPartsVisible) {
    if (materials?.custom_part_material) patch.custom_part_material = null
    if (materials?.custom_part_material_color) patch.custom_part_material_color = null
    if (materials?.custom_part_grain) patch.custom_part_grain = null
  }

  return patch
}

export function validateFormCompleteness(
  materials: any,
  towers: any[] = [],
  catalogCategories: any[] = [],
): boolean {
  if (!materials) return false

  const boxMaterial = materials.box_materials
  const doorType = materials.door_types
  const doorFinishMaterial = materials.door_finish_materials
  const doorFinishMaterialColor = materials.door_finish_material_colors

  // Box material is always required
  if (!boxMaterial) {
    return false
  }

  // Validate box material color if required
  if (hasBoxMaterialColors(boxMaterial) && !materials.box_material_colors) {
    return false
  }

  // Door selections are always required (either user-selected or background defaults)
  if (!doorType || !doorFinishMaterial || !doorFinishMaterialColor) {
    return false
  }

  // Glass door selections are required only when glass door cabinets exist
  if (hasGlassDoorCabinets(towers)) {
    if (
      !materials.glass_door_materials ||
      !materials.glass_or_mirror ||
      !materials.glass_mirror_type ||
      !materials.glass_door_material_colors
    ) {
      return false
    }
  }

  // Drawer selections are required when drawer cabinets exist (or background defaults when hidden)
  if (hasDrawerCabinets(towers)) {
    if (!materials.drawer_types || !materials.drawer_materials) {
      return false
    }
  } else {
    const drawerPrerequisitesMet = areDrawerPrerequisitesMet(boxMaterial, doorFinishMaterial)
    const hasDrawerType = materials.drawer_types !== null && materials.drawer_types !== undefined
    const hasDrawerMaterial = materials.drawer_materials !== null && materials.drawer_materials !== undefined
    if (drawerPrerequisitesMet && hasDrawerType !== hasDrawerMaterial) {
      return false
    }
  }

  // Closet Rod is required only when at least one cabinet catalog has a closet rod
  if (hasClosetRodCabinets(towers, catalogCategories)) {
    if (!materials.closet_rod_style) {
      return false
    }
  }

  // Custom Parts Material & Color are required only when custom parts exist
  if (hasCustomParts(towers)) {
    if (!materials.custom_part_material || !materials.custom_part_material_color) {
      return false
    }
  }

  return true
}
