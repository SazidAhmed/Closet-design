<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import TopToolbar from "../../../components/TopToolbar.vue";
import OpenDesignModal from "../../../components/OpenDesignModal.vue";
import FooterBar from "../../../components/FooterBar.vue";
import RoomPlanPreview from "../../../components/RoomPlanPreview.vue";
import FloorPlan from "./FloorPlan.vue";
import { useAppStore } from "../../../stores/useAppStore";
import { useClosetStore } from "../../../stores/useClosetStore";
import { useRoomStore } from "../../../stores/useRoomStore";
import { useSelectionStore } from "../../../stores/useSelectionStore";
import { useHistoryStore } from "../../../stores/useHistoryStore";
import { useUnit } from "../../../composables/useUnit";
import { useSaveCloset } from "../../../composables/useSaveCloset";
import {
  getCategoriesForDoorMode,
  getCategoryLimits,
  getCornerTotalDepth,
  isOneBoxAvailable,
  resolveCatalogForTower,
  setActiveCategories,
  type ClosetCatalogCategory,
  type ClosetCatalogCategoryCode,
  type ClosetCatalogLimits,
  type ClosetDoorMode,
} from "../domain/closetCatalogs";
import {
  type CornerPosition,
  isBlindCornerCabinet,
} from "../domain/types/tower";
import { snapTo16th, parseFractionInput } from "../domain/snapUtils";
import {
  getCustomPartDefaultMaxLimits,
  getCustomPartMaxLimits,
  isCabinetTower,
} from "../../../composables/useMaterialHelpers";
import { Plus, Trash2 } from "lucide-vue-next";

const appStore = useAppStore();
const closet = useClosetStore();
const room = useRoomStore();
const selection = useSelectionStore();
const historyStore = useHistoryStore();
const { fmt, fromCm } = useUnit();
const { saveStatus, handleSaveDesign, isOpenModalOpen, openDesignModal, closeDesignModal } = useSaveCloset();

/** Format a number to 4 decimal places (snapped to 1/16th inch). */
function truncTo4(value: number): string {
  const snapped = snapTo16th(value);
  return snapped.toFixed(4);
}

const selectedDoorMode = ref<ClosetDoorMode>("without_doors");
const showElevation = ref(false);
const currentElevationWallId = ref<string | null>(null);

const closetTitle = computed(() => {
  return (
    closet.currentClosetName ||
    (closet.closets && closet.closets.length > 0
      ? closet.closets[closet.closets.length - 1].name
      : "")
  );
});
const showSelectionWarning = ref(false);
const showNoSpaceWarning = ref(false);
const pendingCustomPart = ref<string | null>(null);

const allowedCustomParts = [
  "panel",
  "filler",
  "toe kick",
  "l shape vertical",
  "l shape horizontal",
];

const filteredCustomParts = computed(() => {
  return closet.customParts.filter((part) =>
    allowedCustomParts.includes(part.title.toLowerCase()),
  );
});

const visibleCategories = computed(() => {
  const storeCategories = closet.catalogCategoriesForMode(
    selectedDoorMode.value,
  );
  if (storeCategories && storeCategories.length > 0) {
    return storeCategories;
  }
  return getCategoriesForDoorMode(selectedDoorMode.value);
});

watch(
  visibleCategories,
  (categories) => {
    console.log(
      `[BuildCloset] Visible Categories loaded for door mode "${selectedDoorMode.value}":`,
      JSON.parse(JSON.stringify(categories)),
    );
  },
  { immediate: true, deep: true },
);

const selectedTower = computed(
  () =>
    closet.towers.find((tower) => tower.id === selection.selectedTowerId) ??
    null,
);

const selectedTowerLimits = computed<ClosetCatalogLimits | null>(() => {
  const tower = selectedTower.value;
  if (!tower?.doorMode || !tower.categoryCode) return null;
  const isCorner =
    tower.isCorner ??
    (tower.cornerPosition === "left" ||
      tower.cornerPosition === "right" ||
      tower.cornerOrientation === "left" ||
      tower.cornerOrientation === "right");
  const position =
    tower.cornerPosition ??
    tower.cornerOrientation ??
    (isCorner ? "left" : "none");

  // Use the specific catalog for the tower's depth, not the whole category
  const catalog = resolveCatalogForTower(
    tower.doorMode,
    tower.categoryCode,
    tower.depth,
    isCorner,
    position,
  );

  if (!catalog) {
    return getCategoryLimits(tower.doorMode, tower.categoryCode);
  }

  let minW = catalog.minW;
  minW = isCorner ? Math.max(minW, 30) : minW;

  return {
    minW,
    maxW: catalog.maxW,
    minH: catalog.minH,
    maxH: catalog.maxH,
    minD: catalog.minD, // Not strictly true for category, but safe for display limits of current catalog
    maxD: catalog.maxD,
  };
});

const selectedTowerCustomPartLimits = computed(() => {
  const tower = selectedTower.value;
  if (!tower || isCabinetTower(tower)) return null;
  const partTypeRaw = String(tower.partType || tower.label || "").trim().toLowerCase();
  const matchedPart = (closet.customParts || []).find(
    (p: any) => String(p?.title || "").trim().toLowerCase() === partTypeRaw,
  );
  if (closet.materials?.custom_part_material) {
    return getCustomPartMaxLimits({
      partType: tower.partType,
      partDef: matchedPart,
      materials: closet.materials,
      customPartMaterials: closet.customPartMaterials,
      customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
    });
  }
  return getCustomPartDefaultMaxLimits({
    partType: tower.partType,
    partDef: matchedPart,
    customPartMaterials: closet.customPartMaterials,
    customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
  });
});

/**
 * Maximum elevation (in display units) — the tower must stay fully inside
 * the room height, so max = roomHeight - towerHeight (min 0).
 */
const maxElevationIn = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return 0;
  return Math.max(0, room.height - tower.height);
});

const maxHeightIn = computed(() => {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  if (!tower) return Infinity;

  // 1. Room-height ceiling (tower bottom + height ≤ room height)
  const towerElevationIn =
    typeof tower.elevation === "number" && !isNaN(tower.elevation)
      ? Math.max(0, tower.elevation)
      : 0;
  let maxH = Math.max(0, room.height - towerElevationIn);

  // 2. Window constraint — only when the tower is placed on a wall
  if (wall) {
    const pos = tower.positionAlongWall ?? 0.5;
    const centerIn = pos * wall.length;
    const halfW = tower.width / 2;
    const towerLeft = centerIn - halfW;
    const towerRight = centerIn + halfW;

    for (const item of room.items) {
      if (item.wallId !== wall.id) continue;
      if (item.type !== "window") continue;

      const itemLeft = item.leftPosition ?? 0;
      const itemRight = itemLeft + item.width;

      // Does the window horizontally overlap the tower?
      const hOverlap = itemLeft < towerRight && itemRight > towerLeft;
      if (!hOverlap) continue;

      const defaultElevationIn = 42;
      const windowBottomIn =
        typeof item.elevation === "number" && !isNaN(item.elevation)
          ? Math.max(0, item.elevation)
          : defaultElevationIn;

      // Tower height must not cause the tower top to exceed the window bottom
      const allowedHeight = Math.max(0, windowBottomIn - towerElevationIn);
      maxH = Math.min(maxH, allowedHeight);
    }
  }

  return maxH;
});

/**
 * Clearance left (cm) — usable wall space to the left of the tower's left edge.
 * Clearance right (cm) — usable wall space to the right of the tower's right edge.
 *
 * Accounts for:
 *  1. Corner margins — full wall thickness is consumed by connected walls.
 *     Mirrors the elevation view's elevationHorizontalBoundsForWall logic so that
 *     clearance reads 0 when the tower is flush with the usable wall boundary.
 *  2. Placed doors/windows — any opening whose interval overlaps the clearance
 *     zone further restricts the available space.
 *  3. Other towers on the same wall.
 */
const clearances = computed(() => {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  if (!tower || !wall) return null;

  // Tower left/right edges in wall-axis
  const pos = tower.positionAlongWall ?? 0.5;
  const centerIn = pos * wall.length;
  const halfW = tower.width / 2;
  const towerLeft = centerIn - halfW;
  const towerRight = centerIn + halfW;

  const CONN_TOL = 1; // cm — same tolerance used in FloorPlan wallConnectivityForWall
  const wallStartPt: [number, number] = [wall.position[0], wall.position[1]];
  const wallEndPt: [number, number] = [
    wall.position[0] + Math.cos(wall.angle) * wall.length,
    wall.position[1] + Math.sin(wall.angle) * wall.length,
  ];

  const startConnectedWalls: typeof room.walls = [];
  const endConnectedWalls: typeof room.walls = [];
  // Track the depth of any adjacent-corner tower blocking start/end.
  // 0 means no adjacent tower blocks that corner.
  let startAdjacentDepth = 0;
  let endAdjacentDepth = 0;
  let startAdjacentHasDoors = false;
  let endAdjacentHasDoors = false;

  for (const other of room.walls) {
    if (other.id === wall.id) continue;
    const oStart: [number, number] = [other.position[0], other.position[1]];
    const oEnd: [number, number] = [
      other.position[0] + Math.cos(other.angle) * other.length,
      other.position[1] + Math.sin(other.angle) * other.length,
    ];
    const hit = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

    if (hit(wallStartPt, oStart) || hit(wallStartPt, oEnd)) {
      startConnectedWalls.push(other);
    }
    if (hit(wallEndPt, oStart) || hit(wallEndPt, oEnd)) {
      endConnectedWalls.push(other);
    }
  }

  const startMargin = 0;
  const endMargin = 0;

  // Usable wall boundaries (matches elevationHorizontalBoundsForWall with wall.thickness/2)
  let effectiveLeft = startMargin;
  let effectiveRight = Math.max(startMargin, wall.length - endMargin);

  const towerElevationIn =
    typeof tower.elevation === "number" && !isNaN(tower.elevation)
      ? Math.max(0, tower.elevation)
      : 0;
  const towerTopIn = towerElevationIn + tower.height;

  // ── 2. Door / window obstructions ───────────────────────────────────────
  const epsilon = 0.0001; // tolerance to handle floating point rounding when flush

  for (const item of room.items) {
    if (item.wallId !== wall.id) continue;
    if (item.category !== "door" && item.type !== "window") continue;

    const defaultElevation = item.type === "window" ? 42 : 0;
    const itemBottomIn = Math.max(
      0,
      typeof item.elevation === "number" && !isNaN(item.elevation)
        ? item.elevation
        : defaultElevation,
    );
    const itemTopIn = itemBottomIn + item.height;

    const verticalOverlap =
      itemBottomIn < towerTopIn && itemTopIn > towerElevationIn;
    if (!verticalOverlap) continue;

    const itemLeft = item.leftPosition;
    const itemRight = itemLeft + item.width;
    const itemCenter = itemLeft + item.width / 2;

    if (itemCenter < centerIn) {
      effectiveLeft = Math.max(effectiveLeft, itemRight);
    } else if (itemCenter > centerIn) {
      effectiveRight = Math.min(effectiveRight, itemLeft);
    } else {
      if (itemRight <= towerLeft + epsilon) {
        effectiveLeft = Math.max(effectiveLeft, itemRight);
      }
      if (itemLeft >= towerRight - epsilon) {
        effectiveRight = Math.min(effectiveRight, itemLeft);
      }
    }
  }

  // ── 3. Towers on adjacent connected walls ──────────────────────────────────
  // If a tower on an adjacent wall is close to the corner, its depth protrudes
  // along our current wall and can block the corner space.
  for (const otherTower of closet.towers) {
    if (otherTower.id === tower.id) continue;

    const isAtStart = startConnectedWalls.some(
      (w) => w.id === otherTower.wallId,
    );
    const isAtEnd = endConnectedWalls.some((w) => w.id === otherTower.wallId);
    if (!isAtStart && !isAtEnd) continue;

    const otherWall = room.walls.find((w) => w.id === otherTower.wallId);
    if (!otherWall) continue;

    const otherElevationIn =
      typeof otherTower.elevation === "number" && !isNaN(otherTower.elevation)
        ? Math.max(0, otherTower.elevation)
        : 0;
    const otherTopIn = otherElevationIn + otherTower.height;

    const isToeKick = tower.partType?.toLowerCase() === "toe kick";
    const isOtherToeKick = otherTower.partType?.toLowerCase() === "toe kick";
    if (isToeKick !== isOtherToeKick) continue;

    const isCustom =
      isToeKick ||
      tower.partType?.toLowerCase() === "l shape horizontal" ||
      tower.partType?.toLowerCase() === "filler";
    const isOtherCustom =
      isOtherToeKick ||
      otherTower.partType?.toLowerCase() === "l shape horizontal" ||
      otherTower.partType?.toLowerCase() === "filler";
    const verticalOverlap =
      otherElevationIn < towerTopIn && otherTopIn > towerElevationIn;
    if (!verticalOverlap) continue;

    const otherPos = otherTower.positionAlongWall ?? 0.5;
    const otherCenterIn = otherPos * otherWall.length;
    const otherHalfW = otherTower.width / 2;
    const otherLeft = otherCenterIn - otherHalfW;
    const otherRight = otherCenterIn + otherHalfW;

    if (isAtStart) {
      const oStart: [number, number] = [
        otherWall.position[0],
        otherWall.position[1],
      ];
      const oEnd: [number, number] = [
        otherWall.position[0] + Math.cos(otherWall.angle) * otherWall.length,
        otherWall.position[1] + Math.sin(otherWall.angle) * otherWall.length,
      ];
      const hit = (a: [number, number], b: [number, number]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

      let distFromCorner = Infinity;
      if (hit(wallStartPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallStartPt, oEnd)) {
        distFromCorner = Math.max(0, otherWall.length - otherRight);
      }

      const otherHalfThickness =
        typeof otherWall.thickness === "number" && otherWall.thickness > 0
          ? otherWall.thickness / 2
          : 0;
      let oStartMargin = 0,
        oEndMargin = 0;
      for (const w of room.walls) {
        if (w.id === otherWall.id) continue;
        const wStart: [number, number] = [w.position[0], w.position[1]];
        const wEnd: [number, number] = [
          w.position[0] + Math.cos(w.angle) * w.length,
          w.position[1] + Math.sin(w.angle) * w.length,
        ];
        if (hit(oStart, wStart) || hit(oStart, wEnd))
          oStartMargin = otherHalfThickness;
        if (hit(oEnd, wStart) || hit(oEnd, wEnd))
          oEndMargin = otherHalfThickness;
      }
      const totalOtherWidth = closet.towers
        .filter((t) => t.wallId === otherWall.id)
        .reduce(
          (sum, t) => sum + (typeof t.width === "number" ? t.width : 0),
          0,
        );
      const oPhysUsable = Math.max(
        0,
        otherWall.length - oStartMargin - oEndMargin,
      );
      const oPhysGap = Math.max(0, oPhysUsable - totalOtherWidth);
      const oNomGap = Math.max(0, otherWall.length - totalOtherWidth);
      const oGapScale = oPhysGap > 0.1 ? oNomGap / oPhysGap : 1;

      let uiClearance =
        Math.max(
          0,
          distFromCorner -
            (hit(wallStartPt, oStart) ? oStartMargin : oEndMargin),
        ) * oGapScale;

      const isLShapeV = tower.partType?.toLowerCase() === "l shape vertical";
      const isFiller = tower.partType?.toLowerCase() === "filler";
      const towerOutset =
        typeof tower.outset === "number" && !isNaN(tower.outset)
          ? tower.outset
          : isLShapeV
            ? 20.875
            : isFiller
              ? 14.25
              : 0;
      const towerReach =
        (typeof tower.depth === "number" && !isNaN(tower.depth)
          ? tower.depth
          : 0) + towerOutset;

      if (distFromCorner < towerReach - epsilon) {
        const isOtherLShapeV =
          otherTower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = otherTower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof otherTower.outset === "number" && !isNaN(otherTower.outset)
            ? otherTower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const otherBridge =
          otherTower.isCorner &&
          typeof otherTower.cornerBridgeWidth === "number" &&
          otherTower.cornerBridgeWidth > 0
            ? otherTower.cornerBridgeWidth
            : 0;
        const newEffLeft =
          (typeof otherTower.depth === "number" && !isNaN(otherTower.depth)
            ? otherTower.depth
            : 0) +
          otherBridge +
          otherOutset;
        // Track the depth that should appear in the nominal display
        startAdjacentDepth = Math.max(startAdjacentDepth, newEffLeft);
        if (
          otherTower.doorMode === "with_doors" &&
          (!otherTower.partType || otherTower.partType.toLowerCase() === "cabinet")
        ) {
          startAdjacentHasDoors = true;
        }
      }
    }

    if (isAtEnd) {
      const oStart: [number, number] = [
        otherWall.position[0],
        otherWall.position[1],
      ];
      const oEnd: [number, number] = [
        otherWall.position[0] + Math.cos(otherWall.angle) * otherWall.length,
        otherWall.position[1] + Math.sin(otherWall.angle) * otherWall.length,
      ];
      const hit = (a: [number, number], b: [number, number]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

      let distFromCorner = Infinity;
      if (hit(wallEndPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallEndPt, oEnd)) {
        distFromCorner = Math.max(0, otherWall.length - otherRight);
      }

      const otherHalfThickness =
        typeof otherWall.thickness === "number" && otherWall.thickness > 0
          ? otherWall.thickness / 2
          : 0;
      let oStartMargin = 0,
        oEndMargin = 0;
      for (const w of room.walls) {
        if (w.id === otherWall.id) continue;
        const wStart: [number, number] = [w.position[0], w.position[1]];
        const wEnd: [number, number] = [
          w.position[0] + Math.cos(w.angle) * w.length,
          w.position[1] + Math.sin(w.angle) * w.length,
        ];
        if (hit(oStart, wStart) || hit(oStart, wEnd))
          oStartMargin = otherHalfThickness;
        if (hit(oEnd, wStart) || hit(oEnd, wEnd))
          oEndMargin = otherHalfThickness;
      }
      const totalOtherWidth = closet.towers
        .filter((t) => t.wallId === otherWall.id)
        .reduce(
          (sum, t) => sum + (typeof t.width === "number" ? t.width : 0),
          0,
        );
      const oPhysUsable = Math.max(
        0,
        otherWall.length - oStartMargin - oEndMargin,
      );
      const oPhysGap = Math.max(0, oPhysUsable - totalOtherWidth);
      const oNomGap = Math.max(0, otherWall.length - totalOtherWidth);
      const oGapScale = oPhysGap > 0.1 ? oNomGap / oPhysGap : 1;

      let uiClearance =
        Math.max(
          0,
          distFromCorner - (hit(wallEndPt, oStart) ? oStartMargin : oEndMargin),
        ) * oGapScale;

      const isLShapeV = tower.partType?.toLowerCase() === "l shape vertical";
      const isFiller = tower.partType?.toLowerCase() === "filler";
      const towerOutset =
        typeof tower.outset === "number" && !isNaN(tower.outset)
          ? tower.outset
          : isLShapeV
            ? 20.875
            : isFiller
              ? 14.25
              : 0;
      const towerReach =
        (typeof tower.depth === "number" && !isNaN(tower.depth)
          ? tower.depth
          : 0) + towerOutset;

      if (distFromCorner < towerReach - epsilon) {
        const isOtherLShapeV =
          otherTower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = otherTower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof otherTower.outset === "number" && !isNaN(otherTower.outset)
            ? otherTower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const otherBridge =
          otherTower.isCorner &&
          typeof otherTower.cornerBridgeWidth === "number" &&
          otherTower.cornerBridgeWidth > 0
            ? otherTower.cornerBridgeWidth
            : 0;
        const otherDepth =
          (typeof otherTower.depth === "number" && !isNaN(otherTower.depth)
            ? otherTower.depth
            : 0) +
          otherBridge +
          otherOutset;
        // Track the depth that should appear in the nominal display
        endAdjacentDepth = Math.max(endAdjacentDepth, otherDepth);
        if (
          otherTower.doorMode === "with_doors" &&
          (!otherTower.partType || otherTower.partType.toLowerCase() === "cabinet")
        ) {
          endAdjacentHasDoors = true;
        }
      }
    }
  }

  // Account for blocked corners before saving global boundaries
  effectiveLeft = Math.max(effectiveLeft, startAdjacentDepth);
  effectiveRight = Math.min(effectiveRight, wall.length - endAdjacentDepth);

  // Save the global boundaries before same-wall towers restrict it further
  const globalEffectiveLeft = effectiveLeft;
  const globalEffectiveRight = effectiveRight;

  // ── 4. Other towers on the same wall ──────────────────────────────────────
  for (const otherTower of closet.towers) {
    if (otherTower.id === tower.id) continue;
    if (otherTower.wallId !== wall.id) continue;

    const otherElevationIn =
      typeof otherTower.elevation === "number" && !isNaN(otherTower.elevation)
        ? Math.max(0, otherTower.elevation)
        : 0;
    const otherTopIn = otherElevationIn + otherTower.height;

    const isToeKick = tower.partType?.toLowerCase() === "toe kick";
    const isOtherToeKick = otherTower.partType?.toLowerCase() === "toe kick";
    if (isToeKick !== isOtherToeKick) continue;

    const isCustom =
      isToeKick ||
      tower.partType?.toLowerCase() === "l shape horizontal" ||
      tower.partType?.toLowerCase() === "filler";
    const isOtherCustom =
      isOtherToeKick ||
      otherTower.partType?.toLowerCase() === "l shape horizontal" ||
      otherTower.partType?.toLowerCase() === "filler";
    const verticalOverlap =
      otherElevationIn < towerTopIn && otherTopIn > towerElevationIn;
    if (!verticalOverlap) continue;

    const otherPos = otherTower.positionAlongWall ?? 0.5;
    const otherCenterIn = otherPos * wall.length;
    const otherHalfW = otherTower.width / 2;
    const otherLeft = otherCenterIn - otherHalfW;
    const otherRight = otherCenterIn + otherHalfW;

    if (otherCenterIn < centerIn) {
      effectiveLeft = Math.max(effectiveLeft, otherRight);
    } else if (otherCenterIn > centerIn) {
      effectiveRight = Math.min(effectiveRight, otherLeft);
    } else {
      if (otherLeft < towerLeft) {
        effectiveLeft = Math.max(effectiveLeft, otherRight);
      }
      if (otherRight > towerRight) {
        effectiveRight = Math.min(effectiveRight, otherLeft);
      }
    }
  }

  const rawLeft = towerLeft - effectiveLeft;
  const rawRight = effectiveRight - towerRight;

  // ── 5. Clearance scaling (removed) ───────────────────────
  // The clearance displayed is now the physical available space in the room.
  let gapScale = 1;

  let uiLeft = rawLeft * gapScale;
  let uiRight = rawRight * gapScale;

  const isCornerClearancePart =
    tower.partType?.toLowerCase() === "l shape vertical" ||
    tower.partType?.toLowerCase() === "panel" ||
    tower.partType?.toLowerCase() === "filler";
  const startCornerClearance =
    startAdjacentDepth > 0 && isCornerClearancePart && startAdjacentHasDoors
      ? 0.875
      : 0;
  const endCornerClearance =
    endAdjacentDepth > 0 && isCornerClearancePart && endAdjacentHasDoors
      ? 0.875
      : 0;

  return {
    left: uiLeft < epsilon ? 0 : Math.max(0, uiLeft),
    right: uiRight < epsilon ? 0 : Math.max(0, uiRight),
    effectiveLeft,
    effectiveRight,
    minAllowedLeft: Math.max(
      effectiveLeft,
      startAdjacentDepth + startCornerClearance,
    ),
    maxAllowedRight: Math.min(
      effectiveRight,
      wall.length - (endAdjacentDepth + endCornerClearance),
    ),
    gapScale,
  };
});

const maxAllowedWidth = computed(() => {
  let maxW = selectedTowerLimits.value
    ? selectedTowerLimits.value.maxW
    : Infinity;
  const c = clearances.value;
  if (c) {
    maxW = Math.min(maxW, c.maxAllowedRight - c.minAllowedLeft);
  }
  return maxW === Infinity ? undefined : maxW;
});

/** Wall the selected tower is placed on */
const selectedTowerWall = computed(() => {
  const tower = selectedTower.value;
  if (!tower?.wallId) return null;
  return room.walls.find((w) => w.id === tower.wallId) ?? null;
});

onMounted(async () => {
  appStore.setStep("design");

  await closet.loadCatalogs(true);
  await Promise.all([
    closet.loadCustomParts(),
    closet.loadCustomPartMaterials?.(),
  ]);
  await closet.loadCustomPartMaterialsForTowers?.();
  enforceCustomPartMaxLimits();

  if (closet.towers.length === 0 && closet.currentCloset) {
    const saved = closet.currentCloset.shelves || closet.currentCloset.towers;
    if (Array.isArray(saved) && saved.length > 0) {
      closet.setTowers(JSON.parse(JSON.stringify(saved)));
    }
  }

  if (!selection.selectedTowerId && closet.towers[0]) {
    selection.selectTower(closet.towers[0].id);
  }

  // Clamp any towers whose stored position falls outside the usable wall boundary.
  // This can happen when positions were saved before wall-thickness margins were enforced.
  sanitizeAllTowerPositions();
});

function enforceCustomPartMaxLimits() {
  for (const tower of closet.towers) {
    if (!tower || isCabinetTower(tower)) continue;
    const partTypeRaw = String(tower.partType || tower.label || "").trim().toLowerCase();
    const matchedPart = (closet.customParts || []).find(
      (p: any) => String(p?.title || "").trim().toLowerCase() === partTypeRaw,
    );
    const limits = closet.materials?.custom_part_material
      ? getCustomPartMaxLimits({
          partType: tower.partType,
          partDef: matchedPart,
          materials: closet.materials,
          customPartMaterials: closet.customPartMaterials,
          customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
        })
      : getCustomPartDefaultMaxLimits({
          partType: tower.partType,
          partDef: matchedPart,
          customPartMaterials: closet.customPartMaterials,
          customPartMaterialsByPartId: closet.customPartMaterialsByPartId,
        });

    const patch: Record<string, any> = {};
    if (limits.maxWidth !== null && Number(tower.width || 0) > limits.maxWidth) {
      patch.requestedWidth = Math.max(Number(tower.requestedWidth || 0), Number(tower.width));
      patch.width = limits.maxWidth;
    }
    if (limits.maxHeight !== null && Number(tower.height || 0) > limits.maxHeight) {
      patch.requestedHeight = Math.max(Number(tower.requestedHeight || 0), Number(tower.height));
      patch.height = limits.maxHeight;
    }
    if (limits.maxDepth !== null && Number(tower.depth || 0) > limits.maxDepth) {
      patch.requestedDepth = Math.max(Number(tower.requestedDepth || 0), Number(tower.depth));
      patch.depth = limits.maxDepth;
    }
    if (Object.keys(patch).length > 0) {
      closet.updateTower(tower.id, patch);
    }
  }
}

watch(
  () => closet.towers.length,
  async () => {
    await closet.loadCustomPartMaterialsForTowers?.();
    enforceCustomPartMaxLimits();
  },
);

/**
 * For every tower on a wall, clamp its positionAlongWall so the tower stays
 * within the usable span [startMargin, wall.length - endMargin] where each
 * margin equals wall.thickness when that endpoint is connected to another wall.
 */
function sanitizeAllTowerPositions() {
  const CONN_TOL = 1;
  for (const tower of closet.towers) {
    if (!tower.wallId) continue;
    const wall = room.walls.find((w) => w.id === tower.wallId);
    if (!wall) continue;

    const wallThickness =
      typeof wall.thickness === "number" && wall.thickness > 0
        ? wall.thickness
        : 0;

    const wallStartPt: [number, number] = [wall.position[0], wall.position[1]];
    const wallEndPt: [number, number] = [
      wall.position[0] + Math.cos(wall.angle) * wall.length,
      wall.position[1] + Math.sin(wall.angle) * wall.length,
    ];

    let startConnected = false;
    let endConnected = false;
    for (const other of room.walls) {
      if (other.id === wall.id) continue;
      const oStart: [number, number] = [other.position[0], other.position[1]];
      const oEnd: [number, number] = [
        other.position[0] + Math.cos(other.angle) * other.length,
        other.position[1] + Math.sin(other.angle) * other.length,
      ];
      const hit = (a: [number, number], b: [number, number]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;
      if (
        !startConnected &&
        (hit(wallStartPt, oStart) || hit(wallStartPt, oEnd))
      )
        startConnected = true;
      if (!endConnected && (hit(wallEndPt, oStart) || hit(wallEndPt, oEnd)))
        endConnected = true;
      if (startConnected && endConnected) break;
    }

    const isCustomPart =
      tower.partType?.toLowerCase() === "toe kick" ||
      tower.partType?.toLowerCase() === "l shape horizontal" ||
      tower.partType?.toLowerCase() === "filler" ||
      tower.partType?.toLowerCase() === "panel" ||
      tower.partType?.toLowerCase() === "l shape vertical";
    const startMargin = 0;
    const endMargin = 0;
    const usableLeft = startMargin;
    const usableRight = Math.max(startMargin, wall.length - endMargin);

    const halfW = tower.width / 2;
    const minCenterIn = usableLeft + halfW;
    const maxCenterIn = Math.max(minCenterIn, usableRight - halfW);

    const currentCenterIn = (tower.positionAlongWall ?? 0.5) * wall.length;
    const clampedCenterIn = Math.max(
      minCenterIn,
      Math.min(maxCenterIn, currentCenterIn),
    );

    if (Math.abs(clampedCenterIn - currentCenterIn) > 0.001) {
      closet.updateTower(tower.id, {
        positionAlongWall: clampedCenterIn / wall.length,
      });
    }
  }
}

function resolveTargetWallId(): string | null {
  if (showElevation.value) {
    return currentElevationWallId.value ?? room.walls[0]?.id ?? null;
  }
  if (
    selection.selectedWallId &&
    room.walls.some((w) => w.id === selection.selectedWallId)
  ) {
    return selection.selectedWallId;
  }
  if (
    selectedTower.value?.wallId &&
    room.walls.some((w) => w.id === selectedTower.value.wallId)
  ) {
    return selectedTower.value.wallId;
  }
  return null;
}

function getWallAdjacentBlockedDepths(wall: (typeof room.walls)[number]) {
  const CONN_TOL = 1;
  const wallStartPt: [number, number] = [wall.position[0], wall.position[1]];
  const wallEndPt: [number, number] = [
    wall.position[0] + Math.cos(wall.angle) * wall.length,
    wall.position[1] + Math.sin(wall.angle) * wall.length,
  ];

  const startConnectedWalls: typeof room.walls = [];
  const endConnectedWalls: typeof room.walls = [];

  for (const other of room.walls) {
    if (other.id === wall.id) continue;
    const oStart: [number, number] = [other.position[0], other.position[1]];
    const oEnd: [number, number] = [
      other.position[0] + Math.cos(other.angle) * other.length,
      other.position[1] + Math.sin(other.angle) * other.length,
    ];
    const hit = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

    if (hit(wallStartPt, oStart) || hit(wallStartPt, oEnd)) {
      startConnectedWalls.push(other);
    }
    if (hit(wallEndPt, oStart) || hit(wallEndPt, oEnd)) {
      endConnectedWalls.push(other);
    }
  }

  let startAdjacentDepth = 0;
  let endAdjacentDepth = 0;
  const epsilon = 0.0001;

  for (const otherTower of closet.towers) {
    const isAtStart = startConnectedWalls.some((w) => w.id === otherTower.wallId);
    const isAtEnd = endConnectedWalls.some((w) => w.id === otherTower.wallId);
    if (!isAtStart && !isAtEnd) continue;

    const otherWall = room.walls.find((w) => w.id === otherTower.wallId);
    if (!otherWall) continue;

    const otherPos = otherTower.positionAlongWall ?? 0.5;
    const otherCenterIn = otherPos * otherWall.length;
    const otherHalfW = (otherTower.width || 0) / 2;
    const otherLeft = otherCenterIn - otherHalfW;
    const otherRight = otherCenterIn + otherHalfW;

    const oStart: [number, number] = [otherWall.position[0], otherWall.position[1]];
    const oEnd: [number, number] = [
      otherWall.position[0] + Math.cos(otherWall.angle) * otherWall.length,
      otherWall.position[1] + Math.sin(otherWall.angle) * otherWall.length,
    ];
    const hit = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

    const towerReach = 24;

    if (isAtStart) {
      let distFromCorner = Infinity;
      if (hit(wallStartPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallStartPt, oEnd)) {
        distFromCorner = Math.max(0, otherWall.length - otherRight);
      }

      if (distFromCorner < towerReach - epsilon) {
        const isOtherLShapeV = otherTower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = otherTower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof otherTower.outset === "number" && !isNaN(otherTower.outset)
            ? otherTower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const otherBridge =
          otherTower.isCorner &&
          typeof otherTower.cornerBridgeWidth === "number" &&
          otherTower.cornerBridgeWidth > 0
            ? otherTower.cornerBridgeWidth
            : 0;
        const newEffLeft =
          (typeof otherTower.depth === "number" && !isNaN(otherTower.depth)
            ? otherTower.depth
            : 0) +
          otherBridge +
          otherOutset;
        startAdjacentDepth = Math.max(startAdjacentDepth, newEffLeft);
      }
    }

    if (isAtEnd) {
      let distFromCorner = Infinity;
      if (hit(wallEndPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallEndPt, oEnd)) {
        distFromCorner = Math.max(0, otherWall.length - otherRight);
      }

      if (distFromCorner < towerReach - epsilon) {
        const isOtherLShapeV = otherTower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = otherTower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof otherTower.outset === "number" && !isNaN(otherTower.outset)
            ? otherTower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const otherBridge =
          otherTower.isCorner &&
          typeof otherTower.cornerBridgeWidth === "number" &&
          otherTower.cornerBridgeWidth > 0
            ? otherTower.cornerBridgeWidth
            : 0;
        const otherDepth =
          (typeof otherTower.depth === "number" && !isNaN(otherTower.depth)
            ? otherTower.depth
            : 0) +
          otherBridge +
          otherOutset;
        endAdjacentDepth = Math.max(endAdjacentDepth, otherDepth);
      }
    }
  }

  return { startAdjacentDepth, endAdjacentDepth };
}

function findFreeIntervalsOnWall(wallId: string) {
  const wall = room.walls.find((w) => w.id === wallId);
  if (!wall) return [];

  const { startAdjacentDepth, endAdjacentDepth } = getWallAdjacentBlockedDepths(wall);
  const usableStart = Math.max(0, startAdjacentDepth);
  const usableEnd = Math.max(usableStart, wall.length - endAdjacentDepth);

  const occupied: { start: number; end: number }[] = [];

  for (const t of closet.towers) {
    if (t.wallId !== wall.id) continue;
    const center = (t.positionAlongWall ?? 0.5) * wall.length;
    const halfW = (t.width || 0) / 2;
    occupied.push({ start: center - halfW, end: center + halfW });
  }

  for (const item of room.items) {
    if (item.wallId !== wall.id) continue;
    if (item.category !== "door" && item.type !== "window") continue;
    occupied.push({ start: item.leftPosition, end: item.leftPosition + item.width });
  }

  const clamped = occupied
    .map((seg) => ({
      start: Math.max(usableStart, Math.min(usableEnd, seg.start)),
      end: Math.max(usableStart, Math.min(usableEnd, seg.end)),
    }))
    .filter((seg) => seg.end - seg.start > 0.001);

  clamped.sort((a, b) => a.start - b.start);

  const merged: { start: number; end: number }[] = [];
  for (const seg of clamped) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end + 0.001) {
      last.end = Math.max(last.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }

  const freeIntervals: { start: number; end: number; width: number }[] = [];
  let cursor = usableStart;

  for (const seg of merged) {
    if (seg.start > cursor + 0.001) {
      const width = seg.start - cursor;
      freeIntervals.push({ start: cursor, end: seg.start, width });
    }
    cursor = Math.max(cursor, seg.end);
  }

  if (usableEnd > cursor + 0.001) {
    const width = usableEnd - cursor;
    freeIntervals.push({ start: cursor, end: usableEnd, width });
  }

  return freeIntervals;
}

function addCategoryTower(category: ClosetCatalogCategory) {
  if (visibleCategories.value && visibleCategories.value.length > 0) {
    setActiveCategories(visibleCategories.value);
  }
  const targetWallId = resolveTargetWallId();
  if (!targetWallId) {
    showSelectionWarning.value = true;
    return;
  }

  const wall = room.walls.find((w) => w.id === targetWallId);
  if (!wall) return;

  const limits = getCategoryLimits(category.doorMode, category.categoryCode);
  const isCorner =
    category.categoryCode === "CCS" ||
    category.categoryCode === "CCH" ||
    category.categoryCode === "CCL";
  const minW = isCorner ? Math.max(30, limits.minW) : limits.minW;
  const defaultW = isCorner ? Math.max(40, limits.minW) : Math.max(12, limits.minW);

  const freeIntervals = findFreeIntervalsOnWall(targetWallId);
  const viableIntervals = freeIntervals.filter((int) => int.width >= minW - 0.001);

  if (viableIntervals.length === 0) {
    showNoSpaceWarning.value = true;
    return;
  }

  let targetInterval: { start: number; end: number; width: number } = viableIntervals[0]!;
  let placeAtEnd = false;
  let adjacentFound = false;

  const currentSelectedTower = selectedTower.value;
  if (currentSelectedTower && currentSelectedTower.wallId === wall.id) {
    const stCenter = (currentSelectedTower.positionAlongWall ?? 0.5) * wall.length;
    const stRight = stCenter + currentSelectedTower.width / 2;
    const stLeft = stCenter - currentSelectedTower.width / 2;

    const rightInterval = viableIntervals.find(
      (int) => Math.abs(int.start - stRight) < 0.2,
    );
    if (rightInterval) {
      targetInterval = rightInterval;
      adjacentFound = true;
    } else {
      const leftInterval = viableIntervals.find(
        (int) => Math.abs(int.end - stLeft) < 0.2,
      );
      if (leftInterval) {
        targetInterval = leftInterval;
        placeAtEnd = true;
        adjacentFound = true;
      }
    }
  }

  if (!adjacentFound) {
    const fullFitInterval = viableIntervals.find(
      (int) => int.width >= defaultW - 0.001,
    );
    if (fullFitInterval) {
      targetInterval = fullFitInterval;
    } else {
      targetInterval =
        viableIntervals
          .slice()
          .sort((a, b) => b.width - a.width)[0] ?? viableIntervals[0]!;
    }
  }

  const availableSpace = targetInterval.width;
  let targetWidth = defaultW;
  if (availableSpace < defaultW - 0.001) {
    let snappedSpace = snapTo16th(availableSpace);
    if (snappedSpace > availableSpace + 0.0001) {
      snappedSpace = snapTo16th(snappedSpace - 1 / 16);
    }
    targetWidth = Math.max(minW, snappedSpace);
  }

  let centerIn: number;
  if (placeAtEnd) {
    centerIn = targetInterval.end - targetWidth / 2;
  } else {
    centerIn = targetInterval.start + targetWidth / 2;
  }

  const posAlongWall = centerIn / wall.length;

  closet.addTowerFromCatalog(category.doorMode, category.categoryCode);
  const added = closet.towers[closet.towers.length - 1];
  if (!added) return;

  closet.setTowerWall(added.id, targetWallId, posAlongWall);
  if (Math.abs(targetWidth - added.width) > 0.001) {
    closet.setTowerWidth(added.id, targetWidth, wall.length);
    closet.updateTower(added.id, { positionAlongWall: posAlongWall });
  }

  selection.clearAll();
}

function nudgeTowerLeft() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  if (!tower || !wall) return;
  closet.moveTowerAlongWall(tower.id, -0.05, wall.length);
  clampSelectedTowerToUsableBounds();
}

function nudgeTowerRight() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  if (!tower || !wall) return;
  closet.moveTowerAlongWall(tower.id, 0.05, wall.length);
  clampSelectedTowerToUsableBounds();
}

/**
 * After any positional change, ensure the selected tower's centre stays within
 * the usable wall bounds [effectiveLeft + halfW, effectiveRight - halfW].
 * This mirrors the clamping in the elevation-view's clampTowerCenter() so that
 * the ← → buttons can never push a tower into a connected wall's thickness zone.
 */
function clampSelectedTowerToUsableBounds() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  const c = clearances.value;
  if (!tower || !wall || !c) return;

  const halfW = tower.width / 2;
  const minCenterIn = c.minAllowedLeft + halfW;
  const maxCenterIn = Math.max(minCenterIn, c.maxAllowedRight - halfW);

  const currentCenterIn = (tower.positionAlongWall ?? 0.5) * wall.length;
  const clampedCenterIn = Math.max(
    minCenterIn,
    Math.min(maxCenterIn, currentCenterIn),
  );

  if (Math.abs(clampedCenterIn - currentCenterIn) > 0.001) {
    closet.updateTower(tower.id, {
      positionAlongWall: clampedCenterIn / wall.length,
    });
  }
}

function setDoorMode(mode: ClosetDoorMode) {
  selectedDoorMode.value = mode;
}

/** Whether the selected tower can use 1-box configuration at current W/D. */
const oneBoxAvailable = computed(() => {
  const tower = selectedTower.value;
  if (!tower?.doorMode || !tower.categoryCode) return false;
  if (tower.doorMode !== "without_doors") return false;
  return isOneBoxAvailable(
    tower.doorMode,
    tower.categoryCode,
    tower.width,
    tower.depth,
  );
});

/** Whether the box-count toggle should be shown (only for without-doors catalog towers). */
const showBoxToggle = computed(() => {
  const tower = selectedTower.value;
  if (!tower?.doorMode || !tower.categoryCode) return false;
  if (tower.partType && tower.partType !== "cabinet") return false;
  return tower.doorMode === "without_doors";
});

function toggleBoxCount(boxCount: 1 | 2) {
  const tower = selectedTower.value;
  if (!tower) return;
  closet.setTowerBoxCount(tower.id, boxCount);
}

/** Whether the corner cabinet section should be shown (for standard cabinet towers). */
const showCornerSection = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return false;
  if (tower.partType && tower.partType !== "cabinet") return false;
  const code = tower.categoryCode?.toUpperCase();
  if (code === "CRD" || code === "CSS") return false;
  return tower.doorMode === "without_doors";
});

function setCornerPosition(pos: CornerPosition) {
  const tower = selectedTower.value;
  if (!tower) return;
  closet.setTowerCornerPosition(tower.id, pos);
}

const showOrientationSection = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return false;
  return tower.partType?.toLowerCase() === "l shape vertical";
});

function setTowerOrientation(orientation: "left" | "right") {
  const tower = selectedTower.value;
  if (!tower) return;
  closet.setTowerOrientation(tower.id, orientation);
}

const showBridgeSection = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return false;
  const code = tower.categoryCode;
  if (code === "CCS" || code === "CCH" || code === "CCL") {
    return false;
  }
  return (
    tower.isCorner ||
    tower.cornerPosition === "left" ||
    tower.cornerPosition === "right"
  );
});

const cornerTotalDepth = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return undefined;
  if (tower.cornerBridgeWidth !== undefined) {
    return (tower.depth || 0) + tower.cornerBridgeWidth;
  }
  return undefined;
});

function onNumberInputKeyDown(event: KeyboardEvent) {
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    const target = event.target as HTMLInputElement;
    const current = parseFractionInput(target.value);
    const step = event.shiftKey ? 1 : 0.0625;
    const delta = event.key === "ArrowUp" ? step : -step;
    const newVal = Math.max(0, snapTo16th(current + delta));
    target.value = truncTo4(newVal);
    target.dispatchEvent(new Event("change"));
  }
}

function onTotalDepthInput(event: Event) {
  const tower = selectedTower.value;
  if (!tower) return;
  const target = event.target as HTMLInputElement;
  const value = parseFractionInput(target.value);
  if (!Number.isFinite(value) || value <= 0) {
    target.value = truncTo4(cornerTotalDepth.value ?? 23);
    return;
  }

  closet.setTowerBridgeDimensions(tower.id, {
    bridgeWidth: Math.max(0, value - (tower.depth || 0)),
  });

  target.value = truncTo4(cornerTotalDepth.value ?? 23);
}

function onBridgeDimensionInput(
  dimension: "bridgeWidth" | "bridgeDepth",
  event: Event,
) {
  const tower = selectedTower.value;
  if (!tower) return;
  const target = event.target as HTMLInputElement;
  const value = parseFractionInput(target.value);
  if (!Number.isFinite(value) || value <= 0) {
    const currentTower = selectedTower.value;
    const updatedValue = currentTower
      ? dimension === "bridgeDepth"
        ? (currentTower.cornerBridgeDepth ?? currentTower.depth)
        : currentTower.cornerBridgeWidth
      : 0;
    target.value = truncTo4(updatedValue ?? 0);
    return;
  }

  closet.setTowerBridgeDimensions(tower.id, {
    [dimension]: value,
  });

  const currentTower = selectedTower.value;
  const updatedValue = currentTower
    ? dimension === "bridgeDepth"
      ? (currentTower.cornerBridgeDepth ?? currentTower.depth)
      : currentTower.cornerBridgeWidth
    : value;
  target.value = truncTo4(updatedValue ?? 0);
}

function onDimensionInput(
  dimension:
    | "width"
    | "depth"
    | "height"
    | "outset"
    | "elevation"
    | "doorWidth"
    | "doorHeight",
  event: Event,
) {
  const tower = selectedTower.value;
  if (!tower) return;
  const target = event.target as HTMLInputElement;
  const rawValue = parseFractionInput(target.value);
  if (!Number.isFinite(rawValue) || rawValue < 0) {
    const currentTower = selectedTower.value;
    const updatedValue = currentTower
      ? (currentTower[dimension] ?? 0)
      : 0;
    target.value = truncTo4(updatedValue);
    return;
  }
  const value = snapTo16th(rawValue);

  const customPartLimits = !isCabinetTower(tower)
    ? selectedTowerCustomPartLimits.value
    : null;

  if (dimension === "width") {
    const wall = selectedTowerWall.value;
    let finalValue = value;
    let nextRequestedWidth = tower.requestedWidth;
    if (customPartLimits?.maxWidth !== null && customPartLimits?.maxWidth !== undefined) {
      if (finalValue > customPartLimits.maxWidth) {
        nextRequestedWidth = finalValue;
        finalValue = customPartLimits.maxWidth;
      } else if (finalValue < customPartLimits.maxWidth || Number(tower.width) !== customPartLimits.maxWidth) {
        nextRequestedWidth = undefined;
      }
    } else {
      nextRequestedWidth = undefined;
    }
    const c = clearances.value;
    if (c && wall) {
      const maxAvailableWidthIn = c.maxAllowedRight - c.minAllowedLeft;
      finalValue = Math.min(finalValue, snapTo16th(maxAvailableWidthIn));

      const limits = selectedTowerLimits.value;
      if (limits && maxAvailableWidthIn >= limits.minW) {
        finalValue = Math.max(limits.minW, finalValue);
      }

      closet.setTowerWidth(tower.id, finalValue, wall.length);

      const halfW = finalValue / 2;
      const minCenterIn = c.minAllowedLeft + halfW;
      const maxCenterIn = Math.max(minCenterIn, c.maxAllowedRight - halfW);
      const currentCenterIn = (tower.positionAlongWall ?? 0.5) * wall.length;
      const clampedCenterIn = Math.max(
        minCenterIn,
        Math.min(maxCenterIn, currentCenterIn),
      );

      closet.updateTower(tower.id, {
        positionAlongWall: clampedCenterIn / wall.length,
        requestedWidth: nextRequestedWidth,
      });

      if (tower.blindWidth && tower.blindWidth >= finalValue) {
        closet.updateTower(tower.id, {
          blindWidth: Math.max(1, snapTo16th(finalValue - 1)),
        });
      }
    } else {
      closet.setTowerWidth(tower.id, finalValue, wall?.length);
      if (!isCabinetTower(tower)) {
        closet.updateTower(tower.id, { requestedWidth: nextRequestedWidth });
      }
    }
  } else if (dimension === "depth") {
    let finalDepth = value;
    let nextRequestedDepth = tower.requestedDepth;
    if (customPartLimits?.maxDepth !== null && customPartLimits?.maxDepth !== undefined) {
      if (finalDepth > customPartLimits.maxDepth) {
        nextRequestedDepth = finalDepth;
        finalDepth = customPartLimits.maxDepth;
      } else if (finalDepth < customPartLimits.maxDepth || Number(tower.depth) !== customPartLimits.maxDepth) {
        nextRequestedDepth = undefined;
      }
    } else {
      nextRequestedDepth = undefined;
    }
    closet.setTowerDepth(tower.id, finalDepth);
    if (!isCabinetTower(tower)) {
      closet.updateTower(tower.id, { requestedDepth: nextRequestedDepth });
    }
  } else if (dimension === "outset") {
    closet.setTowerOutset(tower.id, value);
  } else if (dimension === "elevation") {
    const maxIn = maxElevationIn.value;
    closet.setTowerElevation(tower.id, Math.min(value, maxIn));
  } else if (dimension === "doorWidth") {
    closet.setTowerDoorWidth(tower.id, value);
  } else if (dimension === "doorHeight") {
    closet.setTowerDoorHeight(tower.id, value);
  } else {
    let finalHeight = Math.min(value, maxHeightIn.value);
    let nextRequestedHeight = tower.requestedHeight;
    if (customPartLimits?.maxHeight !== null && customPartLimits?.maxHeight !== undefined) {
      if (finalHeight > customPartLimits.maxHeight) {
        nextRequestedHeight = finalHeight;
        finalHeight = customPartLimits.maxHeight;
      } else if (finalHeight < customPartLimits.maxHeight || Number(tower.height) !== customPartLimits.maxHeight) {
        nextRequestedHeight = undefined;
      }
    } else {
      nextRequestedHeight = undefined;
    }
    closet.setTowerHeight(tower.id, finalHeight);
    if (!isCabinetTower(tower)) {
      closet.updateTower(tower.id, { requestedHeight: nextRequestedHeight });
    }
  }

  const currentTower = selectedTower.value;
  const updatedValue = currentTower
    ? (currentTower[dimension] ?? value)
    : value;
  target.value = truncTo4(updatedValue);
}

function setBlindOrientation(orientation: "left" | "right") {
  const tower = selectedTower.value;
  if (!tower) return;
  closet.updateTower(tower.id, {
    blindOrientation: orientation,
    blindWidth: tower.blindWidth ?? 24,
    doorCount: 1,
    doorHinge: orientation === "left" ? "left" : "right",
  });
}

function onBlindWidthInput(event: Event) {
  const tower = selectedTower.value;
  if (!tower) return;
  const target = event.target as HTMLInputElement;
  const rawValue = parseFractionInput(target.value);
  if (!Number.isFinite(rawValue) || rawValue <= 0) {
    target.value = truncTo4(tower.blindWidth ?? 24);
    return;
  }
  const maxW = Math.max(1, tower.width - 1);
  const clamped = Math.max(1, Math.min(maxW, rawValue));
  const value = snapTo16th(clamped);

  closet.updateTower(tower.id, {
    blindWidth: value,
    blindOrientation: tower.blindOrientation ?? "left",
    doorCount: 1,
  });
  target.value = truncTo4(value);
}

function onGlassDoorToggle(event: Event) {
  const tower = selectedTower.value;
  if (!tower) return;
  const target = event.target as HTMLInputElement;
  closet.setTowerGlassDoor(tower.id, target.checked);
}

function onClearanceInput(side: "left" | "right", event: Event) {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  const c = clearances.value;
  const target = event.target as HTMLInputElement;
  if (!tower || !wall || !c) return;

  const rawValueIn = parseFractionInput(target.value);
  if (!Number.isFinite(rawValueIn) || rawValueIn < 0) {
    const currentClearance = clearances.value;
    const currentVal = currentClearance
      ? fromCm(side === "left" ? currentClearance.left : currentClearance.right)
      : 0;
    target.value = truncTo4(currentVal);
    return;
  }
  const valueIn = snapTo16th(rawValueIn);

  const halfW = tower.width / 2;

  let newCenterIn = 0;

  // Reverse the same global gap scale used for display.
  const gapScale = c.gapScale;
  const scaledValueIn = gapScale > 0.01 ? valueIn / gapScale : valueIn;

  if (side === "left") {
    newCenterIn = c.effectiveLeft + scaledValueIn + halfW;
  } else {
    newCenterIn = c.effectiveRight - scaledValueIn - halfW;
  }

  // Ensure center stays within raw wall bounds
  const minAllowedCenter = c.minAllowedLeft + halfW;
  const maxAllowedCenter = Math.max(
    minAllowedCenter,
    c.maxAllowedRight - halfW,
  );
  newCenterIn = Math.max(
    minAllowedCenter,
    Math.min(maxAllowedCenter, newCenterIn),
  );

  const positionAlongWall = newCenterIn / wall.length;
  closet.updateTower(tower.id, { positionAlongWall });

  const nextClearances = clearances.value;
  if (nextClearances) {
    target.value = truncTo4(fromCm(nextClearances[side]));
  }
}

function removeTower(towerId: string) {
  closet.removeTower(towerId);
  if (selection.selectedTowerId === towerId) {
    selection.selectTower(closet.towers[0]?.id ?? null);
  }
}

function distributeTowers() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  const c = clearances.value;
  if (!tower || !wall || !c) return;

  // Center the selected tower within its available gap [minAllowedLeft, maxAllowedRight].
  // minAllowedLeft and maxAllowedRight already account for neighboring towers,
  // doors, windows, adjacent walls, and wall boundaries — so other towers stay untouched.
  const availableSpace = c.maxAllowedRight - c.minAllowedLeft;
  const newCenter = c.minAllowedLeft + availableSpace / 2;
  const minAllowedCenter = c.minAllowedLeft + tower.width / 2;
  const maxAllowedCenter = Math.max(
    minAllowedCenter,
    c.maxAllowedRight - tower.width / 2,
  );
  const positionAlongWall = Math.max(
    minAllowedCenter / wall.length,
    Math.min(maxAllowedCenter / wall.length, newCenter / wall.length),
  );
  closet.updateTower(tower.id, { positionAlongWall });
}

/**
 * Move the selected tower all the way to the left boundary.
 * The left edge of the tower will be flush against the nearest obstacle on the
 * left: a wall corner margin, a door/window, adjacent blocked area, or another tower.
 */
function moveTowerLeft() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  const c = clearances.value;
  if (!tower || !wall || !c) return;

  // Place the tower's left edge at minAllowedLeft.
  const newCenter = c.minAllowedLeft + tower.width / 2;
  const positionAlongWall = newCenter / wall.length;
  closet.updateTower(tower.id, { positionAlongWall });
}

/**
 * Move the selected tower all the way to the right boundary.
 * The right edge of the tower will be flush against the nearest obstacle on the
 * right: a wall corner margin, a door/window, adjacent blocked area, or another tower.
 */
function moveTowerRight() {
  const tower = selectedTower.value;
  const wall = selectedTowerWall.value;
  const c = clearances.value;
  if (!tower || !wall || !c) return;

  // Place the tower's right edge at maxAllowedRight.
  const newCenter = c.maxAllowedRight - tower.width / 2;
  const positionAlongWall = newCenter / wall.length;
  closet.updateTower(tower.id, { positionAlongWall });
}

function categoryTitle(category: ClosetCatalogCategory): string {
  return `${category.categoryName} (${category.categoryCode})`;
}

function categoryDepthRange(category: ClosetCatalogCategory): string {
  if (category.catalogs && category.catalogs.length > 0) {
    const validCatalogs = category.catalogs.filter((c) => c.code !== "LOADING");
    if (validCatalogs.length > 0) {
      const minD = Math.min(...validCatalogs.map((c) => c.minD));
      const maxD = Math.max(...validCatalogs.map((c) => c.maxD));
      if (minD !== Infinity && maxD !== -Infinity && (minD > 0 || maxD > 0)) {
        return `${fmt(minD)} - ${fmt(maxD)}`;
      }
    }
  }
  const limits = getCategoryLimits(category.doorMode, category.categoryCode);
  return `${fmt(limits.minD)} - ${fmt(limits.maxD)}`;
}

function towerSubtitle(tower: {
  categoryName?: string;
  categoryCode?: ClosetCatalogCategoryCode;
  catalogId?: number;
  partType?: "cabinet" | "panel" | "filler" | string;
  cabinetCode?: string;
  bridgeCabinetCode?: string;
}): string {
  if (tower.partType === "panel") return "Panel";
  if (tower.partType === "filler") return "Filler";
  if (tower.partType?.toLowerCase() === "toe kick") return "Toe Kick";
  if (tower.partType?.toLowerCase() === "l shape vertical")
    return "L Shape Vertical";
  if (tower.partType?.toLowerCase() === "l shape horizontal")
    return "L Shape Horizontal";
  if (tower.partType) return tower.partType;
  if (!tower.categoryName || !tower.categoryCode) return "Legacy tower";
  const base = `${tower.categoryName} (${tower.categoryCode})`;

  // @ts-ignore
  const debugInfo = tower.__debugInfo || "None";

  if (tower.cabinetCode) {
    if (tower.bridgeCabinetCode) {
      return `${base} - ${tower.cabinetCode} - ${tower.bridgeCabinetCode}`;
    }
    return `${base} - ${tower.cabinetCode}`;
  }

  return `${base} - NULL_CAB [W:${(tower as any).width}, D:${(tower as any).depth}, CW:${(tower as any).cornerBridgeWidth}, Cat:${tower.catalogId}, CabId:${(tower as any).cabinetId}, Dbg:${debugInfo}]`;
}

const isPendingLShape = computed(() => {
  return pendingCustomPart.value?.toLowerCase() === "l shape vertical";
});

function addCustomPartHandler(type: string) {
  const targetWallId = resolveTargetWallId();
  if (!targetWallId) {
    showSelectionWarning.value = true;
    return;
  }

  const isLShapeVertical = type.toLowerCase() === "l shape vertical";
  if (isLShapeVertical) {
    pendingCustomPart.value = type;
    return;
  }

  const isLShapeHorizontal = type.toLowerCase() === "l shape horizontal";
  if (isLShapeHorizontal) {
    const tower = selectedTower.value;
    const attachedId =
      tower && (!tower.partType || tower.partType === "cabinet")
        ? tower.id
        : undefined;
    const wallId = targetWallId;
    const newPart = closet.addCustomPart(
      type,
      attachedId,
      selectedTowerWall.value?.length,
    );
    selection.selectTower(newPart.id);
    if (!attachedId && wallId) {
      closet.setTowerWall(newPart.id, wallId, 0.5);
    }
    return;
  }

  const isToeKick = type.toLowerCase() === "toe kick";
  if (isToeKick) {
    const tower = selectedTower.value;
    const attachedId =
      tower && (!tower.partType || tower.partType === "cabinet")
        ? tower.id
        : undefined;
    const wallId = targetWallId;
    const newPart = closet.addCustomPart(
      type,
      attachedId,
      selectedTowerWall.value?.length,
    );
    selection.selectTower(newPart.id);
    if (!attachedId && wallId) {
      closet.setTowerWall(newPart.id, wallId, 0.5);
    }
    return;
  }

  const tower = selectedTower.value;
  if (tower && (!tower.partType || tower.partType === "cabinet")) {
    pendingCustomPart.value = type;
  } else {
    const wallId = targetWallId;
    const newPart = closet.addCustomPart(type);
    selection.selectTower(newPart.id);
    if (wallId) {
      closet.setTowerWall(newPart.id, wallId, 0.5);
    }
  }
}

function confirmCustomPartSide(side: "left" | "right") {
  if (!pendingCustomPart.value) return;
  const isLShapeVertical =
    pendingCustomPart.value.toLowerCase() === "l shape vertical";
  const tower = selectedTower.value;
  const attachedId =
    tower && (!tower.partType || tower.partType === "cabinet")
      ? tower.id
      : undefined;
  const wallId = resolveTargetWallId();

  const newPart = closet.addCustomPart(
    pendingCustomPart.value,
    attachedId,
    selectedTowerWall.value?.length,
    side,
    isLShapeVertical ? side : undefined,
  );
  selection.selectTower(newPart.id);
  if (!attachedId && wallId) {
    closet.setTowerWall(newPart.id, wallId, 0.5);
  }
  pendingCustomPart.value = null;
}

function cancelCustomPartSide() {
  pendingCustomPart.value = null;
}

const towerOneDoor = computed(() => {
  const tower = selectedTower.value;
  if (!tower?.catalogId || !tower.cabinetId) return 0;

  // Always query the live catalog first to prevent stale '0' values stored on the tower
  for (const cat of closet.catalogCategories) {
    for (const catalog of cat.catalogs) {
      if (catalog.catalogId === tower.catalogId) {
        const cab = catalog.cabinets.find((c) => c.id === tower.cabinetId);
        if (cab && cab.oneDoor !== undefined) return cab.oneDoor;
      }
    }
  }
  return tower.oneDoor ?? 0;
});

const towerTwoDoors = computed(() => {
  const tower = selectedTower.value;
  if (!tower?.catalogId || !tower.cabinetId) return 0;

  // Always query the live catalog first to prevent stale '0' values stored on the tower
  for (const cat of closet.catalogCategories) {
    for (const catalog of cat.catalogs) {
      if (catalog.catalogId === tower.catalogId) {
        const cab = catalog.cabinets.find((c) => c.id === tower.cabinetId);
        if (cab && cab.twoDoors !== undefined) return cab.twoDoors;
      }
    }
  }
  return tower.twoDoors ?? 0;
});

const effectiveTowerHinge = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return "left";
  if (isBlindCornerCabinet(tower)) {
    if (tower.doorHinge) return tower.doorHinge;
    return (tower.blindOrientation ?? "left") === "left" ? "left" : "right";
  }
  return tower.doorHinge ?? "left";
});

onMounted(() => {
  closet.towers.forEach((t) => {
    if (isBlindCornerCabinet(t)) {
      if (t.blindOrientation === "left" && t.doorHinge === "right") {
        closet.updateTower(t.id, { doorHinge: "left" });
      } else if (t.blindOrientation === "right" && t.doorHinge === "left") {
        closet.updateTower(t.id, { doorHinge: "right" });
      }
    }
  });
});

function openElevationView() {
  currentElevationWallId.value =
    selectedTower.value?.wallId ??
    selection.selectedWallId ??
    room.walls[0]?.id ??
    null;
  showElevation.value = true;
}

function onElevationWallChange(wallId: string | null) {
  if (wallId) {
    currentElevationWallId.value = wallId;
  }
}

function closeElevationView() {
  showElevation.value = false;
  currentElevationWallId.value = null;
}
</script>

<template>
  <div class="build-page">
    <TopToolbar
      :save-status="saveStatus"
      @undo="historyStore.undo()"
      @redo="historyStore.redo()"
      @save="handleSaveDesign"
      @open="openDesignModal"
      @new="closeElevationView"
    >
      <template #title>
        <div class="toolbar-title-wrap">
          <span v-if="closetTitle" class="toolbar-title-badge">
            {{ closetTitle }}
          </span>
          <span class="toolbar-title-text">Build Closet</span>
        </div>
      </template>
    </TopToolbar>
    <OpenDesignModal :open="isOpenModalOpen" @close="closeDesignModal" />

    <div class="build-body">
      <aside class="builder-panel catalog-panel">
        <section class="panel-section">
          <h2 class="section-title">Door Mode</h2>
          <div class="segmented-control">
            <button
              class="segment-btn"
              :class="{ active: selectedDoorMode === 'without_doors' }"
              @click="setDoorMode('without_doors')"
            >
              Without Doors
            </button>
            <button
              class="segment-btn"
              :class="{ active: selectedDoorMode === 'with_doors' }"
              @click="setDoorMode('with_doors')"
            >
              With Doors
            </button>
          </div>
        </section>

        <section class="panel-section">
          <h2 class="section-title">Categories</h2>
          <div class="category-list">
            <button
              v-for="category in visibleCategories"
              :key="`${category.doorMode}-${category.categoryCode}`"
              class="category-card"
              @click="addCategoryTower(category)"
            >
              <div>
                <strong>{{ categoryTitle(category) }}</strong>
                <span>{{ categoryDepthRange(category) }} depth</span>
              </div>
              <Plus :size="16" />
            </button>
          </div>
        </section>

        <section class="panel-section">
          <h2 class="section-title">Custom Parts</h2>
          <div class="category-list">
            <template v-if="filteredCustomParts.length > 0">
              <button
                v-for="part in filteredCustomParts"
                :key="part.id"
                class="category-card"
                @click="addCustomPartHandler(part.title)"
              >
                <div>
                  <strong>{{ part.title }}</strong>
                  <span v-if="part.title.toLowerCase() === 'panel'"
                    >W: 0.7500"</span
                  >
                  <span v-else-if="part.title.toLowerCase() === 'filler'"
                    >W: 3" D: 0.7500"</span
                  >
                  <span v-else-if="part.title.toLowerCase() === 'toe kick'"
                    >D: 0.7500"</span
                  >
                  <span
                    v-else-if="
                      part.title.toLowerCase() === 'l shape vertical' ||
                      part.title.toLowerCase() === 'l shape horizontal'
                    "
                    >3" x 3"</span
                  >
                  <span v-else-if="part.has_width">W: 0.7500"</span>
                  <span v-else-if="part.has_depth">D: 0.7500"</span>
                </div>
                <Plus :size="16" />
              </button>
            </template>
            <template v-else>
              <button
                class="category-card"
                @click="addCustomPartHandler('panel')"
              >
                <div>
                  <strong>Panel</strong>
                  <span>W: 0.7500"</span>
                </div>
                <Plus :size="16" />
              </button>
              <button
                class="category-card"
                @click="addCustomPartHandler('filler')"
              >
                <div>
                  <strong>Filler</strong>
                  <span>W: 3" D: 0.7500"</span>
                </div>
                <Plus :size="16" />
              </button>
              <button
                class="category-card"
                @click="addCustomPartHandler('toe kick')"
              >
                <div>
                  <strong>Toe Kick</strong>
                  <span>D: 0.7500"</span>
                </div>
                <Plus :size="16" />
              </button>
              <button
                class="category-card"
                @click="addCustomPartHandler('l shape vertical')"
              >
                <div>
                  <strong>L Shape Vertical</strong>
                  <span>3" x 3"</span>
                </div>
                <Plus :size="16" />
              </button>
              <button
                class="category-card"
                @click="addCustomPartHandler('l shape horizontal')"
              >
                <div>
                  <strong>L Shape Horizontal</strong>
                  <span>3" x 3"</span>
                </div>
                <Plus :size="16" />
              </button>
            </template>
          </div>
        </section>
      </aside>

      <main class="builder-workspace">
        <div class="workspace-header">
          <div>
            <h1>Closet Towers</h1>
            <p>
              {{ closet.towers.length }} tower{{
                closet.towers.length === 1 ? "" : "s"
              }}
              configured
            </p>
          </div>
          <button
            v-if="!showElevation"
            class="elevation-open-btn"
            @click="openElevationView"
          >
            Elevation
          </button>
        </div>

        <div
          v-if="showElevation"
          class="elevation-inline-container"
          style="
            flex: 1;
            display: flex;
            flex-direction: column;
            position: relative;
          "
        >
          <FloorPlan
            :elevation-only="true"
            :initial-wall-id="
              currentElevationWallId ??
              selectedTower?.wallId ??
              selection.selectedWallId ??
              undefined
            "
            @wall-change="onElevationWallChange"
            @close="closeElevationView"
          />
        </div>
        <div
          v-show="!showElevation"
          class="preview-section"
          style="
            flex: 1;
            min-height: 200px;
            display: flex;
            flex-direction: column;
            margin-bottom: 24px;
          "
          @click="selection.clearAll()"
        >
          <RoomPlanPreview />
        </div>
      </main>

      <aside class="builder-panel edit-panel">
        <section
          v-if="
            selectedTower && (selectedTowerLimits || selectedTower.partType)
          "
          class="panel-section"
        >
          <h2 class="section-title">Selected Tower</h2>
          <div class="selected-summary">
            <div class="selected-summary-header">
              <strong>{{ selectedTower.label }}</strong>
              <button
                class="icon-btn delete-btn-large"
                title="Remove tower"
                @click="removeTower(selectedTower.id)"
              >
                <Trash2 :size="20" />
              </button>
            </div>
            <span>{{ towerSubtitle(selectedTower) }}</span>
            <div
              v-if="
                selectedTower.isCorner ||
                selectedTower.cornerPosition === 'left' ||
                selectedTower.cornerPosition === 'right'
              "
              class="text-xs text-[#a0a5b1] mt-1"
            >
              Find W: {{ Math.max(0, 23 - (selectedTower.depth || 15)) }}<br />
              Find H: {{ selectedTower.height }}<br />
              Find D: {{ selectedTower.cornerBridgeDepth || selectedTower.depth
              }}<br />
              Catalog: {{ (selectedTower as any).bridgeCatalogCode }} ({{
                (selectedTower as any).bridgeCatalogId
              }})<br />
              Cabinet: {{ (selectedTower as any).bridgeCabinetCode }}<br />
              <div style="font-size: 10px; color: #ff9999; margin-top: 4px">
                Debug: {{ (selectedTower as any).bridgeDebug }}
              </div>
            </div>
          </div>

          <div class="dimension-control">
            <div class="dimension-head">
              <label>
                Width
                <template v-if="selectedTowerCustomPartLimits?.maxWidth != null && selectedTower.partType !== 'panel'">
                  (Max: {{ selectedTowerCustomPartLimits.maxWidth }}&quot;)
                </template>
              </label>
              <span>{{ truncTo4(selectedTower.width) }}"</span>
            </div>
            <input
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(selectedTower.width)"
              :disabled="selectedTower.partType === 'panel'"
              @change="onDimensionInput('width', $event)"
              @blur="onDimensionInput('width', $event)"
              @keyup.enter="onDimensionInput('width', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <div class="dimension-control">
            <div class="dimension-head">
              <label>
                Height
                <template v-if="selectedTowerCustomPartLimits?.maxHeight != null">
                  (Max: {{ selectedTowerCustomPartLimits.maxHeight }}&quot;)
                </template>
              </label>
              <span>{{ truncTo4(selectedTower.height) }}"</span>
            </div>
            <input
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(selectedTower.height)"
              :disabled="false"
              @change="onDimensionInput('height', $event)"
              @blur="onDimensionInput('height', $event)"
              @keyup.enter="onDimensionInput('height', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <div class="dimension-control">
            <div class="dimension-head">
              <label>
                {{ showBridgeSection ? "Main Depth" : "Depth" }}
                <template v-if="selectedTowerCustomPartLimits?.maxDepth != null && selectedTower.partType !== 'filler' && selectedTower.partType?.toLowerCase() !== 'toe kick'">
                  (Max: {{ selectedTowerCustomPartLimits.maxDepth }}&quot;)
                </template>
              </label>
              <span>{{ truncTo4(selectedTower.depth) }}"</span>
            </div>
            <input
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(selectedTower.depth)"
              :disabled="
                selectedTower.partType === 'filler' ||
                selectedTower.partType?.toLowerCase() === 'toe kick'
              "
              @change="onDimensionInput('depth', $event)"
              @blur="onDimensionInput('depth', $event)"
              @keyup.enter="onDimensionInput('depth', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <!-- Total Depth input (shown for corner cabinets) -->
          <div v-if="showBridgeSection" class="dimension-control">
            <div class="dimension-head">
              <label>Total Depth</label>
              <span>{{ truncTo4(cornerTotalDepth ?? 23) }}"</span>
            </div>
            <input
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(cornerTotalDepth ?? 23)"
              @change="onTotalDepthInput($event)"
              @blur="onTotalDepthInput($event)"
              @keyup.enter="onTotalDepthInput($event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <!-- Bridge Depth input (shown for corner cabinets below Total Depth) -->
          <div v-if="showBridgeSection" class="dimension-control">
            <div class="dimension-head">
              <label>Bridge Depth</label>
              <span
                >{{
                  truncTo4(
                    selectedTower.cornerBridgeDepth ?? selectedTower.depth,
                  )
                }}"</span
              >
            </div>
            <input
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="
                truncTo4(selectedTower.cornerBridgeDepth ?? selectedTower.depth)
              "
              @change="onBridgeDimensionInput('bridgeDepth', $event)"
              @blur="onBridgeDimensionInput('bridgeDepth', $event)"
              @keyup.enter="onBridgeDimensionInput('bridgeDepth', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <div class="dimension-control">
            <div class="dimension-head">
              <label>Outset</label>
              <span>{{ truncTo4(selectedTower.outset ?? 0) }}"</span>
            </div>
            <input
              id="tower-outset-input"
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(selectedTower.outset ?? 0)"
              @change="onDimensionInput('outset', $event)"
              @blur="onDimensionInput('outset', $event)"
              @keyup.enter="onDimensionInput('outset', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <div class="dimension-control">
            <div class="dimension-head">
              <label>Elevation</label>
              <span>{{ truncTo4(selectedTower.elevation ?? 0) }}"</span>
            </div>
            <input
              id="tower-elevation-input"
              class="number-input"
              type="text"
              inputmode="decimal"
              :value="truncTo4(selectedTower.elevation ?? 0)"
              @change="onDimensionInput('elevation', $event)"
              @blur="onDimensionInput('elevation', $event)"
              @keyup.enter="onDimensionInput('elevation', $event)"
              @keydown="onNumberInputKeyDown"
            />
          </div>

          <div
            v-if="selectedTower.doorMode === 'with_doors'"
            class="box-toggle-section"
            style="margin-top: 16px"
          >
            <!-- Blind Corner Cabinet Options -->
            <template v-if="isBlindCornerCabinet(selectedTower)">
              <div class="dimension-head">
                <label>Blind Corner Cabinet</label>
              </div>
              <div
                class="segmented-control box-toggle"
                style="margin-bottom: 12px"
              >
                <button
                  class="segment-btn"
                  :class="{
                    active:
                      (selectedTower.blindOrientation ?? 'left') === 'left',
                  }"
                  @click="setBlindOrientation('left')"
                >
                  Blind Left
                </button>
                <button
                  class="segment-btn"
                  :class="{
                    active: selectedTower.blindOrientation === 'right',
                  }"
                  @click="setBlindOrientation('right')"
                >
                  Blind Right
                </button>
              </div>

              <div class="dimension-control" style="margin-bottom: 12px">
                <div class="dimension-head">
                  <label>Blind Width</label>
                  <span>{{ truncTo4(selectedTower.blindWidth ?? 24) }}"</span>
                </div>
                <input
                  id="tower-blind-width-input"
                  class="number-input"
                  type="text"
                  inputmode="decimal"
                  :value="truncTo4(selectedTower.blindWidth ?? 24)"
                  @change="onBlindWidthInput($event)"
                  @blur="onBlindWidthInput($event)"
                  @keyup.enter="onBlindWidthInput($event)"
                  @keydown="onNumberInputKeyDown"
                />
              </div>
            </template>

            <template v-if="!isBlindCornerCabinet(selectedTower)">
              <div
                v-if="
                  (towerOneDoor === 1 && towerTwoDoors === 1) ||
                  selectedTower.doorCount !== 2
                "
                class="dimension-head"
              >
                <label>Door Hinge</label>
              </div>

              <div
                v-if="towerOneDoor === 1 && towerTwoDoors === 1"
                class="segmented-control box-toggle"
                style="margin-bottom: 8px"
              >
                <button
                  class="segment-btn"
                  :class="{ active: selectedTower.doorCount !== 2 }"
                  @click="
                    closet.updateTower(selectedTower.id, { doorCount: 1 })
                  "
                >
                  1 Door
                </button>
                <button
                  class="segment-btn"
                  :class="{ active: selectedTower.doorCount === 2 }"
                  @click="
                    closet.updateTower(selectedTower.id, { doorCount: 2 })
                  "
                >
                  2 Doors
                </button>
              </div>

              <div
                v-if="selectedTower.doorCount !== 2"
                class="segmented-control box-toggle"
              >
                <button
                  class="segment-btn"
                  :class="{ active: effectiveTowerHinge !== 'right' }"
                  @click="
                    closet.updateTower(selectedTower.id, {
                      doorHinge: 'left',
                      doorCount: 1,
                    })
                  "
                >
                  Left-Hinge
                </button>
                <button
                  class="segment-btn"
                  :class="{ active: effectiveTowerHinge === 'right' }"
                  @click="
                    closet.updateTower(selectedTower.id, {
                      doorHinge: 'right',
                      doorCount: 1,
                    })
                  "
                >
                  Right-Hinge
                </button>
              </div>
            </template>

            <!-- Glass Door Checkbox (for cabinets with doors) -->
            <div
              class="glass-door-toggle-section"
              style="margin-top: 12px; padding-top: 4px"
            >
              <label
                class="glass-door-label"
                style="
                  display: flex;
                  align-items: center;
                  gap: 8px;
                  cursor: pointer;
                  user-select: none;
                "
              >
                <input
                  type="checkbox"
                  class="glass-door-checkbox"
                  :checked="Boolean(selectedTower.isGlassDoor)"
                  @change="onGlassDoorToggle($event)"
                  style="
                    width: 16px;
                    height: 16px;
                    accent-color: #fbbf24;
                    cursor: pointer;
                  "
                />
                <span
                  style="
                    font-size: 13px;
                    font-weight: 600;
                    color: #e2e8f0;
                  "
                >
                  Glass Door
                </span>
              </label>
            </div>
          </div>

          <!-- Box Count Toggle (Without Doors only) -->
          <div v-if="showBoxToggle" class="box-toggle-section">
            <div class="dimension-head">
              <label>Box Configuration</label>
            </div>
            <div class="segmented-control box-toggle">
              <button
                class="segment-btn"
                :class="{ active: (selectedTower.boxCount ?? 2) === 2 }"
                @click="toggleBoxCount(2)"
              >
                2 Boxes
              </button>
              <button
                class="segment-btn"
                :class="{
                  active: selectedTower.boxCount === 1,
                  disabled: !oneBoxAvailable,
                }"
                :disabled="!oneBoxAvailable"
                :title="
                  !oneBoxAvailable
                    ? 'Width exceeds 1-box limit for this depth'
                    : ''
                "
                @click="toggleBoxCount(1)"
              >
                1 Box
              </button>
            </div>
          </div>

          <!-- Corner Cabinet Section -->
          <div v-if="showCornerSection" class="box-toggle-section">
            <div class="dimension-head">
              <label>Corner Cabinet</label>
            </div>
            <div class="segmented-control corner-toggle">
              <button
                class="segment-btn"
                :class="{
                  active: (selectedTower.cornerPosition ?? 'none') === 'left',
                }"
                @click="setCornerPosition('left')"
              >
                Left Corner
              </button>
              <button
                class="segment-btn"
                :class="{
                  active: (selectedTower.cornerPosition ?? 'none') === 'none',
                }"
                @click="setCornerPosition('none')"
              >
                No
              </button>
              <button
                class="segment-btn"
                :class="{
                  active: (selectedTower.cornerPosition ?? 'none') === 'right',
                }"
                @click="setCornerPosition('right')"
              >
                Right Corner
              </button>
            </div>
          </div>

          <!-- Orientation Section for L-Shape custom parts -->
          <div v-if="showOrientationSection" class="box-toggle-section">
            <div class="dimension-head">
              <label>Orientation</label>
            </div>
            <div class="segmented-control">
              <button
                class="segment-btn"
                :class="{
                  active: (selectedTower.orientation ?? 'left') === 'left',
                }"
                @click="setTowerOrientation('left')"
              >
                Left
              </button>
              <button
                class="segment-btn"
                :class="{
                  active: selectedTower.orientation === 'right',
                }"
                @click="setTowerOrientation('right')"
              >
                Right
              </button>
            </div>
          </div>

          <!-- Clearance display -->
          <div v-if="clearances" class="clearance-section">
            <h2 class="section-title">Clearance</h2>

            <div class="clearance-grid">
              <div class="dimension-control">
                <div class="dimension-head">
                  <label>Left</label>
                  <span>{{ truncTo4(fromCm(clearances.left)) }}"</span>
                </div>
                <input
                  class="number-input"
                  type="text"
                  inputmode="decimal"
                  :value="truncTo4(fromCm(clearances.left))"
                  @change="onClearanceInput('left', $event)"
                  @blur="onClearanceInput('left', $event)"
                  @keyup.enter="onClearanceInput('left', $event)"
                  @keydown="onNumberInputKeyDown"
                />
              </div>

              <div class="dimension-control">
                <div class="dimension-head">
                  <label>Right</label>
                  <span>{{ truncTo4(fromCm(clearances.right)) }}"</span>
                </div>
                <input
                  class="number-input"
                  type="text"
                  inputmode="decimal"
                  :value="truncTo4(fromCm(clearances.right))"
                  @change="onClearanceInput('right', $event)"
                  @blur="onClearanceInput('right', $event)"
                  @keyup.enter="onClearanceInput('right', $event)"
                  @keydown="onNumberInputKeyDown"
                />
              </div>
              <div
                class="dimension-control snap-btn-row"
                style="grid-column: span 2; margin-top: 4px"
              >
                <button class="center-btn snap-btn" @click="moveTowerLeft">
                  ← Left
                </button>
                <button
                  class="center-btn snap-btn center-btn-sm"
                  @click="distributeTowers"
                >
                  Center
                </button>
                <button class="center-btn snap-btn" @click="moveTowerRight">
                  Right →
                </button>
              </div>
            </div>
          </div>
        </section>

        <section v-else class="panel-section muted-section">
          <h2 class="section-title">Selected Tower</h2>
          <p>Select a catalog-driven tower to edit dimensions.</p>
        </section>
      </aside>
    </div>

    <FooterBar
      back-label="Back to Floor Plan"
      back-route="/closet/floorplan"
      forward-label="Continue to Material Selection"
      forward-route="/closet/review"
      :show-view-toggle="false"
    />

    <div v-if="pendingCustomPart" class="modal-overlay">
      <div class="modal-dialog">
        <h3 class="modal-title">
          {{
            isPendingLShape
              ? "Select orientation"
              : "Select position of the part"
          }}
        </h3>
        <div class="modal-actions">
          <button class="modal-btn" @click="confirmCustomPartSide('left')">
            Left
          </button>
          <button class="modal-btn" @click="confirmCustomPartSide('right')">
            Right
          </button>
          <button class="modal-btn secondary" @click="cancelCustomPartSide()">
            Cancel
          </button>
        </div>
      </div>
    </div>

    <!-- Warning Dialog for Unselected Wall/Cabinet -->
    <div
      v-if="showSelectionWarning"
      class="modal-overlay"
      @click.self="showSelectionWarning = false"
    >
      <div class="modal-dialog">
        <h3 class="modal-title">Select a wall or a cabinet</h3>
        <div class="modal-actions">
          <button class="modal-btn" @click="showSelectionWarning = false">
            OK
          </button>
        </div>
      </div>
    </div>

    <!-- Warning Dialog for Not Enough Space -->
    <div
      v-if="showNoSpaceWarning"
      class="modal-overlay"
      @click.self="showNoSpaceWarning = false"
    >
      <div class="modal-dialog">
        <h3 class="modal-title">Not enough space</h3>
        <div class="modal-actions">
          <button class="modal-btn" @click="showNoSpaceWarning = false">
            OK
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.build-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #07111f;
  color: #e2e8f0;
}

.build-body {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr) 320px;
  flex: 1;
  min-height: 0;
}

.builder-panel {
  overflow-y: auto;
  padding: 18px 14px;
  background: rgba(15, 23, 42, 0.72);
}

.catalog-panel {
  border-right: 1px solid rgba(255, 255, 255, 0.07);
}

.edit-panel {
  border-left: 1px solid rgba(255, 255, 255, 0.07);
}

.panel-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 22px;
}

.section-title {
  margin: 0;
  color: #94a3b8;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.segmented-control {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  background: rgba(2, 6, 23, 0.42);
}

.segmented-control.corner-toggle {
  grid-template-columns: 1fr 1fr 1fr;
}

.segment-btn,
.category-card,
.tower-card,
.icon-btn {
  font: inherit;
}

.segment-btn {
  border: none;
  border-radius: 6px;
  padding: 8px 6px;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.segment-btn.active {
  background: rgba(251, 191, 36, 0.16);
  color: #fbbf24;
}

.category-list,
.tower-grid {
  display: grid;
  gap: 8px;
}

.category-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.45);
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.category-card:hover {
  border-color: rgba(251, 191, 36, 0.34);
  background: rgba(51, 65, 85, 0.62);
}

.category-card strong,
.category-card span {
  display: block;
}

.category-card strong {
  color: #f1f5f9;
  font-size: 13px;
}

.category-card span {
  margin-top: 3px;
  color: #94a3b8;
  font-size: 11px;
}

.builder-workspace {
  min-width: 0;
  padding: 28px;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.workspace-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}

.workspace-header h1 {
  margin: 0 0 4px;
  color: #f8fafc;
  font-size: 24px;
}

.workspace-header p,
.muted-section p {
  margin: 0;
  color: #64748b;
  font-size: 13px;
}

.empty-state {
  display: grid;
  min-height: 260px;
  place-items: center;
  border: 1px dashed rgba(148, 163, 184, 0.28);
  border-radius: 8px;
  color: #94a3b8;
  text-align: center;
}

.tower-grid {
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
}

.tower-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.65);
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.tower-card.selected {
  border-color: rgba(251, 191, 36, 0.58);
  box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.16);
}

.tower-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tower-card span {
  color: #94a3b8;
  font-size: 12px;
}

.tower-dims {
  color: #cbd5e1;
  font-size: 12px;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #64748b;
  cursor: pointer;
}

.icon-btn:hover {
  background: rgba(239, 68, 68, 0.12);
  color: #f87171;
}

.delete-btn-large {
  color: #ef4444;
  width: 32px;
  height: 32px;
}

.delete-btn-large:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

.selected-summary {
  display: grid;
  gap: 4px;
  padding: 12px;
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.46);
}

.selected-summary-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.selected-summary span {
  color: #94a3b8;
  font-size: 12px;
}

.dimension-control {
  display: grid;
  gap: 7px;
}

.dimension-head {
  display: flex;
  justify-content: space-between;
  color: #cbd5e1;
  font-size: 12px;
  font-weight: 700;
}

.dimension-control input[type="range"] {
  width: 100%;
  accent-color: #fbbf24;
}

.number-input {
  width: 100%;
  padding: 7px 9px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  background: rgba(2, 6, 23, 0.56);
  color: #e2e8f0;
}

.clearance-section {
  padding: 12px;
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.46);
  border: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.clearance-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.clearance-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.clearance-label {
  color: #94a3b8;
  font-size: 12px;
  font-weight: 600;
}

.clearance-value {
  color: #fbbf24;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.center-btn {
  padding: 10px 16px;
  background: rgba(251, 191, 36, 0.1);
  border: 1px solid rgba(251, 191, 36, 0.3);
  border-radius: 6px;
  color: #fbbf24;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  font-size: 13px;
  width: 100%;
}

.center-btn:hover {
  background: rgba(251, 191, 36, 0.2);
  border-color: rgba(251, 191, 36, 0.5);
}

.snap-btn-row {
  display: flex;
  gap: 6px;
  align-items: stretch;
}

.snap-btn {
  flex: 1;
}

.center-btn-sm {
  flex: 0 0 auto;
  width: 56px;
  padding-left: 4px;
  padding-right: 4px;
  font-size: 11px;
}

@media (max-width: 1100px) {
  .build-body {
    grid-template-columns: 1fr;
  }

  .catalog-panel,
  .edit-panel {
    border: none;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  }
}

.elevation-open-btn {
  padding: 8px 16px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: 6px;
  font-weight: 600;
  cursor: pointer;
}

.elevation-open-btn:hover {
  background: #2563eb;
}

/* ── Wall placement controls ──────────────────────────────────────────────── */

.wall-placement-section {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.46);
  border: 1px solid rgba(251, 191, 36, 0.18);
}

.wall-placement-section.muted {
  border-color: rgba(255, 255, 255, 0.06);
}

.wall-placement-section.muted span {
  color: #64748b;
  font-size: 12px;
}

.wall-placement-label {
  display: flex;
  align-items: center;
  gap: 8px;
}

.wall-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 12px;
  background: rgba(251, 191, 36, 0.15);
  border: 1px solid rgba(251, 191, 36, 0.3);
  color: #fbbf24;
  font-size: 11px;
  font-weight: 700;
}

.placement-hint {
  color: #64748b;
  font-size: 11px;
}

.move-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.move-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid rgba(251, 191, 36, 0.3);
  border-radius: 6px;
  background: rgba(251, 191, 36, 0.1);
  color: #fbbf24;
  font-size: 16px;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background 0.15s,
    border-color 0.15s;
  font: inherit;
}

.move-btn:hover {
  background: rgba(251, 191, 36, 0.22);
  border-color: rgba(251, 191, 36, 0.55);
}

.move-btn:active {
  background: rgba(251, 191, 36, 0.32);
}

.position-bar {
  position: relative;
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  overflow: visible;
}

.position-thumb {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fbbf24;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 6px rgba(251, 191, 36, 0.5);
  pointer-events: none;
  transition: left 0.1s;
}

/* ── Modal overlay ──────────────────────────────────────────────── */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(2, 6, 23, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-dialog {
  background: #0f172a;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 24px;
  min-width: 320px;
  box-shadow:
    0 20px 25px -5px rgba(0, 0, 0, 0.5),
    0 8px 10px -6px rgba(0, 0, 0, 0.5);
}

.modal-title {
  margin: 0 0 20px;
  color: #f1f5f9;
  font-size: 16px;
  font-weight: 600;
  text-align: center;
}

.modal-actions {
  display: flex;
  gap: 12px;
  justify-content: center;
}

.modal-btn {
  padding: 10px 24px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}

.modal-btn:hover {
  background: #2563eb;
}

.modal-btn.secondary {
  background: rgba(255, 255, 255, 0.1);
  color: #cbd5e1;
}

.modal-btn.secondary:hover {
  background: rgba(255, 255, 255, 0.15);
}

.box-toggle-section {
  margin-top: 24px;
}

.box-toggle {
  margin-top: 12px;
}

.segment-btn.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ── Bridge section ─────────────────────────────────────────────── */

.bridge-section {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 16px;
}

.bridge-total-d {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bridge-total-d__label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
}

.bridge-total-d__value {
  font-size: 12px;
  color: #cbd5e1;
}

.bridge-total-d__value strong {
  color: #f1f5f9;
  font-weight: 700;
}

.bridge-total-d__warning {
  font-size: 11px;
  color: #f87171;
  margin-top: 2px;
}

.bridge-total-d--error {
  border-color: rgba(248, 113, 113, 0.4);
  background: rgba(248, 113, 113, 0.08);
}
</style>
