// ---------------------------------------------------------------------------
// Tower & Accessory domain types
// ---------------------------------------------------------------------------

import type {
  ClosetCatalogCategoryCode,
  ClosetDoorMode,
} from '../closetCatalogs'

/** An accessory placed inside a tower. */
export type RodAccessory = {
  type: 'rod'
  /** Vertical position of the rod within the tower. */
  position: 'high' | 'medium' | 'low'
  /** Number of rods (1 = single, 2 = double). */
  count: 1 | 2
}

export type ShelfSetAccessory = {
  type: 'shelf_set'
  /** Number of shelves in this set. */
  count: number
}

export type ShoeShelfAccessory = {
  type: 'shoe_shelf'
  /** Number of angled shoe shelf slots. */
  count: number
}

export type DrawerAccessory = {
  type: 'drawer'
  /** Number of drawers stacked vertically. */
  count: number
  /** Height of each drawer in current units. */
  drawerHeight: number
}

export type PropAccessory = {
  type: 'prop'
  /** ID referencing a decorative prop (clothes, shoes, etc.). */
  propId: string
}

export type Accessory =
  | RodAccessory
  | ShelfSetAccessory
  | ShoeShelfAccessory
  | DrawerAccessory
  | PropAccessory

/** Accessory level used by the slider UI (None / Low / Medium / High). */
export type AccessoryLevel = 'none' | 'low' | 'medium' | 'high'

export type CornerPosition = 'left' | 'none' | 'right'

/** A single vertical section (tower) inside the closet. */
export type Tower = {
  id: string
  /** Display label (e.g. "Tower 1"). */
  label: string
  /** Width of the tower in current units. */
  width: number
  /** Depth override (if different from the overall cabinet depth). */
  depth: number
  /** Height override (if different from the overall cabinet height). */
  height: number
  /** Door mode used for catalog-driven closet pricing. */
  doorMode?: ClosetDoorMode
  /** Customer-facing catalog category code, e.g. CAS or CDH. */
  categoryCode?: ClosetCatalogCategoryCode
  /** Customer-facing catalog category name, e.g. Shelves. */
  categoryName?: string
  /** Active catalog ID resolved for this tower's dimensions. */
  catalogId?: number
  /** Active catalog code resolved for this tower's dimensions. */
  catalogCode?: string
  /** Whether this tower is using a corner cabinet catalog/category. */
  isCorner?: boolean
  /** Corner orientation: 'left' | 'right'. */
  cornerOrientation?: 'left' | 'right'
  /** Orientation for custom parts (e.g. L Shape Vertical): 'left' | 'right'. Defaults to 'left'. */
  orientation?: 'left' | 'right'
  /** Corner cabinet section mode: 'left' | 'none' | 'right'. Defaults to 'none'. */
  cornerPosition?: CornerPosition
  /**
   * Width of the Closet Bridge piece for corner cabinets (inches).
   * Only meaningful when isCorner=true. Used to compute Total D = Main D + Bridge W.
   * Code prefix: CRB (right corner) or CLB (left corner).
   */
  cornerBridgeWidth?: number
  /**
   * Depth of the Closet Bridge piece for corner cabinets (inches).
   * Must be 15" or 18" to match corner catalog entries.
   * Defaults to the same depth as the main cabinet when first toggled.
   */
  cornerBridgeDepth?: number
  /** The type of custom part, if any (defaults to cabinet implicitly). */
  partType?: 'cabinet' | 'panel' | 'filler' | string
  /** Original requested custom part dimensions if clamped to max size in Build Closet. */
  requestedWidth?: number
  requestedHeight?: number
  requestedDepth?: number
  /** For panel/filler: the ID of the cabinet they are attached to. */
  attachedToTowerId?: string
  /** 1-box or 2-box configuration (Without Doors only). Defaults to 2. */
  boxCount?: 1 | 2
  /** Active cabinet ID resolved for this tower's exact dimensions. */
  cabinetId?: number
  /** Active cabinet code for debugging/tracing. */
  cabinetCode?: string
  /** Accessories placed inside this tower. */
  accessories: Accessory[]
  /**
   * Wall ID this tower is placed against (null/undefined = unplaced).
   * References a Wall.id from the room store.
   */
  wallId?: string | null
  /**
   * Fractional position of the tower's centre along the wall (0 = wall start, 1 = wall end).
   * Clamped at render/move time so the tower stays fully within the wall.
   */
  positionAlongWall?: number
  /**
   * Outset distance (in cm) — the gap between the wall and the front face of
   * the tower/shelve. Defaults to 0 when absent.
   */
  outset?: number
  /**
   * Elevation distance (in cm) — the gap between the floor and the bottom of
   * the tower/shelve. Defaults to 0 when absent.
   */
  elevation?: number
  /** Gap between the cabinet and the door, used for "with_doors" mode. Default 0.125 inches */
  doorGap?: number
  /** Thickness of the door, used for "with_doors" mode. Default 0.75 inches */
  doorThickness?: number
  /** Width of the door, used for "with_doors" mode. Defaults to tower width if not set. */
  doorWidth?: number
  /** Height of the door, used for "with_doors" mode. Defaults to tower height if not set. */
  doorHeight?: number
  /** Hinge side for the door. Defaults to 'left'. */
  doorHinge?: 'left' | 'right'
  /** Number of doors for this cabinet. Defaults to 1 (or 2 based on width). */
  doorCount?: 1 | 2
  /** Whether the door is a glass door (with an inner glass insert). */
  isGlassDoor?: boolean
  /** Number of shelves resolved from the API catalog (e.g. for CLH / CAS / CRD / CSS). */
  numberOfShelves?: number
  /** Does the cabinet support 1 door? (from database) */
  oneDoor?: number
  /** Does the cabinet support 2 doors? (from database) */
  twoDoors?: number
  /** Orientation of the blind area for blind corner cabinets with doors: 'left' | 'right'. */
  blindOrientation?: 'left' | 'right'
  /** Width of the blind section (non-door area) in inches. Defaults to 24. */
  blindWidth?: number
  /**
   * For CRD cabinets: height of the lower (drawer) section in inches.
   * Derived from the `hor_line` field in the API cabinet record.
   * When set, drawers are confined to the lower zone and shelves to the upper zone.
   */
  crdSplitHeight?: number
}

/**
 * Checks whether a tower is a blind corner cabinet with doors.
 */
export function isBlindCornerCabinet(tower: Tower | null | undefined): boolean {
  if (!tower) return false
  if (tower.doorMode !== 'with_doors') return false
  if (tower.partType && tower.partType !== 'cabinet') return false
  const code = tower.categoryCode
  const isCornerCat = code === 'CCS' || code === 'CCH' || code === 'CCL'
  const nameHasBlind = Boolean(
    tower.categoryName?.toLowerCase().includes('blind') ||
    tower.label?.toLowerCase().includes('blind')
  )
  const isCorner = Boolean(
    tower.isCorner ||
    tower.cornerPosition === 'left' ||
    tower.cornerPosition === 'right' ||
    tower.cornerOrientation === 'left' ||
    tower.cornerOrientation === 'right'
  )
  return isCornerCat || nameHasBlind || isCorner || Boolean(tower.blindOrientation)
}

/**
 * Checks whether a tower is a corner cabinet (configured as left/right corner).
 */
export function isCornerCabinet(tower: Tower | null | undefined): boolean {
  if (!tower) return false
  if (tower.partType && tower.partType !== 'cabinet') return false
  const code = tower.categoryCode
  const isCornerCat = code === 'CCS' || code === 'CCH' || code === 'CCL'
  const isCorner = Boolean(
    tower.isCorner ||
    tower.cornerPosition === 'left' ||
    tower.cornerPosition === 'right' ||
    tower.cornerOrientation === 'left' ||
    tower.cornerOrientation === 'right'
  )
  return isCornerCat || isCorner
}

/**
 * Checks whether a tower should render an elevation split (either as a blind corner cabinet
 * or as a corner cabinet based on bridge depth).
 */
export function hasTowerElevationSplit(tower: Tower | null | undefined): boolean {
  if (!tower) return false
  if (tower.partType && tower.partType !== 'cabinet') return false
  return isBlindCornerCabinet(tower) || isCornerCabinet(tower)
}

export type TowerBlindLayout = {
  orientation: 'left' | 'right'
  blindWidth: number
  doorWidth: number
  blindOffsetFromLeft: number
  doorOffsetFromLeft: number
  splitOffsetFromLeft: number
  panelLabel?: string
  isCorner?: boolean
}

export function getTowerBlindLayout(tower: Tower): TowerBlindLayout {
  const totalW = tower.width
  const code = tower.categoryCode
  const isBlindCat = code === 'CCS' || code === 'CCH' || code === 'CCL'
  const nameHasBlind = Boolean(
    tower.categoryName?.toLowerCase().includes('blind') ||
    tower.label?.toLowerCase().includes('blind')
  )
  const isBlindType = isBlindCat || nameHasBlind || Boolean(tower.blindWidth !== undefined && !tower.cornerPosition)

  const isCorner = Boolean(
    tower.isCorner ||
    tower.cornerPosition === 'left' ||
    tower.cornerPosition === 'right' ||
    tower.cornerOrientation === 'left' ||
    tower.cornerOrientation === 'right'
  )

  let orientation: 'left' | 'right' = 'left'
  let rawBlindW = 24
  let panelLabel = 'Blind'

  if (isCorner && !isBlindType) {
    // Corner cabinet based on Bridge Depth
    orientation =
      tower.cornerPosition === 'right' || tower.cornerOrientation === 'right'
        ? 'right'
        : 'left'
    rawBlindW =
      typeof tower.cornerBridgeDepth === 'number' && !isNaN(tower.cornerBridgeDepth)
        ? tower.cornerBridgeDepth
        : typeof tower.depth === 'number' && !isNaN(tower.depth)
        ? tower.depth
        : 15
    panelLabel = 'Bridge'
  } else {
    // Blind corner cabinet based on Blind Width
    orientation = tower.blindOrientation ?? 'left'
    rawBlindW =
      typeof tower.blindWidth === 'number' && !isNaN(tower.blindWidth)
        ? tower.blindWidth
        : 24
    panelLabel = 'Blind'
  }

  const maxBlindW = Math.max(1, totalW - 1)
  const blindWidth = Math.max(1, Math.min(maxBlindW, rawBlindW))
  const doorWidth = Math.max(0, totalW - blindWidth)

  let blindOffset = 0
  let doorOffset = 0
  let splitOffset = 0

  if (orientation === 'left') {
    blindOffset = 0
    doorOffset = blindWidth
    splitOffset = blindWidth
  } else {
    doorOffset = 0
    blindOffset = doorWidth
    splitOffset = doorWidth
  }

  return {
    orientation,
    blindWidth,
    doorWidth,
    blindOffsetFromLeft: blindOffset,
    doorOffsetFromLeft: doorOffset,
    splitOffsetFromLeft: splitOffset,
    panelLabel,
    isCorner: isCorner && !isBlindType,
  }
}

// ---- Factory helpers ------------------------------------------------------

let _towerIdCounter = 0
export function createTowerId(): string {
  return `tower_${++_towerIdCounter}_${Date.now().toString(36)}`
}

/** Standard tower depth options (in cm — roughly matching 14", 16", 20", 24"). */
export const TOWER_DEPTH_OPTIONS = [
  { label: '14"', valueCm: 35.5 },
  { label: '16"', valueCm: 40.6 },
  { label: '20"', valueCm: 50.8 },
  { label: '24"', valueCm: 61.0 },
] as const

/** Standard tower height options (in cm — roughly matching 84", 96"). */
export const TOWER_HEIGHT_OPTIONS = [
  { label: '84"', valueCm: 213.4 },
  { label: '96"', valueCm: 243.8 },
] as const

/**
 * Map a slider level to a concrete accessory count/config.
 */
export function accessoryLevelToCount(level: AccessoryLevel): number {
  switch (level) {
    case 'none': return 0
    case 'low': return 1
    case 'medium': return 3
    case 'high': return 5
  }
}

/**
 * Create a default tower with basic shelves.
 */
export function createDefaultTower(
  width = 60,
  depth = 61,
  height = 213.4,
  index = 1,
): Tower {
  return {
    id: createTowerId(),
    label: `Tower ${index}`,
    width,
    depth,
    height,
    accessories: [
      { type: 'rod', position: 'high', count: 1 },
      { type: 'shelf_set', count: 3 },
    ],
  }
}
