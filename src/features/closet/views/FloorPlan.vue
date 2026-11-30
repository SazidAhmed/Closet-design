<script lang="ts">
import { ref as _ref, reactive as _reactive } from "vue";

export type SharedElevationClosetBlock = {
  id: string;
  widthCm: number;
  heightCm: number;
  leftCm: number;
  bottomCm: number;
};

const sharedElevationClosetIdCounter = _ref(1);
const sharedElevationClosetBlocksByWall = _reactive<
  Record<string, SharedElevationClosetBlock[]>
>({});
const sharedSelectedElevationClosetId = _ref<string | null>(null);
</script>

<script setup lang="ts">
import TopToolbar from "../../../components/TopToolbar.vue";
import OpenDesignModal from "../../../components/OpenDesignModal.vue";
import { useRoomStore } from "../../../stores/useRoomStore";
import { useAppStore } from "../../../stores/useAppStore";
import { useClosetStore } from "../../../stores/useClosetStore";
import { useSaveCloset } from "../../../composables/useSaveCloset";
import { onMounted, onUnmounted, computed, ref, reactive, watch, nextTick } from "vue";
import { useRouter } from "vue-router";
import { ROOM_CONSTRAINTS } from "../domain/constraints";
import {
  DEFAULT_QUICK_ROOM_PRESET_ID,
  QUICK_ROOM_PRESETS,
  createQuickRoomFromPreset,
} from "../domain/quickRoomPresets";
import { wallInsideGuideAreaPoints } from "../domain/geometry/insideWallSide";
import { useHistoryStore } from "../../../stores/useHistoryStore";
import { useSelectionStore } from "../../../stores/useSelectionStore";
import {
  type Tower,
  isBlindCornerCabinet,
  isCornerCabinet,
  hasTowerElevationSplit,
  getTowerBlindLayout,
} from "../domain/types/tower";
import type {
  PlacedItemType,
  PlacedItemCategory,
  PlacedItem,
} from "../domain/types/room";
import { snapTo16th, parseFractionInput } from "../domain/snapUtils";

const props = defineProps<{
  elevationOnly?: boolean;
  initialWallId?: string;
}>();
const emit = defineEmits<{
  (e: "close"): void;
  (e: "wallChange", wallId: string | null): void;
}>();

const roomStore = useRoomStore();
const appStore = useAppStore();
const historyStore = useHistoryStore();
const closetStore = useClosetStore();
const { saveStatus, handleSaveDesign, isOpenModalOpen, openDesignModal, closeDesignModal } = useSaveCloset();
const selectionStore = useSelectionStore();
const router = useRouter();

/** Flush pending autosave then navigate via Vue Router so the Build Closet
 *  always sees the latest store state without a full page reload. */
function navigateToBuild() {
  historyStore.saveToLocalStorage();
  router.push("/closet/build");
}

const showClosetNameDialog = ref(false);
const closetNameInput = ref("");
const closetNameInputRef = ref<HTMLInputElement | null>(null);

const closetTitle = computed(() => {
  return (
    closetStore.currentClosetName ||
    (closetStore.closets && closetStore.closets.length > 0
      ? closetStore.closets[closetStore.closets.length - 1].name
      : "")
  );
});

function handleBuildClosetClick() {
  closetNameInput.value = closetStore.currentClosetName || "";
  showClosetNameDialog.value = true;
  nextTick(() => {
    closetNameInputRef.value?.focus();
    closetNameInputRef.value?.select();
  });
}

function cancelClosetNameDialog() {
  showClosetNameDialog.value = false;
}

function confirmClosetNameAndProceed() {
  const name = closetNameInput.value.trim();
  if (!name) return;
  closetStore.createCloset(name);
  showClosetNameDialog.value = false;
  navigateToBuild();
}

const quickPresetId = ref<string | null>(DEFAULT_QUICK_ROOM_PRESET_ID);
const showPresetReplaceDialog = ref(false);
const pendingPresetId = ref<string | null>(null);

function canReplaceLayoutWithoutConfirmation(): boolean {
  return roomStore.walls.length === 0 && roomStore.items.length === 0;
}

function requestQuickPreset(presetId: string) {
  if (presetId === quickPresetId.value) return;
  if (canReplaceLayoutWithoutConfirmation()) {
    applyQuickPreset(presetId);
    return;
  }

  pendingPresetId.value = presetId;
  showPresetReplaceDialog.value = true;
}

function cancelQuickPresetReplacement() {
  pendingPresetId.value = null;
  showPresetReplaceDialog.value = false;
}

function confirmQuickPresetReplacement() {
  if (!pendingPresetId.value) {
    cancelQuickPresetReplacement();
    return;
  }
  applyQuickPreset(pendingPresetId.value);
  cancelQuickPresetReplacement();
}

function applyQuickPreset(presetId: string) {
  const nextRoom = createQuickRoomFromPreset(presetId, roomStore.height);
  const currentColors = { ...roomStore.colors };

  roomStore.setRoom({
    ...nextRoom,
    colors: currentColors,
    height: roomStore.height,
  });

  roomStore.closetOffsetX = 0;
  roomStore.closetOffsetY = 0;
  roomStore.closetOffsetZ = 0;
  selectedItemId.value = null;
  hasStartedDrawSession.value = true;
  isDrawing.value = false;
  isClosed.value = roomStore.roomIsClosed;
  pendingStartVertex.value = null;
  deselectWall();
  unlockDrawViewBox();

  quickPresetId.value = presetId;
}

const quickBounds = computed(() => roomStore.planBounds);

const svgRef = ref<SVGSVGElement | null>(null);

/** Convert screen pixels to SVG units using the CTM */
function screenToSvg(
  svg: SVGSVGElement,
  screenX: number,
  screenY: number,
): { x: number; y: number } {
  const pt = svg.createSVGPoint();
  pt.x = screenX;
  pt.y = screenY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const svgPt = pt.matrixTransform(ctm.inverse());
  return { x: svgPt.x, y: svgPt.y };
}

onMounted(() => {
  if (props.elevationOnly) {
    if (roomStore.walls.length > 0) {
      // Prefer the wall passed in from the parent (selected tower's wall),
      // fall back to the first wall if none was specified.
      const targetWall =
        (props.initialWallId &&
          roomStore.walls.find((w) => w.id === props.initialWallId)) ||
        roomStore.walls[0];
      if (targetWall) {
        elevationWallId.value = targetWall.id;
        if (!elevationClosetBlocksByWall[targetWall.id]) {
          elevationClosetBlocksByWall[targetWall.id] = [];
        }
        showElevationOverlay.value = true;
      }
    }
    return;
  }
  appStore.setStep("floorplan");
  // If no walls exist (fresh session, nothing in localStorage), apply the
  // default preset so the room actually matches the highlighted preset button.
  // If walls already exist (restored from localStorage), clear the preset
  // selection so a saved layout isn't falsely shown as matching the preset.
  if (roomStore.walls.length === 0) {
    applyQuickPreset(DEFAULT_QUICK_ROOM_PRESET_ID);
  } else {
    quickPresetId.value = null;
  }
});


// ───── Change Room Height dialog ───────────────────────────────────────────
function formatInches(valIn: number): string {
  return `${formatTo4DecimalsNoRound(valIn)}"`;
}

function formatTo4DecimalsNoRound(val: number | null | undefined): string {
  if (val === undefined || val === null || isNaN(val)) return "0";
  const snapped = snapTo16th(val);
  return snapped.toFixed(4);
}

// ───── Architecture item catalog ───────────────────────────────────────────

type ItemDef = {
  type: PlacedItemType;
  category: PlacedItemCategory;
  width: number;
  height: number;
  icon: string;
};

const DOOR_ITEMS: ItemDef[] = [
  {
    type: "wall_opening",
    category: "door",
    width: 24,
    height: 72,
    icon: "🚪",
  },
  {
    type: "double_door",
    category: "door",
    width: 48,
    height: 84,
    icon: "🚪",
  },
  { type: "single_door", category: "door", width: 28, height: 84, icon: "🚪" },
  {
    type: "sliding_door",
    category: "door",
    width: 48,
    height: 84,
    icon: "🚪",
  },
  {
    type: "bifold_door",
    category: "door",
    width: 36,
    height: 84,
    icon: "🚪",
  },
];

const DECO_ITEMS: ItemDef[] = [
  {
    type: "window",
    category: "wall_decorator",
    width: 24,
    height: 42,
    icon: "🪟",
  },
  {
    type: "vent",
    category: "wall_decorator",
    width: 12,
    height: 12,
    icon: "🪟",
  },
  {
    type: "outlet",
    category: "wall_decorator",
    width: 8,
    height: 12,
    icon: "🪟",
  },
  {
    type: "light_switch",
    category: "wall_decorator",
    width: 8,
    height: 12,
    icon: "🪟",
  },
  {
    type: "wall_photo",
    category: "wall_decorator",
    width: 60,
    height: 45,
    icon: "🪟",
  },
  {
    type: "floor_photo",
    category: "wall_decorator",
    width: 60,
    height: 45,
    icon: "🪟",
  },
];

function itemLabel(type: PlacedItemType): string {
  if (type === "wall_opening") return "Door";
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Place an architecture item on wall 0 (bottom) at center */
function addArchItem(def: ItemDef) {
  const wallId =
    roomStore.walls.find((wall) => wall.id === selectedWallId.value)?.id ??
    roomStore.walls[0]?.id ??
    null;
  // Clamp item width to the target wall length so it always fits inside.
  const targetWall = roomStore.walls.find((w) => w.id === wallId);
  const clampedWidth = targetWall
    ? Math.min(def.width, targetWall.length)
    : def.width;
  // Default elevation: 0 for doors, 42 for windows
  const defaultElevation = def.type === "window" ? 42 : 0;
  const createdItemId = roomStore.addItem({
    type: def.type,
    category: def.category,
    wallId,
    positionAlongWall: 0.5,
    width: clampedWidth,
    height: def.height,
    leftPosition: 0,
    rightPosition: 0,
    elevation: defaultElevation,
  });
  selectedItemId.value = createdItemId;
}

// ───── Selected item & item drag ───────────────────────────────────────────
const selectedItemId = ref<string | null>(null);

const itemDrag = reactive<{
  active: boolean;
  itemId: string;
  wallId: string;
}>({
  active: false,
  itemId: "",
  wallId: "",
});

function selectItem(itemId: string, e: PointerEvent) {
  e.stopPropagation();
  selectedItemId.value = itemId;
}

function startItemDrag(itemId: string, wallId: string, e: PointerEvent) {
  e.stopPropagation();
  e.preventDefault();
  selectedItemId.value = itemId;
  const wall = roomStore.walls.find((entry) => entry.id === wallId);
  if (!wall) return;
  (e.target as Element)?.setPointerCapture?.(e.pointerId);
  itemDrag.active = true;
  itemDrag.itemId = itemId;
  itemDrag.wallId = wallId;
  historyStore.beginBatch();
}

function onItemPointerMove(e: PointerEvent) {
  if (!itemDrag.active || !svgRef.value) return;
  const wall = roomStore.walls.find((entry) => entry.id === itemDrag.wallId);
  if (!wall) return;

  const pt = screenToSvg(svgRef.value, e.clientX, e.clientY);
  const start = wall.position;
  const end = wallEndPoint(wall);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 1) return;

  let pos = ((pt.x - start[0]) * dx + (pt.y - start[1]) * dy) / lengthSq;

  // Store-level clamping keeps opening width inside wall endpoints.
  pos = Math.max(0, Math.min(1, pos));
  roomStore.moveItem(itemDrag.itemId, pos);
}

function onItemPointerUp() {
  if (itemDrag.active) {
    historyStore.endBatch();
  }
  itemDrag.active = false;
}

function deleteSelectedItem() {
  if (selectedItemId.value) {
    roomStore.removeItem(selectedItemId.value);
    selectedItemId.value = null;
  }
}

const selectedDoorWindowItem = computed<PlacedItem | null>(() => {
  if (!selectedItemId.value) return null;
  const item = roomStore.items.find(
    (entry) => entry.id === selectedItemId.value,
  );
  if (!item) return null;
  if (item.category === "door" || item.type === "window") return item;
  return null;
});

function onSelectedItemSizeInput(dimension: "width" | "height", e: Event) {
  if (!selectedDoorWindowItem.value) return;
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);
  if (!Number.isFinite(parsed) || parsed <= 0) return;
  const nextValue = Math.max(1, snapTo16th(parsed));

  if (dimension === "width") {
    roomStore.updateItemProps(selectedDoorWindowItem.value.id, {
      width: nextValue,
    });
  } else {
    roomStore.updateItemProps(selectedDoorWindowItem.value.id, {
      height: nextValue,
    });
  }

  const updatedItem = selectedDoorWindowItem.value;
  if (updatedItem) {
    target.value = formatTo4DecimalsNoRound(updatedItem[dimension]);
  }
}

function onSelectedItemElevationInput(e: Event) {
  if (!selectedDoorWindowItem.value) return;
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);
  const nextValue = Math.max(0, snapTo16th(parsed));

  roomStore.updateItemProps(selectedDoorWindowItem.value.id, {
    elevation: nextValue,
  });

  const updatedItem = selectedDoorWindowItem.value;
  if (updatedItem) {
    target.value = formatTo4DecimalsNoRound(Number(updatedItem.elevation));
  }
}

function onSelectedItemSideInput(
  side: "leftPosition" | "rightPosition",
  e: Event,
) {
  if (!selectedDoorWindowItem.value) return;
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);

  const item = selectedDoorWindowItem.value;
  if (!item.wallId) return;

  const wall = roomStore.walls.find((entry) => entry.id === item.wallId);
  if (!wall) return;

  const wallLengthIn = wall.length;
  if (wallLengthIn <= 0) return;

  const itemWidthIn = item.width;
  const halfWidthIn = itemWidthIn / 2;
  const requested = Math.max(0, snapTo16th(parsed));

  let centerOffsetIn =
    side === "leftPosition"
      ? requested + halfWidthIn
      : wallLengthIn - (requested + halfWidthIn);

  let minCenterIn = halfWidthIn;
  let maxCenterIn = wallLengthIn - halfWidthIn;

  // If the item is wider than the wall, pin to wall center.
  if (minCenterIn > maxCenterIn) {
    minCenterIn = wallLengthIn / 2;
    maxCenterIn = wallLengthIn / 2;
  }

  centerOffsetIn = Math.max(minCenterIn, Math.min(maxCenterIn, centerOffsetIn));
  const nextPos = Math.max(0, Math.min(1, centerOffsetIn / wallLengthIn));

  roomStore.moveItem(item.id, nextPos);

  const updatedItem = selectedDoorWindowItem.value;
  if (updatedItem) {
    target.value = formatTo4DecimalsNoRound(
      Number(side === "leftPosition" ? updatedItem.leftPosition : updatedItem.rightPosition),
    );
  }
}

const showElevationOverlay = ref(false);
const elevationWallId = ref<string | null>(null);
const elevationSvgRef = ref<SVGSVGElement | null>(null);

watch(
  elevationWallId,
  (newWallId) => {
    emit("wallChange", newWallId);
  },
  { immediate: true },
);

const ELEVATION_VIEW_WIDTH = 980;
const ELEVATION_VIEW_HEIGHT = 620;

type ElevationInteractionMode =
  | "move"
  | "resize-width"
  | "resize-height"
  | "resize-both";

const elevationDrag = reactive<{
  active: boolean;
  itemId: string;
  mode: ElevationInteractionMode;
  offsetX: number;
  offsetY: number;
  startWidthCm: number;
  startHeightCm: number;
  startLeftCm: number;
  startElevationCm: number;
  startPointerX: number;
  startPointerY: number;
}>({
  active: false,
  itemId: "",
  mode: "move",
  offsetX: 0,
  offsetY: 0,
  startWidthCm: 0,
  startHeightCm: 0,
  startLeftCm: 0,
  startElevationCm: 0,
  startPointerX: 0,
  startPointerY: 0,
});

type ElevationClosetBlock = SharedElevationClosetBlock;

type ElevationClosetInteractionMode =
  | "move"
  | "resize-width"
  | "resize-height"
  | "resize-both";

type ElevationRectCm = {
  leftCm: number;
  rightCm: number;
  bottomCm: number;
  topCm: number;
};

type ElevationHorizontalBoundsCm = {
  startMarginCm: number;
  endMarginCm: number;
  minLeftCm: number;
  maxRightCm: number;
  usableSpanCm: number;
  startLabelCm?: number;
  endLabelCm?: number;
};

const MAX_ELEVATION_CLOSETS_PER_WALL = 8;
const ELEVATION_BOUNDS_EPSILON_CM = 0.001;
const elevationClosetIdCounter = sharedElevationClosetIdCounter;
const elevationClosetBlocksByWall = sharedElevationClosetBlocksByWall;
const selectedElevationClosetId = sharedSelectedElevationClosetId;

const elevationClosetDrag = reactive<{
  active: boolean;
  closetId: string;
  mode: ElevationClosetInteractionMode;
  offsetX: number;
  offsetY: number;
  startLeftCm: number;
  startBottomCm: number;
  startWidthCm: number;
  startHeightCm: number;
  startPointerX: number;
  startPointerY: number;
}>({
  active: false,
  closetId: "",
  mode: "move",
  offsetX: 0,
  offsetY: 0,
  startLeftCm: 0,
  startBottomCm: 0,
  startWidthCm: 0,
  startHeightCm: 0,
  startPointerX: 0,
  startPointerY: 0,
});

const elevationTowerDrag = reactive({
  active: false,
  towerId: "",
  offsetX: 0,
  startPointerX: 0,
});

let elevationHasDragged = false;
let elevationDragStartClientX = 0;

function onElevationBackgroundClick() {
  if (
    elevationTowerDrag.active ||
    elevationHasDragged ||
    elevationDrag.active ||
    elevationClosetDrag.active
  ) {
    return;
  }
  selectionStore.clearAll();
  selectedItemId.value = null;
  selectedElevationClosetId.value = null;
}

const activeElevationTowers = computed(() => {
  if (!elevationWallId.value) return [];
  return closetStore.towers
    .filter((t) => t.wallId === elevationWallId.value)
    .slice()
    .sort((a, b) => {
      const aIsCabinet = !a.partType || a.partType === "cabinet";
      const bIsCabinet = !b.partType || b.partType === "cabinet";
      if (aIsCabinet && !bIsCabinet) return -1;
      if (!aIsCabinet && bIsCabinet) return 1;
      return (a.outset ?? 0) - (b.outset ?? 0);
    });
});

/**
 * Compute zones in the elevation view that are blocked by towers on adjacent
 * (perpendicularly connected) walls. Each zone describes a strip from a corner
 * edge into the wall space where no tower on the current wall can reach.
 *
 * Returns an array of { side: 'start' | 'end', depthCm: number } objects.
 * `depthCm` is the width of the blocked zone measured from the corner edge.
 */
const adjacentTowerBlockedZones = computed<
  Array<{ side: "start" | "end"; depthCm: number; labelCm: number }>
>(() => {
  const wall = elevationWall.value;
  if (!wall) return [];

  const CONN_TOL = 1; // cm — same tolerance used in wallConnectivityForWall
  const wallStartPt: [number, number] = [wall.position[0], wall.position[1]];
  const wallEndPt: [number, number] = [
    wall.position[0] + Math.cos(wall.angle) * wall.length,
    wall.position[1] + Math.sin(wall.angle) * wall.length,
  ];

  const hit = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

  // Identify which other walls connect at the start and end of this wall
  const startConnectedWalls: typeof roomStore.walls = [];
  const endConnectedWalls: typeof roomStore.walls = [];

  for (const other of roomStore.walls) {
    if (other.id === wall.id) continue;
    const oStart: [number, number] = [other.position[0], other.position[1]];
    const oEnd: [number, number] = [
      other.position[0] + Math.cos(other.angle) * other.length,
      other.position[1] + Math.sin(other.angle) * other.length,
    ];
    if (hit(wallStartPt, oStart) || hit(wallStartPt, oEnd)) {
      startConnectedWalls.push(other);
    }
    if (hit(wallEndPt, oStart) || hit(wallEndPt, oEnd)) {
      endConnectedWalls.push(other);
    }
  }

  const zones: Array<{
    id: string;
    side: "start" | "end";
    depthCm: number;
    labelCm: number;
    bottomCm: number;
    heightCm: number;
  }> = [];

  // Determine the threshold depth to check against.
  // We use the selected tower's depth if it's on this wall, otherwise the max depth of towers on this wall,
  // or a default 61cm (24") if the wall is empty.
  const currentTowersOnWall = closetStore.towers.filter(
    (t) => t.wallId === wall.id,
  );
  const selectedOnWall = currentTowersOnWall.find(
    (t) => t.id === selectionStore.selectedTowerId,
  );

  let thresholdDepth = 61;
  if (
    selectedOnWall &&
    typeof selectedOnWall.depth === "number" &&
    !isNaN(selectedOnWall.depth)
  ) {
    thresholdDepth = selectedOnWall.depth;
  } else if (currentTowersOnWall.length > 0) {
    thresholdDepth = Math.max(
      ...currentTowersOnWall.map((t) =>
        typeof t.depth === "number" && !isNaN(t.depth) ? t.depth : 0,
      ),
    );
  }
  const epsilon = 0.0001;

  // For each connected wall group, find towers close enough to the corner
  // that their depth protrudes into the current wall's space.
  const checkSide = (
    side: "start" | "end",
    connectedWalls: typeof roomStore.walls,
    cornerPt: [number, number],
  ) => {
    let maxBlockedDepth = 0;
    let maxLabelDepth = 0;
    let minBottom = Infinity;
    let maxTop = -Infinity;

    for (const adjWall of connectedWalls) {
      const adjStart: [number, number] = [
        adjWall.position[0],
        adjWall.position[1],
      ];
      const adjEnd: [number, number] = [
        adjWall.position[0] + Math.cos(adjWall.angle) * adjWall.length,
        adjWall.position[1] + Math.sin(adjWall.angle) * adjWall.length,
      ];

      // Determine which endpoint of the adjacent wall touches the corner
      const cornerIsStart = hit(cornerPt, adjStart);
      const cornerIsEnd = hit(cornerPt, adjEnd);

      for (const adjTower of closetStore.towers) {
        if (adjTower.wallId !== adjWall.id) continue;

        const adjDepth =
          typeof adjTower.depth === "number" && !isNaN(adjTower.depth)
            ? adjTower.depth
            : 0;
        if (adjDepth <= 0) continue;

        const adjPos =
          typeof adjTower.positionAlongWall === "number" &&
          !isNaN(adjTower.positionAlongWall)
            ? adjTower.positionAlongWall
            : 0.5;
        const adjCenterCm = adjPos * adjWall.length;
        const adjHalfW =
          (typeof adjTower.width === "number" ? adjTower.width : 0) / 2;
        const adjLeft = adjCenterCm - adjHalfW;
        const adjRight = adjCenterCm + adjHalfW;

        // Distance of the tower's nearest edge from the corner on the adjacent wall
        let distFromCorner = Infinity;
        if (cornerIsStart) {
          // Corner is at the start of the adjacent wall → distance is adjLeft
          distFromCorner = Math.max(0, adjLeft);
        } else if (cornerIsEnd) {
          // Corner is at the end of the adjacent wall → distance is (adjWall.length - adjRight)
          distFromCorner = Math.max(0, adjWall.length - adjRight);
        }

        const adjWallHalfThickness =
          typeof adjWall.thickness === "number" && adjWall.thickness > 0
            ? adjWall.thickness / 2
            : 0;

        let startMargin = 0;
        let endMargin = 0;
        for (const w of roomStore.walls) {
          if (w.id === adjWall.id) continue;
          const wStart: [number, number] = [w.position[0], w.position[1]];
          const wEnd: [number, number] = [
            w.position[0] + Math.cos(w.angle) * w.length,
            w.position[1] + Math.sin(w.angle) * w.length,
          ];
          if (hit(adjStart, wStart) || hit(adjStart, wEnd))
            startMargin = adjWallHalfThickness;
          if (hit(adjEnd, wStart) || hit(adjEnd, wEnd))
            endMargin = adjWallHalfThickness;
        }

        const cornerMargin = cornerIsStart ? startMargin : endMargin;
        const totalWidth = closetStore.towers
          .filter((t) => t.wallId === adjWall.id)
          .reduce(
            (sum, t) => sum + (typeof t.width === "number" ? t.width : 0),
            0,
          );

        const physUsable = Math.max(
          0,
          adjWall.length - startMargin - endMargin,
        );
        const physGap = Math.max(0, physUsable - totalWidth);
        const nomGap = Math.max(0, adjWall.length - totalWidth);
        const gapScale = physGap > 0.1 ? nomGap / physGap : 1;

        const uiClearance =
          Math.max(0, distFromCorner - cornerMargin) * gapScale;

        if (distFromCorner < thresholdDepth - epsilon) {
          const isAdjLShapeV = adjTower.partType?.toLowerCase() === "l shape vertical";
          const isAdjFiller = adjTower.partType?.toLowerCase() === "filler";
          const adjOutset =
            typeof adjTower.outset === "number" && !isNaN(adjTower.outset)
              ? adjTower.outset
              : isAdjLShapeV
                ? 20.875
                : isAdjFiller
                  ? 14.25
                  : 0;
          const adjElevation = typeof adjTower.elevation === "number" && !isNaN(adjTower.elevation) ? adjTower.elevation : 0;
          const adjHeight = typeof adjTower.height === "number" && !isNaN(adjTower.height) ? adjTower.height : 0;

          const isCorner =
            adjTower.isCorner ||
            adjTower.cornerPosition === "left" ||
            adjTower.cornerPosition === "right" ||
            adjTower.cornerOrientation === "left" ||
            adjTower.cornerOrientation === "right" ||
            adjTower.categoryCode === "CCS" ||
            adjTower.categoryCode === "CCH" ||
            adjTower.categoryCode === "CCL";

          const bridgeW = isCorner
            ? typeof adjTower.cornerBridgeWidth === "number" && adjTower.cornerBridgeWidth > 0
              ? adjTower.cornerBridgeWidth
              : Math.max(0, 23 - adjDepth)
            : 0;

          const totalAdjDepth = adjDepth + bridgeW + adjOutset;

          maxBlockedDepth = Math.max(
            maxBlockedDepth,
            totalAdjDepth,
          );
          maxLabelDepth = Math.max(maxLabelDepth, totalAdjDepth);
          minBottom = Math.min(minBottom, adjElevation);
          maxTop = Math.max(maxTop, adjElevation + adjHeight);
        }
      }
    }

    if (maxBlockedDepth > 0) {
      zones.push({
        id: side,
        side,
        depthCm: maxBlockedDepth,
        labelCm: maxLabelDepth,
        bottomCm: minBottom === Infinity ? 0 : minBottom,
        heightCm: maxTop === -Infinity ? 0 : maxTop - minBottom
      });
    }
  };

  checkSide("start", startConnectedWalls, wallStartPt);
  checkSide("end", endConnectedWalls, wallEndPt);

  return zones;
});

function towerElevationGeometryCm(tower: Tower) {
  const wall = roomStore.walls.find((w) => w.id === tower.wallId);
  const wallLength = wall ? wall.length : 100;
  const pos =
    typeof tower.positionAlongWall === "number" &&
    !isNaN(tower.positionAlongWall)
      ? tower.positionAlongWall
      : 0.5;
  const widthCm =
    typeof tower.width === "number" && !isNaN(tower.width)
      ? tower.width
      : Number(tower.width) || 0;
  const heightCm =
    typeof tower.height === "number" && !isNaN(tower.height)
      ? tower.height
      : Number(tower.height) || 0;
  const elevationCm =
    typeof tower.elevation === "number" && !isNaN(tower.elevation)
      ? Math.max(0, tower.elevation)
      : 0;
  return {
    leftCm: pos * wallLength - widthCm / 2,
    bottomCm: elevationCm,
    widthCm,
    heightCm,
  };
}

function towerElevationRect(tower: Tower): ElevationItemRect {
  const layout = elevationLayout.value;
  const geometry = towerElevationGeometryCm(tower);
  return {
    x: layout.wallX + geometry.leftCm * layout.scale,
    y:
      layout.wallY +
      (layout.roomHeightCm - (geometry.bottomCm + geometry.heightCm)) *
        layout.scale,
    width: geometry.widthCm * layout.scale,
    height: geometry.heightCm * layout.scale,
  };
}

/**
 * Split a horizontal element (x, w) into segments that skip over any
 * intersecting door/window openings at the given vertical position.
 * All coordinates are in cm wall-space.
 */
function splitHorizontalSegments(
  x: number,
  w: number,
  yBottom: number,
  yTop: number,
  openings: ElevationRectCm[],
): Array<{ x: number; w: number }> {
  const right = x + w;

  // Collect opening x-ranges that vertically overlap this element
  const cuts: Array<{ left: number; right: number }> = [];
  for (const op of openings) {
    // Vertical overlap?
    if (op.topCm <= yBottom || op.bottomCm >= yTop) continue;
    // Horizontal overlap?
    const cLeft = Math.max(x, op.leftCm);
    const cRight = Math.min(right, op.rightCm);
    if (cLeft < cRight) {
      cuts.push({ left: cLeft, right: cRight });
    }
  }

  if (cuts.length === 0) return [{ x, w }];

  // Sort and merge overlapping cuts
  cuts.sort((a, b) => a.left - b.left);
  const merged: Array<{ left: number; right: number }> = [];
  for (const c of cuts) {
    const last = merged[merged.length - 1];
    if (last && c.left <= last.right) {
      last.right = Math.max(last.right, c.right);
    } else {
      merged.push({ left: c.left, right: c.right });
    }
  }

  // Build segments that skip over merged cut ranges
  const segments: Array<{ x: number; w: number }> = [];
  let cursor = x;
  for (const m of merged) {
    if (m.left > cursor) {
      segments.push({ x: cursor, w: m.left - cursor });
    }
    cursor = m.right;
  }
  if (cursor < right) {
    segments.push({ x: cursor, w: right - cursor });
  }

  return segments;
}

function isCabinet(tower: Tower): boolean {
  return !tower.partType || tower.partType === "cabinet";
}

function isCabinetWithDoors(tower: Tower): boolean {
  return tower.doorMode === "with_doors" && isCabinet(tower);
}

function isTwoBoxCabinet(tower: Tower): boolean {
  return isCabinet(tower) && (tower.boxCount ?? 2) === 2 && tower.doorMode !== "with_doors";
}


function getStandardUpperShelfPositions(
  totalHeight: number,
  T: number = 0.75,
): number[] {
  const is96 = totalHeight >= 93;
  const count = is96 ? 8 : 7;
  const lowerCount = 3;
  const { lowerBoxHeight } = getTwoBoxHeights(totalHeight);
  const upperCount = Math.max(0, count - 1 - lowerCount);
  const upperBottom = lowerBoxHeight + T / 2;
  const innerTop = totalHeight - T;
  const upperAvailable = Math.max(0, innerTop - upperBottom);
  const upperGap = upperAvailable / (upperCount + 1);

  const shelfYPositions: number[] = [];
  for (let i = 0; i < upperCount; i++) {
    shelfYPositions.push(upperBottom + upperGap * (i + 1));
  }
  return shelfYPositions;
}

function getTwoBoxHeights(
  totalHeight: number,
  categoryCode?: string,
): { lowerBoxHeight: number; upperBoxHeight: number } {
  if (categoryCode === "CLH" || categoryCode === "CCL") {
    // CLH / CCL (Long Hanging) two-box split per manufacturer shop drawings:
    // 84"H: Lower 72½" (72.5), Upper 11½" (11.5)
    // 90"H: Lower 77¾" (77.75), Upper 12¼" (12.25)
    // 96"H: Lower 76½" (76.5), Upper 19½" (19.5)
    if (totalHeight <= 84) {
      const lower = Math.abs(totalHeight - 84) < 0.01 ? 72.5 : totalHeight * (72.5 / 84);
      return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
    } else if (totalHeight <= 90) {
      const t = (totalHeight - 84) / (90 - 84);
      const lower = 72.5 + t * (77.75 - 72.5);
      return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
    } else {
      const t = (totalHeight - 90) / (96 - 90);
      const lower = 77.75 + t * (74.95 - 77.75);
      return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
    }
  }

  if (totalHeight <= 84) {
    const ratio = 42.625 / 84;
    const lower = Math.abs(totalHeight - 84) < 0.01 ? 42.625 : totalHeight * ratio;
    return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
  } else if (totalHeight <= 90) {
    const ratio = 45.625 / 90;
    const lower = Math.abs(totalHeight - 90) < 0.01 ? 45.625 : totalHeight * ratio;
    return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
  } else {
    const ratio = 44.125 / 96;
    const lower = Math.abs(totalHeight - 96) < 0.01 ? 44.125 : totalHeight * ratio;
    return { lowerBoxHeight: lower, upperBoxHeight: totalHeight - lower };
  }
}

function towerBlindElevationLayout(tower: Tower) {
  const blind = getTowerBlindLayout(tower);
  const rect = towerElevationRect(tower);
  const scale = elevationLayout.value.scale;
  const bottomGap = towerBottomGap(tower);
  const effectiveDoorH = tower.doorHeight || (tower.height - bottomGap);
  const doorH = effectiveDoorH * scale;
  const doorY =
    rect.y +
    ((tower.height - bottomGap - effectiveDoorH) * scale);

  const blindWidthPx = blind.blindWidth * scale;
  const doorWidthPx = blind.doorWidth * scale;
  const blindX = rect.x + blind.blindOffsetFromLeft * scale;
  const doorX = rect.x + blind.doorOffsetFromLeft * scale;
  const splitX = rect.x + blind.splitOffsetFromLeft * scale;

  const defaultHinge = blind.orientation === "left" ? "left" : "right";
  const effectiveHinge = blind.isCorner
    ? defaultHinge
    : (tower.doorHinge || defaultHinge);

  return {
    ...blind,
    rect,
    scale,
    doorH,
    doorY,
    blindWidthPx,
    doorWidthPx,
    blindX,
    doorX,
    splitX,
    effectiveHinge,
  };
}

function getGlassDoorRects(
  tower: Tower,
): Array<{ x: number; y: number; width: number; height: number }> {
  if (!tower.isGlassDoor || !isCabinetWithDoors(tower)) return [];
  const scale = elevationLayout.value.scale;
  const isBlind = hasTowerElevationSplit(tower);

  if (isBlind) {
    const layout = towerBlindElevationLayout(tower);
    const w = layout.doorWidthPx;
    const h = layout.doorH;
    const margin = Math.min(w * 0.25, 2.25 * scale);
    if (w <= margin * 2 || h <= margin * 2) return [];
    return [
      {
        x: layout.doorX + margin,
        y: layout.doorY + margin,
        width: w - margin * 2,
        height: h - margin * 2,
      },
    ];
  }

  const rect = towerElevationRect(tower);
  const bottomGap = towerBottomGap(tower);
  const effectiveDoorH = tower.doorHeight || (tower.height - bottomGap);
  const totalH = effectiveDoorH * scale;
  const totalW = (tower.doorWidth || tower.width) * scale;
  const doorY = rect.y + (tower.height - bottomGap - effectiveDoorH) * scale;
  const doorX = rect.x;

  if (tower.doorCount === 2) {
    const leafW = totalW / 2;
    const margin = Math.min(leafW * 0.25, 2.25 * scale);
    if (leafW <= margin * 2 || totalH <= margin * 2) return [];
    return [
      {
        x: doorX + margin,
        y: doorY + margin,
        width: leafW - margin * 2,
        height: totalH - margin * 2,
      },
      {
        x: doorX + leafW + margin,
        y: doorY + margin,
        width: leafW - margin * 2,
        height: totalH - margin * 2,
      },
    ];
  }

  const margin = Math.min(totalW * 0.25, 2.25 * scale);
  if (totalW <= margin * 2 || totalH <= margin * 2) return [];
  return [
    {
      x: doorX + margin,
      y: doorY + margin,
      width: totalW - margin * 2,
      height: totalH - margin * 2,
    },
  ];
}

function hasAttachedToeKick(tower: Tower): boolean {
  return closetStore.towers.some(
    (t) =>
      t.attachedToTowerId === tower.id &&
      t.partType?.toLowerCase() === "toe kick",
  );
}

function formatElevationPartLabel(tower: Tower): string {
  if (tower.partType?.toLowerCase() === "toe kick") {
    const match = tower.label.match(/\d+$/);
    return match ? `TK #${match[0]}` : "Toe Kick";
  }
  const match = tower.label.match(/\d+$/);
  return match ? `#${match[0]}` : tower.label;
}

function towerBottomGap(tower: Tower): number {
  if (!isCabinet(tower)) return 0;
  return tower.doorMode === "with_doors" ? 4.5 : 2;
}

function getTowerAccessoriesLayout(tower: Tower) {
  const geom = towerElevationGeometryCm(tower);
  const T = closetStore.cabinet?.thickness ?? 0.75;
  const gapH = towerBottomGap(tower);
  const innerLeft = geom.leftCm + T;
  const innerRight = geom.leftCm + geom.widthCm - T;
  const innerWidth = geom.widthCm - T * 2;
  const innerBottom = T + gapH;
  const innerTop = geom.heightCm - T;
  const innerHeight = geom.heightCm - T * 2 - gapH;

  // Get opening rects on the current elevation wall
  const openings = elevationOpeningRectsCmForCurrentWall();

  const shelves: Array<{ x: number; y: number; w: number; h: number; isFixed?: boolean }> = [];
  const rods: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    brackets: Array<{ x: number; y: number; w: number; h: number }>;
  }> = [];
  /**
   * Clothes-hanger icons rendered below each hanging rod for CDH / CLH / CCH / CCL towers.
   * Each entry describes one hanger centred horizontally in its section.
   * Coordinates are in the same bottom-up cm space as shelves/rods.
   *   rodY   – y of the rod centre (the hook rests on this)
   *   cx     – horizontal centre of the hanger
   *   sW     – shoulder width (half-width of each arm from centre)
   *   hookR  – radius of the hook circle
   *   dropH  – vertical distance the body drops below the rod
   */
  const hangers: Array<{
    rodY: number;
    cx: number;
    sW: number;
    hookR: number;
    stemH: number;
    dropH: number;
  }> = [];
  const drawers: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    handle: { x: number; y: number; w: number; h: number };
  }> = [];
  const shoeShelves: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    guardrailY: number;
    frontY?: number;
    rearY?: number;
    slantH?: number;
    shelfH?: number;
    guardrailH?: number;
    bracketW?: number;
    bracketH?: number;
  }> = [];

  const isTwoBox = isTwoBoxCabinet(tower);
  const twoBoxHeights = isTwoBox ? getTwoBoxHeights(geom.heightCm, tower.categoryCode) : null;
  const dividerY = twoBoxHeights ? twoBoxHeights.lowerBoxHeight : 0;

  // For 2-box cabinets without shelf_set (e.g. CSS, CDH, CLH): add the fixed box divider shelf
  // CLH shows the black divider shelf line above the hanger
  const isCLH = tower.categoryCode === "CLH" || tower.categoryCode === "CCL";
  const hasShelfSet = tower.accessories.some((a) => a.type === "shelf_set");
  if ((isTwoBox && !hasShelfSet) || (!isTwoBox && isCLH)) {
    const clhDividerY = twoBoxHeights
      ? dividerY
      : getTwoBoxHeights(geom.heightCm, tower.categoryCode).lowerBoxHeight;
    const shelfY = isTwoBox ? dividerY : clhDividerY;
    const divShelfBottom = shelfY - T / 2;
    const divShelfTop = divShelfBottom + T;
    const divSegments = splitHorizontalSegments(
      innerLeft,
      innerWidth,
      divShelfBottom,
      divShelfTop,
      openings,
    );
    for (const seg of divSegments) {
      shelves.push({ x: seg.x, y: divShelfBottom, w: seg.w, h: T, isFixed: true });
    }
  }

  for (const acc of tower.accessories) {
    if (acc.type === "shelf_set") {
      const count = acc.count;
      if (count > 0) {
        if (tower.categoryCode === "CRD") {
          const splitY = tower.crdSplitHeight ?? getTwoBoxHeights(geom.heightCm).lowerBoxHeight;
          // Fixed divider shelf at the box boundary / split line
          const divShelfBottom = splitY - T / 2;
          const divShelfTop = divShelfBottom + T;
          const divSegments = splitHorizontalSegments(
            innerLeft,
            innerWidth,
            divShelfBottom,
            divShelfTop,
            openings,
          );
          for (const seg of divSegments) {
            shelves.push({ x: seg.x, y: divShelfBottom, w: seg.w, h: T, isFixed: true });
          }

          // Upper box adjustable shelves (e.g. 3 shelves for a 4-shelf CRD cabinet)
          const adjCount = count >= 4 ? count - 1 : count;
          const upperBottom = splitY + T / 2;
          const upperAvailable = Math.max(0, innerTop - upperBottom);
          if (adjCount > 0 && upperAvailable > 0) {
            const upperGap = upperAvailable / (adjCount + 1);
            for (let i = 0; i < adjCount; i++) {
              const y = upperBottom + upperGap * (i + 1);
              const shelfBottom = y - T / 2;
              const shelfTop = shelfBottom + T;
              const segments = splitHorizontalSegments(
                innerLeft,
                innerWidth,
                shelfBottom,
                shelfTop,
                openings,
              );
              for (const seg of segments) {
                shelves.push({ x: seg.x, y: shelfBottom, w: seg.w, h: T, isFixed: false });
              }
            }
          }
        } else if (isTwoBoxCabinet(tower) && count >= 4) {
          const { lowerBoxHeight } = getTwoBoxHeights(geom.heightCm);
          // 4th shelf is the fixed divider shelf placed at the boundary between boxes.
          const lowerCount = 3;
          const dividerY = lowerBoxHeight;
          const lowerAvailable = Math.max(0, (dividerY - T / 2) - innerBottom);
          const lowerGap = lowerAvailable / (lowerCount + 1);

          // 3 adjustable shelves in lower box
          for (let i = 0; i < lowerCount; i++) {
            const y = innerBottom + lowerGap * (i + 1);
            const shelfBottom = y - T / 2;
            const shelfTop = shelfBottom + T;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              shelfTop,
              openings,
            );
            for (const seg of segments) {
              shelves.push({ x: seg.x, y: shelfBottom, w: seg.w, h: T, isFixed: false });
            }
          }

          // 4th shelf: Fixed divider shelf at the box boundary
          const divShelfBottom = dividerY - T / 2;
          const divShelfTop = divShelfBottom + T;
          const divSegments = splitHorizontalSegments(
            innerLeft,
            innerWidth,
            divShelfBottom,
            divShelfTop,
            openings,
          );
          for (const seg of divSegments) {
            shelves.push({ x: seg.x, y: divShelfBottom, w: seg.w, h: T, isFixed: true });
          }

          // Remaining adjustable shelves in upper box (3 for 84/90, 4 for 96)
          const upperCount = Math.max(0, count - 1 - lowerCount);
          const upperBottom = dividerY + T / 2;
          const upperAvailable = Math.max(0, innerTop - upperBottom);
          const upperGap = upperAvailable / (upperCount + 1);

          for (let i = 0; i < upperCount; i++) {
            const y = upperBottom + upperGap * (i + 1);
            const shelfBottom = y - T / 2;
            const shelfTop = shelfBottom + T;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              shelfTop,
              openings,
            );
            for (const seg of segments) {
              shelves.push({ x: seg.x, y: shelfBottom, w: seg.w, h: T, isFixed: false });
            }
          }
        } else {
          const gap = innerHeight / (count + 1);
          for (let i = 0; i < count; i++) {
            const y = innerBottom + gap * (i + 1);
            const shelfBottom = y - T / 2;
            const shelfTop = shelfBottom + T;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              shelfTop,
              openings,
            );
            for (const seg of segments) {
              shelves.push({ x: seg.x, y: shelfBottom, w: seg.w, h: T, isFixed: false });
            }
          }
        }
      }
    } else if (acc.type === "rod") {
      // ── CDH / CCH / CLH / CCL: place rods precisely per spec ──────────────
      // CDH (Double Hanging) & CCH corner variant:
      //   Upper section: 2½" gap below top panel -> fixed shelf -> rod & 2 hangers
      //   Lower section: 2½" gap below divider shelf -> fixed shelf -> rod & 2 hangers
      // CLH (Long Hanging) & CCL: single rod with 2½" gap below top panel -> shelf -> rod & 2 hangers
      const isCDH = tower.categoryCode === "CDH" || tower.categoryCode === "CCH";
      const isCLH = tower.categoryCode === "CLH" || tower.categoryCode === "CCL";
      const rodRadius = 1.0;
      const GAP_ABOVE = 2.5; // 2½" open gap above the shelf

      if (isCDH && isTwoBox && twoBoxHeights) {
        // Map accessory to corresponding section
        let sectionTop = innerTop;
        if (acc.position === "low") {
          sectionTop = dividerY - T / 2;
        } else if (acc.position === "high" && geom.heightCm >= 93) {
          const upperShelves = getStandardUpperShelfPositions(geom.heightCm, T);
          const topShelfY = upperShelves.length >= 2 ? upperShelves[upperShelves.length - 1] : innerTop - 8.25;
          const topShelfBottom = topShelfY - T / 2;
          const topShelfTop = topShelfBottom + T;
          const topSegments = splitHorizontalSegments(
            innerLeft,
            innerWidth,
            topShelfBottom,
            topShelfTop,
            openings,
          );
          for (const seg of topSegments) {
            shelves.push({
              x: seg.x,
              y: topShelfBottom,
              w: seg.w,
              h: T,
              isFixed: false,
            });
          }
          sectionTop = topShelfBottom;
        }

        // Hanging rod placed where the black shelf line was (centered at sectionTop - GAP_ABOVE - T / 2)
        const rodCentreY = sectionTop - GAP_ABOVE - T / 2;
        const rodBottom = rodCentreY - rodRadius;
        const rodTop = rodCentreY + rodRadius;

        const rodSegments = splitHorizontalSegments(
          innerLeft,
          innerWidth,
          rodBottom,
          rodTop,
          openings,
        );
        for (const seg of rodSegments) {
          rods.push({
            x: seg.x,
            y: rodBottom,
            w: seg.w,
            h: rodRadius * 2,
            brackets: [],
          });

          // 3. Two clothes-hanger icons placed side-by-side on this rod
          const spacing = Math.min(seg.w * 0.14, 1.8);
          const sW = Math.min(seg.w * 0.28, 3.8);
          const dropH = 4.8;
          const hookR = 0.8;
          const stemH = 1.0;

          for (const dir of [-1, 1]) {
            hangers.push({
              rodY: rodCentreY,
              cx: seg.x + seg.w / 2 + dir * spacing,
              sW,
              hookR,
              stemH,
              dropH,
            });
          }
        }
      } else if (isCLH) {
        // ── CLH (Long Hanging) & CCL (Corner Long Hanging) ───────────────────
        // In 2-box: divider separates upper cubby and lower hanging section.
        // For 96" cabinet: upper shelf aligned with top shelf on left cabinet (same style and height).
        // Hanger rod placed at dividerY (74.95" for 96"), matching the red-marked shelf on left cabinet.
        const isTwoBoxCLH = isTwoBox && twoBoxHeights;
        if (isTwoBoxCLH && geom.heightCm >= 93) {
          const upperShelves = getStandardUpperShelfPositions(geom.heightCm, T);
          if (upperShelves.length >= 2) {
            const topShelfY = upperShelves[upperShelves.length - 1];
            const sBottom = topShelfY - T / 2;
            const sTop = sBottom + T;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              sBottom,
              sTop,
              openings,
            );
            for (const seg of segments) {
              shelves.push({ x: seg.x, y: sBottom, w: seg.w, h: T, isFixed: false });
            }
          }
        }

        // CLH: Fixed shelf line above the hanger (at dividerY).
        // Hanging rod placed below the fixed shelf line with GAP_ABOVE clearance.
        const clhShelfY = isTwoBoxCLH
          ? dividerY
          : getTwoBoxHeights(geom.heightCm, tower.categoryCode).lowerBoxHeight;
        const sectionTop = clhShelfY - T / 2;
        const rodCentreY = sectionTop - GAP_ABOVE - T / 2;
        const rodBottom = rodCentreY - rodRadius;
        const rodTop = rodCentreY + rodRadius;

        const rodSegments = splitHorizontalSegments(
          innerLeft,
          innerWidth,
          rodBottom,
          rodTop,
          openings,
        );
        for (const seg of rodSegments) {
          rods.push({
            x: seg.x,
            y: rodBottom,
            w: seg.w,
            h: rodRadius * 2,
            brackets: [],
          });

          // Two clothes-hanger icons placed side-by-side on this rod
          const spacing = Math.min(seg.w * 0.14, 1.8);
          const sW = Math.min(seg.w * 0.28, 3.8);
          const dropH = 4.8;
          const hookR = 0.8;
          const stemH = 1.0;

          for (const dir of [-1, 1]) {
            hangers.push({
              rodY: rodCentreY,
              cx: seg.x + seg.w / 2 + dir * spacing,
              sW,
              hookR,
              stemH,
              dropH,
            });
          }
        }
      } else {
        // ── Generic rod placement (non-CDH categories) ──────────────────────
        const positionFractions: Record<string, number> = {
          high: 0.8,
          medium: 0.5,
          low: 0.25,
        };
        const fraction = positionFractions[acc.position] ?? 0.5;
        const baseY = innerBottom + innerHeight * fraction;
        for (let r = 0; r < acc.count; r++) {
          const y = baseY - r * 40;
          const rodBottom = y - rodRadius;
          const rodTop = y + rodRadius;
          const segments = splitHorizontalSegments(
            innerLeft + 1,
            innerWidth - 2,
            rodBottom,
            rodTop,
            openings,
          );
          for (const seg of segments) {
            rods.push({
              x: seg.x,
              y: rodBottom,
              w: seg.w,
              h: rodRadius * 2,
              brackets: [
                { x: seg.x, y: y - 2, w: 1, h: 4 },
                { x: seg.x + seg.w - 1, y: y - 2, w: 1, h: 4 },
              ],
            });
          }
        }
      }
    } else if (acc.type === "drawer") {
      const count = acc.count;
      if (tower.categoryCode === "CRD") {
        const splitY = tower.crdSplitHeight ?? getTwoBoxHeights(geom.heightCm).lowerBoxHeight;
        const drawerZoneHeight = Math.max(0, (splitY - T / 2) - innerBottom);
        if (count > 0 && drawerZoneHeight > 0) {
          const gap = 0.25;
          const totalGap = gap * (count - 1);
          const singleH = Math.max(1, (drawerZoneHeight - totalGap) / count);
          for (let i = 0; i < count; i++) {
            const bottom = innerBottom + i * (singleH + gap);
            const top = bottom + singleH;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              bottom,
              top,
              openings,
            );
            for (const seg of segments) {
              drawers.push({
                x: seg.x,
                y: bottom,
                w: seg.w,
                h: singleH,
                handle: {
                  x: seg.x + seg.w * 0.3,
                  y: bottom + singleH / 2 - 0.5,
                  w: seg.w * 0.4,
                  h: 1,
                },
              });
            }
          }
        }
      } else {
        const drawerHeight = acc.drawerHeight || 20;
        const gap = 1;
        for (let i = 0; i < count; i++) {
          const bottom = innerBottom + i * (drawerHeight + gap);
          const top = bottom + drawerHeight;
          const segments = splitHorizontalSegments(
            innerLeft + 1,
            innerWidth - 2,
            bottom,
            top,
            openings,
          );
          for (const seg of segments) {
            drawers.push({
              x: seg.x,
              y: bottom,
              w: seg.w,
              h: drawerHeight,
              handle: {
                x: seg.x + seg.w * 0.3,
                y: bottom + drawerHeight / 2 - 0.5,
                w: seg.w * 0.4,
                h: 1,
              },
            });
          }
        }
      }
    } else if (acc.type === "shoe_shelf") {
      const count = acc.count;
      if (count > 0) {
        const slantH = 3.25;
        const guardrailH = 1.2;
        const bracketW = 0.5;
        const bracketH = 0.8;

        if (isTwoBox && count >= 8) {
          const shoeCount = count >= 9 ? count - 1 : count;
          const lowerCount = Math.floor(shoeCount / 2);
          const upperCount = shoeCount - lowerCount;

          // Lower box shoe shelves: evenly distributed across lower box
          const lowerTop = dividerY - T / 2;
          const lowerAvailable = Math.max(0, lowerTop - innerBottom);
          const topDropLower = Math.min(8.75, lowerAvailable * 0.23);
          const bottomClearanceLower = 2.0;
          const stepLower = (lowerAvailable - topDropLower - bottomClearanceLower) / Math.max(1, lowerCount - 1);

          for (let i = 0; i < lowerCount; i++) {
            const frontY = lowerTop - topDropLower - i * stepLower;
            const shelfBottom = frontY - T;
            const rearY = frontY + slantH;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              frontY,
              openings,
            );
            for (const seg of segments) {
              shoeShelves.push({
                x: seg.x,
                y: shelfBottom,
                w: seg.w,
                h: T,
                guardrailY: frontY,
                frontY,
                rearY,
                slantH,
                shelfH: T,
                guardrailH,
                bracketW,
                bracketH,
              });
            }
          }

          // Upper box shoe shelves: evenly distributed across upper box
          const upperBottom = dividerY + T / 2;
          const upperAvailable = Math.max(0, innerTop - upperBottom);
          const topDropUpper = Math.min(9.0, upperAvailable * 0.23);
          const bottomClearanceUpper = 2.0;
          const stepUpper = (upperAvailable - topDropUpper - bottomClearanceUpper) / Math.max(1, upperCount - 1);

          for (let i = 0; i < upperCount; i++) {
            const frontY = innerTop - topDropUpper - i * stepUpper;
            const shelfBottom = frontY - T;
            const rearY = frontY + slantH;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              frontY,
              openings,
            );
            for (const seg of segments) {
              shoeShelves.push({
                x: seg.x,
                y: shelfBottom,
                w: seg.w,
                h: T,
                guardrailY: frontY,
                frontY,
                rearY,
                slantH,
                shelfH: T,
                guardrailH,
                bracketW,
                bracketH,
              });
            }
          }
        } else {
          const gap = innerHeight / (count + 1);
          for (let i = 0; i < count; i++) {
            const frontY = innerBottom + gap * (i + 1);
            const shelfBottom = frontY - T;
            const rearY = frontY + slantH;
            const segments = splitHorizontalSegments(
              innerLeft,
              innerWidth,
              shelfBottom,
              frontY,
              openings,
            );
            for (const seg of segments) {
              shoeShelves.push({
                x: seg.x,
                y: shelfBottom,
                w: seg.w,
                h: T,
                guardrailY: frontY,
                frontY,
                rearY,
                slantH,
                shelfH: T,
                guardrailH,
                bracketW,
                bracketH,
              });
            }
          }
        }
      }
    }
  }

  return {
    geom,
    T,
    innerLeft,
    innerRight,
    innerWidth,
    innerBottom,
    innerTop,
    innerHeight,
    shelves,
    rods,
    hangers,
    drawers,
    shoeShelves,
  };
}

function startElevationTowerDrag(towerId: string, e: PointerEvent) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const tower = closetStore.towers.find((t) => t.id === towerId);
  if (!tower) return;

  selectionStore.selectTower(towerId);
  e.preventDefault();

  elevationHasDragged = false;
  elevationDragStartClientX = e.clientX;

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);
  const rect = towerElevationRect(tower);

  elevationTowerDrag.active = true;
  elevationTowerDrag.towerId = towerId;
  elevationTowerDrag.offsetX = pointerPoint.x - rect.x;
  elevationTowerDrag.startPointerX = pointerPoint.x;

  (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
  historyStore.beginBatch();
}

function stopElevationTowerDrag() {
  if (elevationTowerDrag.active) {
    historyStore.endBatch();
  }
  elevationTowerDrag.active = false;
  elevationTowerDrag.towerId = "";
  elevationTowerDrag.offsetX = 0;
  elevationTowerDrag.startPointerX = 0;
  setTimeout(() => {
    elevationHasDragged = false;
  }, 50);
}

const elevationWall = computed(() => {
  if (!elevationWallId.value) return null;
  return (
    roomStore.walls.find((wall) => wall.id === elevationWallId.value) ?? null
  );
});

function wallConnectivityForWall(wall: {
  id: string;
  position: [number, number];
  angle: number;
  length: number;
}): { startConnected: boolean; endConnected: boolean } {
  const start: [number, number] = [wall.position[0], wall.position[1]];
  const end = wallEndPoint(wall);
  const tolerance = 1;

  const pointsMatch = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;

  let startConnected = false;
  let endConnected = false;

  for (const other of roomStore.walls) {
    if (other.id === wall.id) continue;
    const otherStart: [number, number] = [other.position[0], other.position[1]];
    const otherEnd = wallEndPoint(other);

    if (
      !startConnected &&
      (pointsMatch(start, otherStart) || pointsMatch(start, otherEnd))
    ) {
      startConnected = true;
    }

    if (
      !endConnected &&
      (pointsMatch(end, otherStart) || pointsMatch(end, otherEnd))
    ) {
      endConnected = true;
    }

    if (startConnected && endConnected) break;
  }

  return { startConnected, endConnected };
}

function elevationHorizontalBoundsForWall(
  wallId: string,
  wallLengthCm: number,
): ElevationHorizontalBoundsCm {
  const minLength = Math.max(0, wallLengthCm);
  const wall = roomStore.walls.find((entry) => entry.id === wallId);
  if (!wall) {
    return {
      startMarginCm: 0,
      endMarginCm: 0,
      minLeftCm: 0,
      maxRightCm: minLength,
      usableSpanCm: minLength,
      startLabelCm: 0,
      endLabelCm: 0,
    };
  }

  // Walls are drawn on their centerlines, so the inner face of the connected
  // perpendicular wall is at wall.thickness/2 from the corner, not wall.thickness.
  const connectivity = wallConnectivityForWall(wall);
  const rawStartMargin = connectivity.startConnected
    ? Math.max(0, wall.thickness / 2)
    : 0;
  const rawEndMargin = connectivity.endConnected
    ? Math.max(0, wall.thickness / 2)
    : 0;

  // ── Adjacent tower depth check ─────────────────────────────────────────────
  // A tower on a connected adjacent wall that sits close to the shared corner
  // protrudes into the room by its depth, physically blocking that corner
  // space on the current wall. Increase the margin to reflect the full blockage.

  // Determine the threshold depth to check against (from towers on this wall)
  const currentTowersOnWall = closetStore.towers.filter(
    (t) => t.wallId === wallId,
  );
  const selectedOnWall = currentTowersOnWall.find(
    (t) => t.id === selectionStore.selectedTowerId,
  );

  const getTowerReach = (t: (typeof closetStore.towers)[number]) => {
    const isLShapeV = t.partType?.toLowerCase() === "l shape vertical";
    const isFiller = t.partType?.toLowerCase() === "filler";
    const outset =
      typeof t.outset === "number" && !isNaN(t.outset)
        ? t.outset
        : isLShapeV
          ? 20.875
          : isFiller
            ? 14.25
            : 0;
    const depth = typeof t.depth === "number" && !isNaN(t.depth) ? t.depth : 0;
    return outset + depth;
  };

  let thresholdDepth = 24;
  if (
    selectedOnWall &&
    typeof selectedOnWall.depth === "number" &&
    !isNaN(selectedOnWall.depth)
  ) {
    thresholdDepth = getTowerReach(selectedOnWall);
  } else if (currentTowersOnWall.length > 0) {
    thresholdDepth = Math.max(...currentTowersOnWall.map(getTowerReach));
  }

  const CONN_TOL = 1;
  const wallStartPt: [number, number] = [wall.position[0], wall.position[1]];
  const wallEndPt: [number, number] = wallEndPoint(wall);

  // Collect adjacent walls at start/end corners
  const startAdjacentWalls: (typeof roomStore.walls)[number][] = [];
  const endAdjacentWalls: (typeof roomStore.walls)[number][] = [];
  for (const other of roomStore.walls) {
    if (other.id === wall.id) continue;
    const oStart: [number, number] = [other.position[0], other.position[1]];
    const oEnd: [number, number] = wallEndPoint(other);
    const hit = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;
    if (hit(wallStartPt, oStart) || hit(wallStartPt, oEnd))
      startAdjacentWalls.push(other);
    if (hit(wallEndPt, oStart) || hit(wallEndPt, oEnd))
      endAdjacentWalls.push(other);
  }

  let startAdjacentDepth = 0;
  let endAdjacentDepth = 0;
  let startAdjacentHasDoors = false;
  let endAdjacentHasDoors = false;

  for (const tower of closetStore.towers) {
    const isAtStart = startAdjacentWalls.some((w) => w.id === tower.wallId);
    const isAtEnd = endAdjacentWalls.some((w) => w.id === tower.wallId);
    if (!isAtStart && !isAtEnd) continue;

    const adjWall = roomStore.walls.find((w) => w.id === tower.wallId);
    if (!adjWall) continue;

    const otherPos = tower.positionAlongWall ?? 0.5;
    const otherCenterCm = otherPos * adjWall.length;
    const otherHalfW = tower.width / 2;
    const otherLeft = otherCenterCm - otherHalfW;
    const otherRight = otherCenterCm + otherHalfW;

    const oStart: [number, number] = [adjWall.position[0], adjWall.position[1]];
    const oEnd: [number, number] = wallEndPoint(adjWall);
    const hit = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= CONN_TOL;

    if (isAtStart) {
      let distFromCorner = Infinity;
      if (hit(wallStartPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallStartPt, oEnd)) {
        distFromCorner = Math.max(0, adjWall.length - otherRight);
      }
      const adjWallHalfThickness =
        typeof adjWall.thickness === "number" && adjWall.thickness > 0
          ? adjWall.thickness / 2
          : 0;
      let startMargin = 0,
        endMargin = 0;
      for (const w of roomStore.walls) {
        if (w.id === adjWall.id) continue;
        const wStart: [number, number] = [w.position[0], w.position[1]];
        const wEnd: [number, number] = [
          w.position[0] + Math.cos(w.angle) * w.length,
          w.position[1] + Math.sin(w.angle) * w.length,
        ];
        if (hit(oStart, wStart) || hit(oStart, wEnd))
          startMargin = adjWallHalfThickness;
        if (hit(oEnd, wStart) || hit(oEnd, wEnd))
          endMargin = adjWallHalfThickness;
      }
      const totalWidth = closetStore.towers
        .filter((t) => t.wallId === adjWall.id)
        .reduce(
          (sum, t) => sum + (typeof t.width === "number" ? t.width : 0),
          0,
        );
      const physUsable = Math.max(0, adjWall.length - startMargin - endMargin);
      const physGap = Math.max(0, physUsable - totalWidth);
      const nomGap = Math.max(0, adjWall.length - totalWidth);
      const gapScale = physGap > 0.1 ? nomGap / physGap : 1;

      let uiClearance =
        Math.max(
          0,
          distFromCorner - (hit(wallStartPt, oStart) ? startMargin : endMargin),
        ) * gapScale;
      // Tower is close enough to the corner to protrude into our wall's space
      if (distFromCorner < thresholdDepth - 0.0001) {
        const isOtherLShapeV = tower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = tower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof tower.outset === "number" && !isNaN(tower.outset)
            ? tower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const isOtherCorner =
          tower.isCorner ||
          tower.cornerPosition === "left" ||
          tower.cornerPosition === "right" ||
          tower.cornerOrientation === "left" ||
          tower.cornerOrientation === "right" ||
          tower.categoryCode === "CCS" ||
          tower.categoryCode === "CCH" ||
          tower.categoryCode === "CCL";
        const otherDepth =
          typeof tower.depth === "number" && !isNaN(tower.depth) ? tower.depth : 0;
        const bridgeW =
          isOtherCorner
            ? typeof tower.cornerBridgeWidth === "number" && tower.cornerBridgeWidth > 0
              ? tower.cornerBridgeWidth
              : Math.max(0, 23 - otherDepth)
            : 0;
        const totalAdjDepth =
          otherDepth +
          bridgeW +
          otherOutset;
        startAdjacentDepth = Math.max(startAdjacentDepth, totalAdjDepth);
        if (
          tower.doorMode === "with_doors" &&
          (!tower.partType || tower.partType.toLowerCase() === "cabinet")
        ) {
          startAdjacentHasDoors = true;
        }
      }
    }

    if (isAtEnd) {
      let distFromCorner = Infinity;
      if (hit(wallEndPt, oStart)) {
        distFromCorner = Math.max(0, otherLeft);
      } else if (hit(wallEndPt, oEnd)) {
        distFromCorner = Math.max(0, adjWall.length - otherRight);
      }
      const adjWallHalfThickness =
        typeof adjWall.thickness === "number" && adjWall.thickness > 0
          ? adjWall.thickness / 2
          : 0;
      let startMargin = 0,
        endMargin = 0;
      for (const w of roomStore.walls) {
        if (w.id === adjWall.id) continue;
        const wStart: [number, number] = [w.position[0], w.position[1]];
        const wEnd: [number, number] = [
          w.position[0] + Math.cos(w.angle) * w.length,
          w.position[1] + Math.sin(w.angle) * w.length,
        ];
        if (hit(oStart, wStart) || hit(oStart, wEnd))
          startMargin = adjWallHalfThickness;
        if (hit(oEnd, wStart) || hit(oEnd, wEnd))
          endMargin = adjWallHalfThickness;
      }
      const totalWidth = closetStore.towers
        .filter((t) => t.wallId === adjWall.id)
        .reduce(
          (sum, t) => sum + (typeof t.width === "number" ? t.width : 0),
          0,
        );
      const physUsable = Math.max(0, adjWall.length - startMargin - endMargin);
      const physGap = Math.max(0, physUsable - totalWidth);
      const nomGap = Math.max(0, adjWall.length - totalWidth);
      const gapScale = physGap > 0.1 ? nomGap / physGap : 1;

      let uiClearance =
        Math.max(
          0,
          distFromCorner - (hit(wallEndPt, oStart) ? startMargin : endMargin),
        ) * gapScale;
      if (distFromCorner < thresholdDepth - 0.0001) {
        const isOtherLShapeV = tower.partType?.toLowerCase() === "l shape vertical";
        const isOtherFiller = tower.partType?.toLowerCase() === "filler";
        const otherOutset =
          typeof tower.outset === "number" && !isNaN(tower.outset)
            ? tower.outset
            : isOtherLShapeV
              ? 20.875
              : isOtherFiller
                ? 14.25
                : 0;
        const isOtherCorner =
          tower.isCorner ||
          tower.cornerPosition === "left" ||
          tower.cornerPosition === "right" ||
          tower.cornerOrientation === "left" ||
          tower.cornerOrientation === "right" ||
          tower.categoryCode === "CCS" ||
          tower.categoryCode === "CCH" ||
          tower.categoryCode === "CCL";
        const otherDepth =
          typeof tower.depth === "number" && !isNaN(tower.depth) ? tower.depth : 0;
        const bridgeW =
          isOtherCorner
            ? typeof tower.cornerBridgeWidth === "number" && tower.cornerBridgeWidth > 0
              ? tower.cornerBridgeWidth
              : Math.max(0, 23 - otherDepth)
            : 0;
        const totalAdjDepth =
          otherDepth +
          bridgeW +
          otherOutset;
        endAdjacentDepth = Math.max(endAdjacentDepth, totalAdjDepth);
        if (
          tower.doorMode === "with_doors" &&
          (!tower.partType || tower.partType.toLowerCase() === "cabinet")
        ) {
          endAdjacentHasDoors = true;
        }
      }
    }
  }

  // When an adjacent tower blocks the corner, the effective margin is the
  // adjacent tower depth plus the wall half-thickness margin (for physical constraints).
  // We provide the raw adjDepth as startLabelCm for user-facing UI.
  const effectiveStartMargin = Math.min(
    minLength,
    startAdjacentDepth > 0
      ? startAdjacentDepth + rawStartMargin
      : rawStartMargin,
  );
  const effectiveEndMargin = Math.min(
    minLength,
    endAdjacentDepth > 0 ? endAdjacentDepth + rawEndMargin : rawEndMargin,
  );

  const isCornerClearancePart =
    selectedOnWall?.partType?.toLowerCase() === "l shape vertical" ||
    selectedOnWall?.partType?.toLowerCase() === "panel" ||
    selectedOnWall?.partType?.toLowerCase() === "filler";
  const startCornerClearance =
    startAdjacentDepth > 0 && isCornerClearancePart && startAdjacentHasDoors
      ? 0.875
      : 0;
  const endCornerClearance =
    endAdjacentDepth > 0 && isCornerClearancePart && endAdjacentHasDoors
      ? 0.875
      : 0;

  const minLeftCm = startAdjacentDepth + startCornerClearance;
  const maxRightCm = Math.max(
    minLeftCm,
    minLength - (endAdjacentDepth + endCornerClearance),
  );

  return {
    startMarginCm: rawStartMargin,
    endMarginCm: rawEndMargin,
    minLeftCm,
    maxRightCm,
    usableSpanCm: Math.max(0, maxRightCm - minLeftCm),
    startLabelCm: startAdjacentDepth,
    endLabelCm: endAdjacentDepth,
  };
}

function clampElevationLeftCm(
  leftCm: number,
  widthCm: number,
  bounds: ElevationHorizontalBoundsCm,
): number {
  const minLeft =
    typeof bounds.minLeftCm === "number" && !isNaN(bounds.minLeftCm)
      ? bounds.minLeftCm
      : 0;
  const maxRight =
    typeof bounds.maxRightCm === "number" && !isNaN(bounds.maxRightCm)
      ? bounds.maxRightCm
      : 100;
  const maxLeft = Math.max(minLeft, maxRight - widthCm);
  return Math.max(minLeft, Math.min(maxLeft, leftCm));
}

const elevationWallConnectivity = computed(() => {
  const wall = elevationWall.value;
  if (!wall) {
    return { startConnected: false, endConnected: false };
  }

  return wallConnectivityForWall(wall);
});

const elevationHorizontalBounds = computed(() => {
  const wall = elevationWall.value;
  if (!wall) {
    return {
      startMarginCm: 0,
      endMarginCm: 0,
      minLeftCm: 0,
      maxRightCm: 0,
      usableSpanCm: 0,
      startLabelCm: 0,
      endLabelCm: 0,
    } as ElevationHorizontalBoundsCm;
  }
  return elevationHorizontalBoundsForWall(wall.id, wall.length);
});

const elevationConnectedBandWidthsPx = computed(() => ({
  start:
    elevationHorizontalBounds.value.startMarginCm * elevationLayout.value.scale,
  end:
    elevationHorizontalBounds.value.endMarginCm * elevationLayout.value.scale,
}));

const elevationItems = computed(() => {
  if (!elevationWallId.value) return [] as PlacedItem[];
  return roomStore.items.filter(
    (item) => item.wallId === elevationWallId.value && isDoorOrWindowItem(item),
  );
});

const elevationLayout = computed(() => {
  const roomHeightCm = Math.max(1, roomStore.height);
  const wallLengthCm = Math.max(1, elevationWall.value?.length ?? 1);
  const paddingX = 56;
  const paddingY = 42;
  const innerWidth = Math.max(1, ELEVATION_VIEW_WIDTH - paddingX * 2);
  const innerHeight = Math.max(1, ELEVATION_VIEW_HEIGHT - paddingY * 2);
  const scale = Math.min(innerWidth / wallLengthCm, innerHeight / roomHeightCm);
  const wallWidthPx = wallLengthCm * scale;
  const wallHeightPx = roomHeightCm * scale;

  return {
    scale,
    roomHeightCm,
    wallLengthCm,
    wallX: (ELEVATION_VIEW_WIDTH - wallWidthPx) / 2,
    wallY: (ELEVATION_VIEW_HEIGHT - wallHeightPx) / 2,
    wallWidthPx,
    wallHeightPx,
  };
});

const elevationClosetBlocks = computed(() => {
  if (!elevationWallId.value) return [] as ElevationClosetBlock[];
  return elevationClosetBlocksByWall[elevationWallId.value] ?? [];
});

const selectedElevationCloset = computed(() => {
  if (!selectedElevationClosetId.value) return null;
  return (
    elevationClosetBlocks.value.find(
      (block) => block.id === selectedElevationClosetId.value,
    ) ?? null
  );
});

const elevationOrderMetrics = computed(() => {
  const wall = elevationWall.value;
  if (!wall || elevationClosetBlocks.value.length === 0) return null;

  const active =
    selectedElevationCloset.value ?? elevationClosetBlocks.value[0] ?? null;
  if (!active) return null;

  const activeRect: ElevationRectCm = {
    leftCm: active.leftCm,
    rightCm: active.leftCm + active.widthCm,
    bottomCm: active.bottomCm,
    topCm: active.bottomCm + active.heightCm,
  };

  let nearestOpeningGapCm: number | null = null;
  for (const opening of elevationOpeningRectsCmForCurrentWall()) {
    const gap =
      opening.rightCm <= activeRect.leftCm
        ? activeRect.leftCm - opening.rightCm
        : opening.leftCm >= activeRect.rightCm
          ? opening.leftCm - activeRect.rightCm
          : 0;
    if (nearestOpeningGapCm === null || gap < nearestOpeningGapCm) {
      nearestOpeningGapCm = gap;
    }
  }

  const topClearanceCm = Math.max(0, roomStore.height - activeRect.topCm);
  const horizontalBounds = elevationHorizontalBounds.value;
  const leftGapCm = Math.max(0, activeRect.leftCm - horizontalBounds.minLeftCm);
  const rightGapCm = Math.max(
    0,
    horizontalBounds.maxRightCm - activeRect.rightCm,
  );
  const orderedUnits = [...elevationClosetBlocks.value].sort(
    (a, b) => a.leftCm - b.leftCm,
  );

  return {
    leftGapCm,
    rightGapCm,
    nearestOpeningGapCm,
    totalWidthCm: orderedUnits.reduce((sum, block) => sum + block.widthCm, 0),
    unitWidthsCm: orderedUnits.map((block) => block.widthCm),
    topClearanceCm,
    bottomCm: Math.max(0, active.bottomCm),
  };
});

const elevationOpeningMetrics = computed(() => {
  const wall = elevationWall.value;
  if (!wall || elevationItems.value.length === 0) return null;

  const activeOpening =
    elevationItems.value.find((item) => item.id === selectedItemId.value) ??
    elevationItems.value[0] ??
    null;
  if (!activeOpening) return null;

  const horizontalBounds = elevationHorizontalBounds.value;
  const geometry = elevationItemGeometryCm(activeOpening);
  const leftGapCm = Math.max(0, geometry.leftCm - horizontalBounds.minLeftCm);
  const rightGapCm = Math.max(
    0,
    horizontalBounds.maxRightCm - (geometry.leftCm + geometry.widthCm),
  );
  const topClearanceCm = Math.max(
    0,
    roomStore.height - (geometry.elevationCm + geometry.heightCm),
  );

  return {
    label: itemLabel(activeOpening.type),
    widthCm: geometry.widthCm,
    heightCm: geometry.heightCm,
    leftGapCm,
    rightGapCm,
    topClearanceCm,
    bottomCm: geometry.elevationCm,
  };
});

const elevationWallContextMetrics = computed(() => {
  const wall = elevationWall.value;
  if (!wall) return null;

  const horizontalBounds = elevationHorizontalBounds.value;
  const openingCount = elevationItems.value.length;
  const closetCount = elevationClosetBlocks.value.length;

  const startZone = adjacentTowerBlockedZones.value.find(z => z.side === 'start');
  const endZone = adjacentTowerBlockedZones.value.find(z => z.side === 'end');

  return {
    wallLengthCm: wall.length,
    usableWidthCm: horizontalBounds.usableSpanCm,
    blockedLeftCm: horizontalBounds.startLabelCm,
    blockedLeftHeightCm: startZone ? startZone.bottomCm + startZone.heightCm : 0,
    blockedRightCm: horizontalBounds.endLabelCm,
    blockedRightHeightCm: endZone ? endZone.bottomCm + endZone.heightCm : 0,
    openingCount,
    closetCount,
  };
});

type ElevationItemRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type ElevationItemGeometryCm = {
  leftCm: number;
  elevationCm: number;
  widthCm: number;
  heightCm: number;
};

function elevationItemGeometryCm(
  item: Pick<
    PlacedItem,
    "type" | "width" | "height" | "leftPosition" | "elevation"
  >,
): ElevationItemGeometryCm {
  const layout = elevationLayout.value;
  const horizontalBounds = elevationHorizontalBounds.value;

  const itemWidth =
    typeof item.width === "number" && !isNaN(item.width) ? item.width : 0;
  const itemHeight =
    typeof item.height === "number" && !isNaN(item.height) ? item.height : 0;
  const itemLeftPosition =
    typeof item.leftPosition === "number" && !isNaN(item.leftPosition)
      ? item.leftPosition
      : 0;

  const defaultElevation = item.type === "window" ? 42 : 0;
  const itemElevation =
    typeof item.elevation === "number" && !isNaN(item.elevation)
      ? item.elevation
      : defaultElevation;

  const widthCm = Math.max(1, itemWidth);
  const heightCm = Math.max(1, itemHeight);

  const leftCm = clampElevationLeftCm(
    Math.max(0, itemLeftPosition),
    widthCm,
    horizontalBounds,
  );

  const maxElevationCm = Math.max(0, layout.roomHeightCm - heightCm);
  const elevationCm = Math.max(
    0,
    Math.min(maxElevationCm, Math.max(0, itemElevation)),
  );

  return {
    leftCm,
    elevationCm,
    widthCm,
    heightCm,
  };
}

function elevationItemRect(
  item: Pick<
    PlacedItem,
    "type" | "width" | "height" | "leftPosition" | "elevation"
  >,
): ElevationItemRect {
  const layout = elevationLayout.value;
  const geometry = elevationItemGeometryCm(item);

  return {
    x: layout.wallX + geometry.leftCm * layout.scale,
    y:
      layout.wallY +
      (layout.roomHeightCm - (geometry.elevationCm + geometry.heightCm)) *
        layout.scale,
    width: geometry.widthCm * layout.scale,
    height: geometry.heightCm * layout.scale,
  };
}

function elevationOpeningRectCm(
  item: Pick<
    PlacedItem,
    "id" | "type" | "width" | "height" | "leftPosition" | "elevation"
  >,
  wallLengthCm: number,
  roomHeightCm: number,
  horizontalBounds?: ElevationHorizontalBoundsCm,
): ElevationRectCm {
  const bounds =
    horizontalBounds ??
    ({
      startMarginCm: 0,
      endMarginCm: 0,
      minLeftCm: 0,
      maxRightCm: Math.max(0, wallLengthCm),
      usableSpanCm: Math.max(0, wallLengthCm),
    } as ElevationHorizontalBoundsCm);

  const itemWidth =
    typeof item.width === "number" && !isNaN(item.width) ? item.width : 0;
  const itemHeight =
    typeof item.height === "number" && !isNaN(item.height) ? item.height : 0;
  const itemLeftPosition =
    typeof item.leftPosition === "number" && !isNaN(item.leftPosition)
      ? item.leftPosition
      : 0;

  const defaultElevation = item.type === "window" ? 42 : 0;
  const itemElevation =
    typeof item.elevation === "number" && !isNaN(item.elevation)
      ? item.elevation
      : defaultElevation;

  const widthCm = Math.max(1, itemWidth);
  const heightCm = Math.max(1, itemHeight);
  const leftCm = clampElevationLeftCm(
    Math.max(0, itemLeftPosition),
    widthCm,
    bounds,
  );
  const bottomCm = Math.max(
    0,
    Math.min(
      Math.max(0, roomHeightCm - heightCm),
      Math.max(0, itemElevation),
    ),
  );

  return {
    leftCm,
    rightCm: leftCm + widthCm,
    bottomCm,
    topCm: bottomCm + heightCm,
  };
}

function elevationOpeningRectsCmForCurrentWall(): ElevationRectCm[] {
  const wall = elevationWall.value;
  if (!wall) return [];
  const horizontalBounds = elevationHorizontalBounds.value;
  return elevationItems.value.map((item) =>
    elevationOpeningRectCm(
      item,
      wall.length,
      roomStore.height,
      horizontalBounds,
    ),
  );
}

function elevationClosetRectCm(block: ElevationClosetBlock): ElevationRectCm {
  return {
    leftCm: block.leftCm,
    rightCm: block.leftCm + block.widthCm,
    bottomCm: block.bottomCm,
    topCm: block.bottomCm + block.heightCm,
  };
}

function elevationClosetRect(block: ElevationClosetBlock): ElevationItemRect {
  const layout = elevationLayout.value;
  return {
    x: layout.wallX + block.leftCm * layout.scale,
    y:
      layout.wallY +
      (layout.roomHeightCm - (block.bottomCm + block.heightCm)) * layout.scale,
    width: block.widthCm * layout.scale,
    height: block.heightCm * layout.scale,
  };
}

function rectsOverlapCm(a: ElevationRectCm, b: ElevationRectCm): boolean {
  return (
    a.leftCm < b.rightCm &&
    a.rightCm > b.leftCm &&
    a.bottomCm < b.topCm &&
    a.topCm > b.bottomCm
  );
}

function isClosetPlacementValid(
  wallId: string,
  candidate: ElevationClosetBlock,
  options?: { excludeId?: string },
): boolean {
  const wall = roomStore.walls.find((entry) => entry.id === wallId);
  if (!wall) return false;
  const horizontalBounds = elevationHorizontalBoundsForWall(
    wallId,
    wall.length,
  );

  if (candidate.widthCm < 1 || candidate.heightCm < 1) return false;
  if (horizontalBounds.usableSpanCm <= ELEVATION_BOUNDS_EPSILON_CM)
    return false;
  if (
    candidate.leftCm <
    horizontalBounds.minLeftCm - ELEVATION_BOUNDS_EPSILON_CM
  )
    return false;
  if (candidate.bottomCm < 0) return false;
  if (
    candidate.leftCm + candidate.widthCm >
    horizontalBounds.maxRightCm + ELEVATION_BOUNDS_EPSILON_CM
  ) {
    return false;
  }
  if (candidate.bottomCm + candidate.heightCm > roomStore.height) return false;

  const candidateRect = elevationClosetRectCm(candidate);

  for (const opening of roomStore.items) {
    if (opening.wallId !== wallId || !isDoorOrWindowItem(opening)) continue;
    const openingRect = elevationOpeningRectCm(
      opening,
      wall.length,
      roomStore.height,
      horizontalBounds,
    );
    if (rectsOverlapCm(candidateRect, openingRect)) return false;
  }

  const wallClosets = elevationClosetBlocksByWall[wallId] ?? [];
  for (const block of wallClosets) {
    if (options?.excludeId && block.id === options.excludeId) continue;
    if (rectsOverlapCm(candidateRect, elevationClosetRectCm(block)))
      return false;
  }

  return true;
}

function setWallClosetBlocks(wallId: string, blocks: ElevationClosetBlock[]) {
  elevationClosetBlocksByWall[wallId] = blocks;
}

function updateWallClosetBlock(
  wallId: string,
  closetId: string,
  updater: (current: ElevationClosetBlock) => ElevationClosetBlock,
) {
  const blocks = elevationClosetBlocksByWall[wallId] ?? [];
  const nextBlocks = blocks.map((block) =>
    block.id === closetId ? updater(block) : block,
  );
  setWallClosetBlocks(wallId, nextBlocks);
}

function formatPositionInches(value: number): string {
  return `${Math.round(value * 10) / 10}`;
}

function findFirstValidClosetLeftCm(
  wallId: string,
  widthCm: number,
  heightCm: number,
  bottomCm: number,
): number | null {
  const wall = roomStore.walls.find((entry) => entry.id === wallId);
  if (!wall) return null;
  const horizontalBounds = elevationHorizontalBoundsForWall(
    wallId,
    wall.length,
  );
  if (widthCm > horizontalBounds.usableSpanCm + ELEVATION_BOUNDS_EPSILON_CM)
    return null;

  const minLeft = Math.ceil(horizontalBounds.minLeftCm);
  const maxLeft = Math.floor(horizontalBounds.maxRightCm - widthCm);
  for (let left = minLeft; left <= maxLeft; left += 1) {
    if (
      isClosetPlacementValid(wallId, {
        id: "candidate",
        leftCm: left,
        bottomCm,
        widthCm,
        heightCm,
      })
    ) {
      return left;
    }
  }
  return null;
}

function addElevationClosetBlockForSelectedWall() {
  const wall = selectedWall.value;
  if (!wall) return;

  const existing = elevationClosetBlocksByWall[wall.id] ?? [];
  if (existing.length >= MAX_ELEVATION_CLOSETS_PER_WALL) return;

  const widthCm = Math.max(
    30,
    Math.min(wall.length, closetStore.cabinet.width),
  );
  const heightCm = Math.max(
    60,
    Math.min(roomStore.height, closetStore.cabinet.height),
  );
  const bottomCm = 0;
  const leftCm = findFirstValidClosetLeftCm(
    wall.id,
    widthCm,
    heightCm,
    bottomCm,
  );
  if (leftCm === null) return;

  const next: ElevationClosetBlock = {
    id: `elevation-closet-${elevationClosetIdCounter.value++}`,
    leftCm,
    bottomCm,
    widthCm,
    heightCm,
  };

  setWallClosetBlocks(wall.id, [...existing, next]);
  selectedElevationClosetId.value = next.id;
}

function removeSelectedElevationClosetForSelectedWall() {
  const wall = selectedWall.value;
  const selectedId = selectedElevationClosetId.value;
  if (!wall || !selectedId) return;

  const existing = elevationClosetBlocksByWall[wall.id] ?? [];
  const next = existing.filter((block) => block.id !== selectedId);
  setWallClosetBlocks(wall.id, next);
  selectedElevationClosetId.value = next[0]?.id ?? null;
}

function openElevationForSelectedWall() {
  if (!selectedWall.value) return;
  elevationWallId.value = selectedWall.value.id;

  if (!elevationClosetBlocksByWall[selectedWall.value.id]) {
    elevationClosetBlocksByWall[selectedWall.value.id] = [];
  }

  if (!selectedElevationClosetId.value) {
    selectedElevationClosetId.value =
      elevationClosetBlocksByWall[selectedWall.value.id]?.[0]?.id ?? null;
  }

  showElevationOverlay.value = true;
}

function stopElevationItemDrag() {
  elevationDrag.active = false;
  elevationDrag.itemId = "";
  elevationDrag.mode = "move";
  elevationDrag.offsetX = 0;
  elevationDrag.offsetY = 0;
  elevationDrag.startWidthCm = 0;
  elevationDrag.startHeightCm = 0;
  elevationDrag.startLeftCm = 0;
  elevationDrag.startElevationCm = 0;
  elevationDrag.startPointerX = 0;
  elevationDrag.startPointerY = 0;
}

function stopElevationClosetDrag() {
  elevationClosetDrag.active = false;
  elevationClosetDrag.closetId = "";
  elevationClosetDrag.mode = "move";
  elevationClosetDrag.offsetX = 0;
  elevationClosetDrag.offsetY = 0;
  elevationClosetDrag.startLeftCm = 0;
  elevationClosetDrag.startBottomCm = 0;
  elevationClosetDrag.startWidthCm = 0;
  elevationClosetDrag.startHeightCm = 0;
  elevationClosetDrag.startPointerX = 0;
  elevationClosetDrag.startPointerY = 0;
}

function closeElevationOverlay() {
  showElevationOverlay.value = false;
  elevationWallId.value = null;
  stopElevationItemDrag();
  stopElevationClosetDrag();
  stopElevationTowerDrag();
  if (props.elevationOnly) emit("close");
}

const elevationWallIndex = computed(() => {
  return roomStore.walls.findIndex((w) => w.id === elevationWallId.value);
});

const hasPrevElevationWall = computed(() => {
  if (elevationWallIndex.value === -1) return false;
  if (roomStore.roomIsClosed && roomStore.walls.length > 1) return true;
  return elevationWallIndex.value > 0;
});

const hasNextElevationWall = computed(() => {
  if (elevationWallIndex.value === -1) return false;
  if (roomStore.roomIsClosed && roomStore.walls.length > 1) return true;
  return elevationWallIndex.value < roomStore.walls.length - 1;
});

function goPrevElevationWall() {
  if (!hasPrevElevationWall.value) return;
  let prevIndex = elevationWallIndex.value - 1;
  if (prevIndex < 0 && roomStore.roomIsClosed) {
    prevIndex = roomStore.walls.length - 1;
  }
  const prevWall = roomStore.walls[prevIndex];
  if (prevWall) {
    elevationWallId.value = prevWall.id;
  }
}

function goNextElevationWall() {
  if (!hasNextElevationWall.value) return;
  let nextIndex = elevationWallIndex.value + 1;
  if (nextIndex >= roomStore.walls.length && roomStore.roomIsClosed) {
    nextIndex = 0;
  }
  const nextWall = roomStore.walls[nextIndex];
  if (nextWall) {
    elevationWallId.value = nextWall.id;
  }
}

function selectElevationItem(itemId: string, e: MouseEvent | PointerEvent) {
  e.stopPropagation();
  selectedItemId.value = itemId;
}

function startElevationItemDrag(itemId: string, e: PointerEvent) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const item = elevationItems.value.find((entry) => entry.id === itemId);
  if (!item) return;

  selectElevationItem(itemId, e);
  e.preventDefault();

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);
  const rect = elevationItemRect(item);
  const geometry = elevationItemGeometryCm(item);

  elevationDrag.active = true;
  elevationDrag.itemId = itemId;
  elevationDrag.mode = "move";
  elevationDrag.offsetX = pointerPoint.x - rect.x;
  elevationDrag.offsetY = pointerPoint.y - rect.y;
  elevationDrag.startWidthCm = geometry.widthCm;
  elevationDrag.startHeightCm = geometry.heightCm;
  elevationDrag.startLeftCm = geometry.leftCm;
  elevationDrag.startElevationCm = geometry.elevationCm;
  elevationDrag.startPointerX = pointerPoint.x;
  elevationDrag.startPointerY = pointerPoint.y;

  (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
}

function startElevationItemResize(
  itemId: string,
  mode: "resize-width" | "resize-height" | "resize-both",
  e: PointerEvent,
) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const item = elevationItems.value.find((entry) => entry.id === itemId);
  if (!item) return;

  selectElevationItem(itemId, e);
  e.preventDefault();

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);
  const geometry = elevationItemGeometryCm(item);

  elevationDrag.active = true;
  elevationDrag.itemId = itemId;
  elevationDrag.mode = mode;
  elevationDrag.startWidthCm = geometry.widthCm;
  elevationDrag.startHeightCm = geometry.heightCm;
  elevationDrag.startLeftCm = geometry.leftCm;
  elevationDrag.startElevationCm = geometry.elevationCm;
  elevationDrag.startPointerX = pointerPoint.x;
  elevationDrag.startPointerY = pointerPoint.y;

  (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
}

function selectElevationCloset(closetId: string, e: MouseEvent | PointerEvent) {
  e.stopPropagation();
  selectedElevationClosetId.value = closetId;
}

function startElevationClosetDrag(closetId: string, e: PointerEvent) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const block = elevationClosetBlocks.value.find(
    (entry) => entry.id === closetId,
  );
  if (!block) return;

  selectElevationCloset(closetId, e);
  e.preventDefault();

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);
  const rect = elevationClosetRect(block);

  elevationClosetDrag.active = true;
  elevationClosetDrag.closetId = closetId;
  elevationClosetDrag.mode = "move";
  elevationClosetDrag.offsetX = pointerPoint.x - rect.x;
  elevationClosetDrag.offsetY = pointerPoint.y - rect.y;
  elevationClosetDrag.startLeftCm = block.leftCm;
  elevationClosetDrag.startBottomCm = block.bottomCm;
  elevationClosetDrag.startWidthCm = block.widthCm;
  elevationClosetDrag.startHeightCm = block.heightCm;
  elevationClosetDrag.startPointerX = pointerPoint.x;
  elevationClosetDrag.startPointerY = pointerPoint.y;

  (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
}

function startElevationClosetResize(
  closetId: string,
  mode: "resize-width" | "resize-height" | "resize-both",
  e: PointerEvent,
) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const block = elevationClosetBlocks.value.find(
    (entry) => entry.id === closetId,
  );
  if (!block) return;

  selectElevationCloset(closetId, e);
  e.preventDefault();

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);

  elevationClosetDrag.active = true;
  elevationClosetDrag.closetId = closetId;
  elevationClosetDrag.mode = mode;
  elevationClosetDrag.startLeftCm = block.leftCm;
  elevationClosetDrag.startBottomCm = block.bottomCm;
  elevationClosetDrag.startWidthCm = block.widthCm;
  elevationClosetDrag.startHeightCm = block.heightCm;
  elevationClosetDrag.startPointerX = pointerPoint.x;
  elevationClosetDrag.startPointerY = pointerPoint.y;

  (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
}

function clampTowerCenter(towerId: string, targetCenterCm: number): number {
  const wall = elevationWall.value;
  if (!wall) return targetCenterCm;
  const tower = closetStore.towers.find((t) => t.id === towerId);
  if (!tower) return targetCenterCm;

  const widthCm = Number(tower.width) || 0;
  const heightCm = Number(tower.height) || 0;
  const towerElevationCm =
    typeof tower.elevation === "number" && !isNaN(tower.elevation)
      ? Math.max(0, tower.elevation)
      : 0;
  const towerTopCm = towerElevationCm + heightCm;
  const bounds = elevationHorizontalBounds.value;
  // Initial allowed range for the tower center
  const minLeft = bounds.minLeftCm;
  const maxRight = bounds.maxRightCm;

  const minCenter = minLeft + widthCm / 2;
  const maxCenter = Math.max(minCenter, maxRight - widthCm / 2);
  let clampedCenter = Math.max(minCenter, Math.min(maxCenter, targetCenterCm));

  // Get all vertically overlapping openings
  const openings = elevationOpeningRectsCmForCurrentWall();
  const forbiddenIntervals: Array<{ min: number; max: number }> = [];

  for (const op of openings) {
    // Check if opening vertically overlaps with the tower [towerElevationCm, towerTopCm]
    const verticalOverlap =
      op.bottomCm < towerTopCm && op.topCm > towerElevationCm;
    if (verticalOverlap) {
      // Forbidden range for tower center
      forbiddenIntervals.push({
        min: op.leftCm - widthCm / 2,
        max: op.rightCm + widthCm / 2,
      });
    }
  }

  // Add cross-section zones (blocked by adjacent-wall towers) to forbidden intervals.
  // A 'start' zone blocks [0, depthCm] of the wall; the tower center must stay
  // above depthCm + halfW so the tower's left edge clears the blocked strip.
  // An 'end' zone blocks [wallLength - depthCm, wallLength]; the tower center
  // must stay below wallLength - depthCm - halfW.
  const halfW = widthCm / 2;
  for (const zone of adjacentTowerBlockedZones.value) {
    if (zone.side === "start") {
      forbiddenIntervals.push({
        min: -Infinity,
        max: zone.depthCm + halfW,
      });
    } else {
      forbiddenIntervals.push({
        min: wall.length - zone.depthCm - halfW,
        max: Infinity,
      });
    }
  }

  // Add other towers on the same wall to forbidden intervals
  const otherTowers = closetStore.towers.filter(
    (t) => t.wallId === wall.id && t.id !== towerId,
  );
  for (const other of otherTowers) {
    const isToeKick = tower.partType?.toLowerCase() === 'toe kick';
    const isOtherToeKick = other.partType?.toLowerCase() === 'toe kick';
    const isCustom = isToeKick || tower.partType?.toLowerCase() === 'l shape horizontal' || tower.partType?.toLowerCase() === 'filler';
    const isOtherCustom = isOtherToeKick || other.partType?.toLowerCase() === 'l shape horizontal' || other.partType?.toLowerCase() === 'filler';

    if (!isCustom && !isOtherCustom) {
      if (other.id === tower.attachedToTowerId || tower.id === other.attachedToTowerId) continue;
      if (tower.attachedToTowerId && tower.attachedToTowerId === other.attachedToTowerId) continue;
    }

    const otherWidth = Number(other.width) || 0;
    const otherHeight = Number(other.height) || 0;
    const otherPos =
      typeof other.positionAlongWall === "number" &&
      !isNaN(other.positionAlongWall)
        ? other.positionAlongWall
        : 0.5;
    const otherCenterCm = otherPos * wall.length;
    const otherLeft = otherCenterCm - otherWidth / 2;
    const otherRight = otherCenterCm + otherWidth / 2;

    const otherElevationCm =
      typeof other.elevation === "number" && !isNaN(other.elevation)
        ? Math.max(0, other.elevation)
        : 0;
    const otherTopCm = otherElevationCm + otherHeight;

    if (isToeKick !== isOtherToeKick) continue;
    const verticalOverlap = otherElevationCm < towerTopCm && otherTopCm > towerElevationCm;
    if (verticalOverlap) {
      forbiddenIntervals.push({
        min: otherLeft - widthCm / 2,
        max: otherRight + widthCm / 2,
      });
    }
  }

  // Sort and merge intervals to handle overlaps cleanly
  forbiddenIntervals.sort((a, b) => a.min - b.min);
  const mergedIntervals: Array<{ min: number; max: number }> = [];
  for (const interval of forbiddenIntervals) {
    const last = mergedIntervals[mergedIntervals.length - 1];
    if (last && interval.min <= last.max) {
      last.max = Math.max(last.max, interval.max);
    } else {
      mergedIntervals.push(interval);
    }
  }

  // If the clamped center is in a forbidden interval, snap to the nearest valid edge
  for (const interval of mergedIntervals) {
    if (clampedCenter > interval.min && clampedCenter < interval.max) {
      const leftValid = interval.min >= minCenter;
      const rightValid = interval.max <= maxCenter;

      if (leftValid && rightValid) {
        const distToMin = clampedCenter - interval.min;
        const distToMax = interval.max - clampedCenter;
        clampedCenter = distToMin < distToMax ? interval.min : interval.max;
      } else if (leftValid) {
        clampedCenter = interval.min;
      } else if (rightValid) {
        clampedCenter = interval.max;
      } else {
        // Neither side is valid (tower can't fit on either side).
        // Snap to the side that minimizes overlap.
        const distToMin = clampedCenter - interval.min;
        const distToMax = interval.max - clampedCenter;
        clampedCenter = distToMin < distToMax ? minCenter : maxCenter;
      }
    }
  }

  // Final check to make sure we are clamped within usable wall boundaries
  return Math.max(minCenter, Math.min(maxCenter, clampedCenter));
}

function onElevationPointerMove(e: PointerEvent) {
  if (!elevationSvgRef.value || !elevationWall.value) return;

  const layout = elevationLayout.value;
  if (layout.scale <= 0) return;
  const horizontalBounds = elevationHorizontalBounds.value;
  if (horizontalBounds.usableSpanCm <= ELEVATION_BOUNDS_EPSILON_CM) return;

  if (elevationTowerDrag.active) {
    if (Math.abs(e.clientX - elevationDragStartClientX) > 3) {
      elevationHasDragged = true;
    }
    const tower = closetStore.towers.find(
      (t) => t.id === elevationTowerDrag.towerId,
    );
    if (!tower) {
      stopElevationTowerDrag();
      return;
    }

    const effMinLeftCm = horizontalBounds.minLeftCm;
    const effMaxRightCm = horizontalBounds.maxRightCm;

    const pointerPoint = screenToSvg(
      elevationSvgRef.value,
      e.clientX,
      e.clientY,
    );
    const minX = layout.wallX + effMinLeftCm * layout.scale;
    const maxX =
      layout.wallX +
      Math.max(
        effMinLeftCm,
        effMaxRightCm - tower.width,
      ) *
        layout.scale;

    const nextX = Math.max(
      minX,
      Math.min(maxX, pointerPoint.x - elevationTowerDrag.offsetX),
    );
    const nextLeftCm = (nextX - layout.wallX) / layout.scale;
    const centerCm = nextLeftCm + tower.width / 2;
    const clampedCenterCm = clampTowerCenter(tower.id, centerCm);
    const nextAlong = Math.max(
      0,
      Math.min(1, clampedCenterCm / layout.wallLengthCm),
    );

    closetStore.updateTower(tower.id, { positionAlongWall: nextAlong });
    return;
  }

  if (elevationClosetDrag.active) {
    const closetId = elevationClosetDrag.closetId;
    const closet = elevationClosetBlocks.value.find(
      (entry) => entry.id === closetId,
    );
    if (!closet) {
      stopElevationClosetDrag();
      return;
    }

    const pointerPoint = screenToSvg(
      elevationSvgRef.value,
      e.clientX,
      e.clientY,
    );

    if (elevationClosetDrag.mode === "move") {
      const heightPx = closet.heightCm * layout.scale;
      const minX = layout.wallX + horizontalBounds.minLeftCm * layout.scale;
      const maxX =
        layout.wallX +
        Math.max(
          horizontalBounds.minLeftCm,
          horizontalBounds.maxRightCm - closet.widthCm,
        ) *
          layout.scale;
      const minY = layout.wallY;
      const maxY = layout.wallY + Math.max(0, layout.wallHeightPx - heightPx);

      const nextX = Math.max(
        minX,
        Math.min(maxX, pointerPoint.x - elevationClosetDrag.offsetX),
      );
      const nextY = Math.max(
        minY,
        Math.min(maxY, pointerPoint.y - elevationClosetDrag.offsetY),
      );
      const nextLeftCm = (nextX - layout.wallX) / layout.scale;
      const topCm = (nextY - layout.wallY) / layout.scale;
      const nextBottomCm = Math.max(
        0,
        layout.roomHeightCm - (topCm + closet.heightCm),
      );

      const nextCandidate: ElevationClosetBlock = {
        ...closet,
        leftCm: nextLeftCm,
        bottomCm: nextBottomCm,
      };

      if (
        isClosetPlacementValid(elevationWall.value.id, nextCandidate, {
          excludeId: closet.id,
        })
      ) {
        updateWallClosetBlock(
          elevationWall.value.id,
          closet.id,
          () => nextCandidate,
        );
      }
      return;
    }

    const deltaXcm =
      (pointerPoint.x - elevationClosetDrag.startPointerX) / layout.scale;
    const deltaYcm =
      (pointerPoint.y - elevationClosetDrag.startPointerY) / layout.scale;
    const maxWidthCm = Math.max(
      1,
      horizontalBounds.maxRightCm - elevationClosetDrag.startLeftCm,
    );
    const maxHeightCm = Math.max(
      1,
      layout.roomHeightCm - elevationClosetDrag.startBottomCm,
    );

    let nextWidthCm = elevationClosetDrag.startWidthCm;
    let nextHeightCm = elevationClosetDrag.startHeightCm;

    if (
      elevationClosetDrag.mode === "resize-width" ||
      elevationClosetDrag.mode === "resize-both"
    ) {
      nextWidthCm = Math.max(
        1,
        Math.min(maxWidthCm, elevationClosetDrag.startWidthCm + deltaXcm),
      );
    }

    if (
      elevationClosetDrag.mode === "resize-height" ||
      elevationClosetDrag.mode === "resize-both"
    ) {
      nextHeightCm = Math.max(
        1,
        Math.min(maxHeightCm, elevationClosetDrag.startHeightCm - deltaYcm),
      );
    }

    const resizedCandidate: ElevationClosetBlock = {
      ...closet,
      widthCm: nextWidthCm,
      heightCm: nextHeightCm,
    };

    if (
      isClosetPlacementValid(elevationWall.value.id, resizedCandidate, {
        excludeId: closet.id,
      })
    ) {
      updateWallClosetBlock(
        elevationWall.value.id,
        closet.id,
        () => resizedCandidate,
      );
    }
    return;
  }

  if (!elevationDrag.active) return;

  const item = roomStore.items.find(
    (entry) => entry.id === elevationDrag.itemId,
  );
  if (
    !item ||
    item.wallId !== elevationWall.value.id ||
    !isDoorOrWindowItem(item)
  ) {
    stopElevationItemDrag();
    return;
  }

  const pointerPoint = screenToSvg(elevationSvgRef.value, e.clientX, e.clientY);
  if (elevationDrag.mode === "move") {
    const itemWidthCm = Math.max(1, item.width);
    const itemHeightCm = Math.max(1, item.height);
    const itemHeightPx = itemHeightCm * layout.scale;

    const minX = layout.wallX + horizontalBounds.minLeftCm * layout.scale;
    const maxX =
      layout.wallX +
      Math.max(
        horizontalBounds.minLeftCm,
        horizontalBounds.maxRightCm - itemWidthCm,
      ) *
        layout.scale;
    const minY = layout.wallY;
    const maxY = layout.wallY + Math.max(0, layout.wallHeightPx - itemHeightPx);

    const nextX = Math.max(
      minX,
      Math.min(maxX, pointerPoint.x - elevationDrag.offsetX),
    );
    const nextY = Math.max(
      minY,
      Math.min(maxY, pointerPoint.y - elevationDrag.offsetY),
    );

    const nextLeftCm = (nextX - layout.wallX) / layout.scale;
    const centerCm = nextLeftCm + itemWidthCm / 2;
    const nextAlong = Math.max(0, Math.min(1, centerCm / layout.wallLengthCm));
    roomStore.moveItem(item.id, nextAlong);

    const topCm = (nextY - layout.wallY) / layout.scale;
    const nextElevationCm = Math.max(
      0,
      layout.roomHeightCm - (topCm + itemHeightCm),
    );
    roomStore.updateItemProps(item.id, {
      elevation: nextElevationCm,
    });
    return;
  }

  const deltaXcm =
    (pointerPoint.x - elevationDrag.startPointerX) / layout.scale;
  const deltaYcm =
    (pointerPoint.y - elevationDrag.startPointerY) / layout.scale;

  const nextProps: Partial<Pick<PlacedItem, "width" | "height">> = {};

  if (
    elevationDrag.mode === "resize-width" ||
    elevationDrag.mode === "resize-both"
  ) {
    const maxWidthCm = Math.max(
      1,
      horizontalBounds.maxRightCm - elevationDrag.startLeftCm,
    );
    const nextWidthCm = Math.max(
      1,
      Math.min(maxWidthCm, elevationDrag.startWidthCm + deltaXcm),
    );
    nextProps.width = nextWidthCm;
  }

  if (
    elevationDrag.mode === "resize-height" ||
    elevationDrag.mode === "resize-both"
  ) {
    const maxHeightCm = Math.max(
      1,
      layout.roomHeightCm - elevationDrag.startElevationCm,
    );
    const nextHeightCm = Math.max(
      1,
      Math.min(maxHeightCm, elevationDrag.startHeightCm - deltaYcm),
    );
    nextProps.height = nextHeightCm;
  }

  if (nextProps.width !== undefined || nextProps.height !== undefined) {
    roomStore.updateItemProps(item.id, nextProps);
  }
}

function onElevationPointerUp() {
  stopElevationItemDrag();
  stopElevationClosetDrag();
  stopElevationTowerDrag();
}

watch(
  () => elevationWall.value,
  (wall) => {
    if (showElevationOverlay.value && !wall) {
      closeElevationOverlay();
      return;
    }

    if (!wall) {
      selectedElevationClosetId.value = null;
      return;
    }

    const blocks = elevationClosetBlocksByWall[wall.id] ?? [];
    if (!blocks.some((block) => block.id === selectedElevationClosetId.value)) {
      selectedElevationClosetId.value = blocks[0]?.id ?? null;
    }
  },
);

watch(
  () => showElevationOverlay.value,
  (open) => {
    if (!open) {
      stopElevationItemDrag();
      stopElevationClosetDrag();
      stopElevationTowerDrag();
    }
  },
);

watch(
  () => elevationClosetBlocks.value,
  (blocks) => {
    if (!blocks.some((block) => block.id === selectedElevationClosetId.value)) {
      selectedElevationClosetId.value = blocks[0]?.id ?? null;
    }
  },
  { deep: true },
);

// When the parent changes which wall to display (e.g. user selects a different
// tower or wall while the elevation panel is already open), follow the change.
watch(
  () => props.initialWallId,
  (newWallId) => {
    if (!props.elevationOnly || !newWallId) return;
    if (elevationWallId.value === newWallId) return;
    const wall = roomStore.walls.find((w) => w.id === newWallId);
    if (!wall) return;
    if (!elevationClosetBlocksByWall[wall.id]) {
      elevationClosetBlocksByWall[wall.id] = [];
    }
    elevationWallId.value = wall.id;
  },
);

// Register item drag listeners
onMounted(() => {
  document.addEventListener("pointermove", onItemPointerMove);
  document.addEventListener("pointerup", onItemPointerUp);
  document.addEventListener("pointermove", onElevationPointerMove);
  document.addEventListener("pointerup", onElevationPointerUp);
});

onUnmounted(() => {
  document.removeEventListener("pointermove", onItemPointerMove);
  document.removeEventListener("pointerup", onItemPointerUp);
  document.removeEventListener("pointermove", onElevationPointerMove);
  document.removeEventListener("pointerup", onElevationPointerUp);
});

// ───── SVG helpers for placed items ────────────────────────────────────────
/**
 * Compute the SVG (x, y) position for a placed item based on its wall and position.
 * Returns the CENTER of the item rectangle.
 */
function itemSvgPos(item: {
  wallId: string | null;
  positionAlongWall: number;
}): { x: number; y: number } {
  if (!item.wallId) {
    return { x: quickBounds.value.centerX, y: quickBounds.value.centerY };
  }

  const wall = roomStore.walls.find((entry) => entry.id === item.wallId);
  if (!wall) {
    return { x: quickBounds.value.centerX, y: quickBounds.value.centerY };
  }

  const end = wallEndPoint(wall);
  const t = Math.max(0, Math.min(1, item.positionAlongWall));
  return {
    x: wall.position[0] + (end[0] - wall.position[0]) * t,
    y: wall.position[1] + (end[1] - wall.position[1]) * t,
  };
}

/** Pick a color for the item category */
function itemColor(category: PlacedItemCategory): string {
  switch (category) {
    case "door":
      return "#f97316";
    case "architecture":
      return "#8b5cf6";
    case "wall_decorator":
      return "#06b6d4";
    default:
      return "#64748b";
  }
}

/** Is the item on a vertical wall? (needs 90° rotation in SVG) */
function isVerticalWall(wallId: string | null): boolean {
  const wall = roomStore.walls.find((entry) => entry.id === wallId);
  if (!wall) return false;
  return Math.abs(Math.sin(wall.angle)) > Math.abs(Math.cos(wall.angle));
}

function isDoorOrWindowItem(
  item: Pick<PlacedItem, "category" | "type">,
): boolean {
  return item.category === "door" || item.type === "window";
}

function itemWallBandThickness(item: Pick<PlacedItem, "wallId">): number {
  if (!item.wallId) return 6;
  const wall = roomStore.walls.find((entry) => entry.id === item.wallId);
  if (!wall) return 6;

  // Keep the opening strip inside wall thickness with a slight inset.
  return Math.max(1, wall.thickness - 1);
}

function itemMeasurementLabel(
  item: Pick<PlacedItem, "category" | "type" | "width" | "height">,
): string {
  if (!isDoorOrWindowItem(item)) return "";
  return `${formatTo4DecimalsNoRound(item.width)}\"`;
}

// ───── Draw Walls mode ─────────────────────────────────────────────────────
const hasStartedDrawSession = ref(true);

// Draw state
const isDrawing = ref(false);
const isClosed = ref(roomStore.roomIsClosed);
const mousePos = reactive({ x: 0, y: 0 });
const selectedWallId = ref<string | null>(null);
const selectedWallAnchor = ref<[number, number] | null>(null);
const selectedWallAnchorType = ref<"start" | "end">("start");
const pendingStartVertex = ref<[number, number] | null>(null);
const CLOSE_THRESHOLD = 15; // SVG units — snap distance to first vertex
const GRID_SIZE = 4; // SVG grid snap size
const drawWallThicknessInput = ref(5);
const showInsideSideIndicator = ref(true);

function clampDrawHeight(v: number): number {
  return Math.max(
    ROOM_CONSTRAINTS.height.min,
    Math.min(ROOM_CONSTRAINTS.height.max, v),
  );
}

function clampDrawThickness(v: number): number {
  return Math.max(1, Math.min(30, v));
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function onDrawHeightInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);
  const height = snapTo16th(clampDrawHeight(parsed));
  roomStore.setHeight(height);
  target.value = formatTo4DecimalsNoRound(roomStore.height);
}

function onDrawThicknessInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);
  const thickness = snapTo16th(clampDrawThickness(parsed));
  drawWallThicknessInput.value = thickness;

  // Keep already drawn walls consistent with the selected thickness.
  for (const wall of drawWalls.value) {
    roomStore.updateWallProps(wall.id, { thickness });
  }
  target.value = formatTo4DecimalsNoRound(thickness);
}

/** Snap value to nearest grid */
function snapToGrid(v: number): number {
  return Math.round(v / GRID_SIZE) * GRID_SIZE;
}

function snapPointTo45Direction(
  start: [number, number],
  target: [number, number],
): [number, number] {
  const dx = target[0] - start[0];
  const dy = target[1] - start[1];
  const rawLength = Math.hypot(dx, dy);
  if (rawLength < 1) return start;

  const step = Math.PI / 4;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / step) * step;
  const ux = Math.cos(snappedAngle);
  const uy = Math.sin(snappedAngle);
  const projected = dx * ux + dy * uy;
  return [start[0] + ux * projected, start[1] + uy * projected];
}

/** Get the end-point of a wall (start + direction * length) */
function wallEndPoint(wall: {
  position: [number, number];
  angle: number;
  length: number;
}): [number, number] {
  return [
    wall.position[0] + Math.cos(wall.angle) * wall.length,
    wall.position[1] + Math.sin(wall.angle) * wall.length,
  ];
}

function isConnectedVertex(vertex: [number, number]): boolean {
  let incidentCount = 0;

  for (const wall of drawWalls.value) {
    const start: [number, number] = [wall.position[0], wall.position[1]];
    const end = wallEndPoint(wall);

    if (Math.hypot(vertex[0] - start[0], vertex[1] - start[1]) <= 1) {
      incidentCount += 1;
    }
    if (Math.hypot(vertex[0] - end[0], vertex[1] - end[1]) <= 1) {
      incidentCount += 1;
    }

    if (incidentCount >= 2) return true;
  }

  return false;
}

function continuationStartVertexForWall(wall: {
  position: [number, number];
  angle: number;
  length: number;
  id: string;
}): [number, number] {
  const start: [number, number] = [wall.position[0], wall.position[1]];
  const end = wallEndPoint(wall);

  // Add Wall must always continue from the endpoint opposite the inside-left
  // pivot endpoint selected for this wall.
  const insideLeftAnchorType = insideLeftAnchorTypeForWall(wall);
  return insideLeftAnchorType === "start" ? end : start;
}

/** Compute all vertices from the wall chain */
const drawWalls = computed(() =>
  hasStartedDrawSession.value ? roomStore.walls : [],
);

const hasCustomDrawing = computed(
  () =>
    quickPresetId.value === null &&
    (roomStore.walls.length > 0 || !!pendingStartVertex.value),
);

/** Compute all vertices from the wall chain */
const wallVertices = computed(() => {
  if (drawWalls.value.length === 0) {
    return pendingStartVertex.value ? [pendingStartVertex.value] : [];
  }

  const verts: [number, number][] = [];
  for (const wall of drawWalls.value) {
    verts.push([wall.position[0], wall.position[1]]);
  }
  // Add the end of the last wall
  if (drawWalls.value.length > 0) {
    const last = drawWalls.value[drawWalls.value.length - 1]!;
    verts.push(wallEndPoint(last));
  }
  return verts;
});

function polygonSignedArea2D(vertices: [number, number][]): number {
  if (vertices.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const [x1, y1] = vertices[i]!;
    const [x2, y2] = vertices[(i + 1) % vertices.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function normalizedVerticesForInterior(): [number, number][] {
  const verts = [...wallVertices.value];
  if (verts.length < 2) return verts;

  const first = verts[0]!;
  const last = verts[verts.length - 1]!;
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) {
    return verts.slice(0, -1);
  }
  return verts;
}

function pointInPolygon2D(
  point: [number, number],
  polygon: [number, number][],
): boolean {
  if (polygon.length < 3) return false;
  const [px, py] = point;
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;

    const intersects =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }

  return inside;
}

function interiorSideForWall(wall: {
  position: [number, number];
  angle: number;
  length: number;
  thickness?: number;
}): "right" | "left" {
  const vertices = normalizedVerticesForInterior();
  if (vertices.length >= 3) {
    const start: [number, number] = [wall.position[0], wall.position[1]];
    const end = wallEndPoint(wall);
    const midX = (start[0] + end[0]) / 2;
    const midY = (start[1] + end[1]) / 2;

    const sampleOffset = Math.max(4, (wall.thickness ?? 6) * 1.5);
    const sideX = Math.cos(wall.angle + Math.PI / 2) * sampleOffset;
    const sideY = Math.sin(wall.angle + Math.PI / 2) * sampleOffset;

    const rightInside = pointInPolygon2D(
      [midX + sideX, midY + sideY],
      vertices,
    );
    const leftInside = pointInPolygon2D([midX - sideX, midY - sideY], vertices);

    if (rightInside !== leftInside) {
      return rightInside ? "right" : "left";
    }

    const signedArea = polygonSignedArea2D(vertices);
    return signedArea >= 0 ? "right" : "left";
  }

  return "right";
}

function insideLeftAnchorTypeForWall(wall: {
  id: string;
  position: [number, number];
  angle: number;
  length: number;
}): "start" | "end" {
  const side = interiorSideForWall(wall);
  return side === "right" ? "start" : "end";
}

const previewWall = computed<{
  position: [number, number];
  angle: number;
  length: number;
  thickness: number;
} | null>(() => {
  if (!isDrawing.value || !lastVertex.value) return null;
  const [sx, sy] = lastVertex.value;
  const ex = mousePos.x;
  const ey = mousePos.y;
  const dx = ex - sx;
  const dy = ey - sy;
  const length = Math.hypot(dx, dy);
  if (length < 1) return null;
  return {
    position: [sx, sy],
    angle: Math.atan2(dy, dx),
    length,
    thickness: drawWallThicknessInput.value,
  };
});

/** The current last vertex (end of last wall, or nothing) */
const lastVertex = computed(() => {
  if (pendingStartVertex.value) return pendingStartVertex.value;
  if (drawWalls.value.length === 0) return null;
  const last = drawWalls.value[drawWalls.value.length - 1]!;
  return wallEndPoint(last);
});

/** First vertex */
const firstVertex = computed(() => {
  if (drawWalls.value.length === 0) return pendingStartVertex.value;
  return drawWalls.value[0]!.position;
});

/** Is the mouse near enough to the first vertex to close? */
const isNearFirstVertex = computed(() => {
  if (!lastVertex.value || !firstVertex.value || drawWalls.value.length < 2)
    return false;
  const dx = mousePos.x - firstVertex.value[0];
  const dy = mousePos.y - firstVertex.value[1];
  return Math.sqrt(dx * dx + dy * dy) < CLOSE_THRESHOLD;
});

/** Points that should be visible while drawing (walls + live cursor). */
const hasPlacedDrawPoint = computed(
  () => !!pendingStartVertex.value || drawWalls.value.length > 0,
);

const drawBoundsPoints = computed<[number, number][]>(() => {
  const points = [...wallVertices.value];
  // Keep the canvas stable until the first anchor is placed.
  if (isDrawing.value && hasPlacedDrawPoint.value) {
    points.push([mousePos.x, mousePos.y]);
  }
  return points;
});

/** SVG viewBox for draw mode — auto-fit to content */
const lockedDrawViewBox = ref<string | null>(null);

function lockDrawViewBoxToCurrentFrame() {
  lockedDrawViewBox.value = drawViewBoxFromPoints(wallVertices.value);
}

function unlockDrawViewBox() {
  lockedDrawViewBox.value = null;
}

function drawViewBoxFromPoints(verts: [number, number][]): string {
  if (verts.length === 0) {
    // Empty canvas — large workspace
    return "-240 -240 480 480";
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of verts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const pad = 32;
  const w = Math.max(maxX - minX + pad * 2, 88);
  const h = Math.max(maxY - minY + pad * 2, 88);
  return `${minX - pad} ${minY - pad} ${w} ${h}`;
}

const drawViewBox = computed(() => {
  if (lockedDrawViewBox.value) {
    return lockedDrawViewBox.value;
  }
  return drawViewBoxFromPoints(drawBoundsPoints.value);
});

watch(
  () => isClosed.value,
  (closed) => {
    if (!closed) {
      unlockDrawViewBox();
      return;
    }
    // Freeze the world frame for closed-room edits so rigid rotations do not
    // appear to drift due to continuous auto-fit recentering.
    lockDrawViewBoxToCurrentFrame();
  },
  { immediate: true },
);

watch(
  () => roomStore.roomIsClosed,
  (closed) => {
    if (!isDrawing.value) {
      isClosed.value = closed;
    }
  },
  { immediate: true },
);

/** Start fresh drawing */
function startFreshDraw() {
  hasStartedDrawSession.value = true;
  unlockDrawViewBox();
  roomStore.startDrawWalls();
  quickPresetId.value = null;
  isDrawing.value = true;
  isClosed.value = false;
  selectedWallId.value = null;
  selectedWallAnchor.value = null;
  selectedWallAnchorType.value = "start";
  pendingStartVertex.value = null;
}

function clearCustomDrawing() {
  hasStartedDrawSession.value = true;
  unlockDrawViewBox();
  roomStore.startDrawWalls();
  isDrawing.value = false;
  isClosed.value = false;
  selectedWallId.value = null;
  selectedWallAnchor.value = null;
  selectedWallAnchorType.value = "start";
  pendingStartVertex.value = null;
}

function continueDrawing() {
  if (!selectedWall.value) return;

  const continuationStart = continuationStartVertexForWall(selectedWall.value);
  if (isConnectedVertex(continuationStart)) return;

  unlockDrawViewBox();
  // Keep continuation anchored to the exact endpoint so connectivity detection
  // remains stable when a new wall starts from an existing wall endpoint.
  pendingStartVertex.value = [continuationStart[0], continuationStart[1]];
  mousePos.x = pendingStartVertex.value[0];
  mousePos.y = pendingStartVertex.value[1];

  hasStartedDrawSession.value = true;
  isDrawing.value = true;
  isClosed.value = false;
  selectedWallId.value = null;
  selectedWallAnchor.value = null;
  selectedWallAnchorType.value = "start";
}

/** Handle canvas click in draw mode */
function onDrawCanvasClick(e: MouseEvent) {
  if (isClosed.value || !svgRef.value) {
    if (isClosed.value) {
      selectedItemId.value = null;
      deselectWall();
      selectionStore.clearAll();
    }
    return;
  }

  // Drawing must be explicitly started from controls (Start Drawing / Add Wall).
  if (!isDrawing.value) {
    return;
  }

  const pt = screenToSvg(svgRef.value, e.clientX, e.clientY);
  let sx = snapToGrid(pt.x);
  let sy = snapToGrid(pt.y);

  if (!pendingStartVertex.value && drawWalls.value.length === 0) {
    pendingStartVertex.value = [sx, sy];
    mousePos.x = sx;
    mousePos.y = sy;
    return;
  }

  if (lastVertex.value) {
    const snapped = snapPointTo45Direction(lastVertex.value, [sx, sy]);
    sx = snapToGrid(snapped[0]);
    sy = snapToGrid(snapped[1]);
  }

  // The first click after choosing a start vertex must always draw from that start.
  if (pendingStartVertex.value) {
    roomStore.addWallVertex(
      sx,
      sy,
      drawWallThicknessInput.value,
      pendingStartVertex.value,
    );
    pendingStartVertex.value = null;
    return;
  }

  // Check if we should close the polygon
  if (isNearFirstVertex.value && firstVertex.value) {
    roomStore.closeRoom(drawWallThicknessInput.value);
    isDrawing.value = false;
    isClosed.value = true;
    pendingStartVertex.value = null;
    return;
  }

  roomStore.addWallVertex(sx, sy, drawWallThicknessInput.value);
}

/** Handle mouse move in draw mode */
function onDrawMouseMove(e: MouseEvent) {
  if (!svgRef.value) return;
  const pt = screenToSvg(svgRef.value, e.clientX, e.clientY);
  let sx = snapToGrid(pt.x);
  let sy = snapToGrid(pt.y);

  if (lastVertex.value && isDrawing.value) {
    const snapped = snapPointTo45Direction(lastVertex.value, [sx, sy]);
    sx = snapToGrid(snapped[0]);
    sy = snapToGrid(snapped[1]);
  }

  mousePos.x = sx;
  mousePos.y = sy;
}

/** Handle Escape key — undo last wall segment */
function onDrawKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (isDrawing.value) {
      isDrawing.value = false;
      pendingStartVertex.value = null;
      selectedWallId.value = null;
      selectedWallAnchor.value = null;
      selectedWallAnchorType.value = "start";
    }
  }
}

onMounted(() => {
  document.addEventListener("keydown", onDrawKeyDown);
});
onUnmounted(() => {
  document.removeEventListener("keydown", onDrawKeyDown);
});

/** Select a wall in draw mode */
function selectWall(wallId: string, e: MouseEvent) {
  e.stopPropagation();
  selectedWallId.value = wallId;

  const wall = drawWalls.value.find((w) => w.id === wallId);
  if (!wall) {
    selectedWallAnchor.value = null;
    return;
  }

  const start: [number, number] = [wall.position[0], wall.position[1]];
  const end = wallEndPoint(wall);
  const anchorType = insideLeftAnchorTypeForWall(wall);
  selectedWallAnchorType.value = anchorType;

  if (anchorType === "start") {
    selectedWallAnchor.value = start;
  } else {
    selectedWallAnchor.value = end;
  }
}

/** Deselect wall */
function deselectWall() {
  selectedWallId.value = null;
  selectedWallAnchor.value = null;
  selectedWallAnchorType.value = "start";
}

function removeSelectedWall() {
  if (!selectedWall.value) return;

  const selectedId = selectedWall.value.id;
  const beforeLen = drawWalls.value.length;
  roomStore.removeWall(selectedId);

  // Fallback: ensure removal even if action couldn't resolve by id.
  if (drawWalls.value.length === beforeLen) {
    const nextWalls = drawWalls.value.filter((w) => w.id !== selectedId);
    if (nextWalls.length !== beforeLen) {
      roomStore.setRoomFromWalls(nextWalls);
      nextWalls.forEach((wall, i) => {
        roomStore.updateWallProps(wall.id, { label: String(i + 1) });
      });
    }
  }

  selectedWallId.value = null;
  selectedWallAnchor.value = null;
  selectedWallAnchorType.value = "start";
  unlockDrawViewBox();
  isClosed.value = false;

  if (drawWalls.value.length === 0) {
    isDrawing.value = false;
    pendingStartVertex.value = null;
  }
}

/** Selected wall object */
const selectedWall = computed(() => {
  if (!selectedWallId.value) return null;
  return drawWalls.value.find((w) => w.id === selectedWallId.value) ?? null;
});

const canAddWallFromSelectedWall = computed(() => {
  if (isDrawing.value || !selectedWall.value) return false;
  const continuationStart = continuationStartVertexForWall(selectedWall.value);
  return !isConnectedVertex(continuationStart);
});

const selectedElevationClosetForSelectedWall = computed(() => {
  if (!selectedWall.value || !selectedElevationClosetId.value) return null;
  const blocks = elevationClosetBlocksByWall[selectedWall.value.id] ?? [];
  return (
    blocks.find((block) => block.id === selectedElevationClosetId.value) ?? null
  );
});

const canAddElevationClosetForSelectedWall = computed(() => {
  if (!selectedWall.value) return false;
  const blocks = elevationClosetBlocksByWall[selectedWall.value.id] ?? [];
  if (blocks.length >= MAX_ELEVATION_CLOSETS_PER_WALL) return false;

  const widthCm = Math.max(
    30,
    Math.min(selectedWall.value.length, closetStore.cabinet.width),
  );
  const heightCm = Math.max(
    60,
    Math.min(roomStore.height, closetStore.cabinet.height),
  );
  return (
    findFirstValidClosetLeftCm(selectedWall.value.id, widthCm, heightCm, 0) !==
    null
  );
});

/** Computed angle in degrees for display */
const selectedWallAngleDeg = computed(() => {
  if (!selectedWall.value) return 0;
  return Math.round(radToDeg(selectedWall.value.angle));
});

function setSelectedWallAngleDeg(angleDeg: number) {
  if (!selectedWall.value || !Number.isFinite(angleDeg)) return;
  if (!isClosed.value && !lockedDrawViewBox.value) {
    // Keep the frame fixed while rotating an open/boundary structure.
    lockDrawViewBoxToCurrentFrame();
  }

  // Anchor endpoint is resolved when selecting a wall and kept stable while
  // editing angle. Recomputing it every step can flip pivot endpoints mid-edit
  // in open topologies.
  const anchorType = selectedWallAnchorType.value;
  selectedWallAnchor.value =
    anchorType === "start"
      ? [selectedWall.value.position[0], selectedWall.value.position[1]]
      : wallEndPoint(selectedWall.value);

  roomStore.setWallAngle(selectedWall.value.id, degToRad(angleDeg), anchorType);

  // Keep displayed anchor coordinates in sync with updated geometry while
  // preserving the same endpoint type throughout the edit interaction.
  const updatedWall = drawWalls.value.find(
    (w) => w.id === selectedWall.value!.id,
  );
  if (updatedWall) {
    selectedWallAnchor.value =
      anchorType === "start"
        ? [updatedWall.position[0], updatedWall.position[1]]
        : wallEndPoint(updatedWall);
  }
}

function onSelectedWallAngleInput(e: Event) {
  const next = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(next)) return;
  setSelectedWallAngleDeg(next);
}

function rotateSelectedWall(deltaDeg: number) {
  if (!selectedWall.value) return;
  setSelectedWallAngleDeg(radToDeg(selectedWall.value.angle) + deltaDeg);
}

function setSelectedWallLengthInches(lengthIn: number) {
  if (!selectedWall.value || !Number.isFinite(lengthIn)) return;
  // Ensure the draw frame is locked for this edit so the canvas does not
  // auto-fit or recenter during the resize. If a locked frame already
  // exists (e.g. closed-room lock), reuse it to avoid visual jumps.
  if (!lockedDrawViewBox.value) {
    lockDrawViewBoxToCurrentFrame();
  }

  roomStore.resizeWallLength(
    selectedWall.value.id,
    lengthIn,
    "end",
  );
}

function onSelectedWallLengthInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const parsed = parseFractionInput(target.value);
  if (!Number.isFinite(parsed) || parsed <= 0) return;
  const snapped = snapTo16th(parsed);
  setSelectedWallLengthInches(snapped);
  if (selectedWall.value) {
    target.value = formatTo4DecimalsNoRound(selectedWall.value.length);
  }
}

/** Wall midpoint for label placement */
function wallMidpoint(wall: {
  position: [number, number];
  angle: number;
  length: number;
}): [number, number] {
  return [
    wall.position[0] + (Math.cos(wall.angle) * wall.length) / 2,
    wall.position[1] + (Math.sin(wall.angle) * wall.length) / 2,
  ];
}

/** Compute the filled polygon outline for a thick wall segment */
function wallPolygonPoints(wall: {
  position: [number, number];
  angle: number;
  length: number;
  thickness: number;
}): string {
  const t = wall.thickness / 2;
  const perpAngle = wall.angle + Math.PI / 2;
  const cos = Math.cos(perpAngle) * t;
  const sin = Math.sin(perpAngle) * t;
  const end = wallEndPoint(wall);
  // Four corners: start±perp, end±perp
  const p1 = [wall.position[0] + cos, wall.position[1] + sin];
  const p2 = [wall.position[0] - cos, wall.position[1] - sin];
  const p3 = [end[0] - cos, end[1] - sin];
  const p4 = [end[0] + cos, end[1] + sin];
  return `${p1[0]},${p1[1]} ${p2[0]},${p2[1]} ${p3[0]},${p3[1]} ${p4[0]},${p4[1]}`;
}

function wallInsideAreaPoints(
  wall: {
    position: [number, number];
    angle: number;
    length: number;
    thickness: number;
  },
  preview = false,
) {
  const edgeInset = Math.min(0.8, Math.max(0.1, wall.thickness * 0.25));
  const guideDepth = preview ? 22 : 18;
  const side = preview ? "right" : interiorSideForWall(wall);
  return wallInsideGuideAreaPoints(wall, side, edgeInset, guideDepth);
}

/** Format length for display */
function formatLength(cm: number): string {
  return formatInches(cm);
}

/** Dimension line offset perpendicular to the wall */
function dimLinePoints(wall: {
  position: [number, number];
  angle: number;
  length: number;
}): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tx: number;
  ty: number;
} {
  const offset = 8;
  const perpAngle = wall.angle - Math.PI / 2;
  const cos = Math.cos(perpAngle) * offset;
  const sin = Math.sin(perpAngle) * offset;
  const end = wallEndPoint(wall);
  return {
    x1: wall.position[0] + cos,
    y1: wall.position[1] + sin,
    x2: end[0] + cos,
    y2: end[1] + sin,
    tx: (wall.position[0] + end[0]) / 2 + cos * 0.64,
    ty: (wall.position[1] + end[1]) / 2 + sin * 0.64,
  };
}
</script>

<template>
  <div
    class="floorplan-page"
    :class="{ 'elevation-only-page': props.elevationOnly }"
  >
    <TopToolbar
      v-if="!props.elevationOnly"
      :save-status="saveStatus"
      @undo="historyStore.undo()"
      @redo="historyStore.redo()"
      @save="handleSaveDesign"
      @open="openDesignModal"
      @new="roomStore.setRoom(roomStore.$state)"
    >
      <template #title>
        <div class="toolbar-title-wrap">
          <span v-if="closetTitle" class="toolbar-title-badge">
            {{ closetTitle }}
          </span>
          <span class="toolbar-title-text">Floor Plan</span>
        </div>
      </template>
    </TopToolbar>
    <OpenDesignModal
      v-if="!props.elevationOnly"
      :open="isOpenModalOpen"
      @close="closeDesignModal"
    />

    <div :class="['floorplan-body', { 'elevation-only': props.elevationOnly }]">
      <!-- Left Sidebar: Add Architecture -->
      <aside v-if="!props.elevationOnly" class="sidebar sidebar-left">
        <div class="sidebar-section">
          <h3 class="sidebar-heading">Layout Tools</h3>

          <h4 class="sidebar-subheading">Quick Presets</h4>
          <div class="preset-list">
            <button
              v-for="preset in QUICK_ROOM_PRESETS"
              :key="preset.id"
              class="preset-card"
              :class="{ active: quickPresetId === preset.id }"
              @click="requestQuickPreset(preset.id)"
            >
              <span class="preset-title">{{ preset.label }}</span>
              <span class="preset-desc">{{ preset.description }}</span>
            </button>
          </div>

          <h4 class="sidebar-subheading">Draw Wall</h4>

          <div class="draw-controls">
            <p class="draw-hint" v-if="!isDrawing && !hasCustomDrawing">
              Click <span class="draw-hint-accent">Custom Room</span> to begin
              placing walls.
            </p>

            <p class="draw-hint" v-if="!isDrawing && hasCustomDrawing">
              Click <span class="draw-hint-accent">Clear Drawing</span> to clear
              the drawing and start again.
            </p>

            <button
              v-if="!hasCustomDrawing"
              class="sidebar-action-btn draw-btn"
              @click="startFreshDraw"
            >
              Custom Room
            </button>

            <button
              v-else
              class="sidebar-action-btn draw-btn"
              @click="clearCustomDrawing"
            >
              Clear Drawing
            </button>

            <div class="prop-row indicator-toggle-row">
              <label class="prop-label">Show Inside</label>
              <input
                v-model="showInsideSideIndicator"
                type="checkbox"
                class="indicator-toggle"
              />
            </div>

            <button class="build-closet-btn" @click="handleBuildClosetClick">
              Build Closet
            </button>

            <p class="draw-hint" v-if="isDrawing">
              Click on the canvas to place wall vertices.<br />
              Click near the <strong>first point</strong> to close the room.<br />
              Press <kbd>Esc</kbd> to finish drawing.
            </p>
          </div>
        </div>
      </aside>

      <!-- Center: 2D Floor Plan Canvas -->
      <main class="floorplan-canvas-area">
        <div
          class="canvas-container"
          :class="{ 'elevation-mode': showElevationOverlay }"
        >
          <svg
            ref="svgRef"
            v-show="!props.elevationOnly && !showElevationOverlay"
            :viewBox="drawViewBox"
            class="floorplan-svg draw-canvas"
            xmlns="http://www.w3.org/2000/svg"
            @click="onDrawCanvasClick"
            @mousemove="onDrawMouseMove"
          >
            <!-- Grid pattern -->
            <defs>
              <pattern
                id="drawGrid"
                :width="GRID_SIZE"
                :height="GRID_SIZE"
                patternUnits="userSpaceOnUse"
              >
                <circle
                  :cx="GRID_SIZE / 2"
                  :cy="GRID_SIZE / 2"
                  r="0.2"
                  fill="rgba(148,163,184,0.15)"
                />
              </pattern>
              <!-- Arrow markers for dimensions -->
              <marker
                id="dimArrowR"
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path
                  d="M0,0 L8,4 L0,8"
                  fill="none"
                  stroke="#94a3b8"
                  stroke-width="1"
                />
              </marker>
              <marker
                id="dimArrowL"
                markerWidth="8"
                markerHeight="8"
                refX="2"
                refY="4"
                orient="auto"
              >
                <path
                  d="M8,0 L0,4 L8,8"
                  fill="none"
                  stroke="#94a3b8"
                  stroke-width="1"
                />
              </marker>
            </defs>

            <!-- Background grid -->
            <rect
              x="-2000"
              y="-2000"
              width="4000"
              height="4000"
              fill="url(#drawGrid)"
            />

            <!-- Filled room polygon (floor) -->
            <polygon
              v-if="drawWalls.length >= 3"
              :points="wallVertices.map((v) => v.join(',')).join(' ')"
              fill="#d4c9b8"
              fill-opacity="0.15"
              stroke="none"
            />

            <!-- Drawn wall segments -->
            <g v-for="wall in drawWalls" :key="wall.id">
              <polygon
                v-if="wall.visible && showInsideSideIndicator && isDrawing"
                :points="wallInsideAreaPoints(wall)"
                class="inside-side-area"
                @click.stop="selectWall(wall.id, $event)"
              />

              <!-- Thick wall polygon -->
              <polygon
                v-if="wall.visible"
                :points="wallPolygonPoints(wall)"
                :fill="selectedWallId === wall.id ? '#e8c88a' : '#e2e8f0'"
                :stroke="selectedWallId === wall.id ? '#f59e0b' : '#cbd5e1'"
                :stroke-width="selectedWallId === wall.id ? 2 : 1"
                stroke-linejoin="round"
                stroke-linecap="round"
                class="wall-segment"
                @click.stop="selectWall(wall.id, $event)"
              />

              <!-- Wall center line (for visual clarity) -->
              <line
                v-if="wall.visible"
                :x1="wall.position[0]"
                :y1="wall.position[1]"
                :x2="wallEndPoint(wall)[0]"
                :y2="wallEndPoint(wall)[1]"
                stroke="#94a3b8"
                stroke-width="0.5"
                stroke-dasharray="3,3"
                pointer-events="none"
              />

              <!-- Wall label (number) -->
              <g
                :transform="`translate(${wallMidpoint(wall)[0]}, ${wallMidpoint(wall)[1]})`"
              >
                <circle
                  r="4.5"
                  fill="#f59e0b"
                  stroke="#0f172a"
                  stroke-width="0.6"
                />
                <text
                  text-anchor="middle"
                  dominant-baseline="central"
                  fill="#0f172a"
                  font-size="4"
                  font-weight="700"
                >
                  {{ wall.label }}
                </text>
              </g>

              <!-- Dimension annotation -->
              <text
                :x="dimLinePoints(wall).tx"
                :y="dimLinePoints(wall).ty"
                text-anchor="middle"
                fill="#e2e8f0"
                font-size="4"
                font-weight="600"
              >
                {{ formatLength(wall.length) }}
              </text>
            </g>

            <!-- Vertices (dots at each corner) -->
            <circle
              v-for="(v, i) in wallVertices"
              :key="'v-' + i"
              class="vertex-dot"
              :cx="v[0]"
              :cy="v[1]"
              :r="i === 0 && isNearFirstVertex ? 4 : 2"
              :fill="isConnectedVertex(v) ? '#fbbf24' : '#22c55e'"
              stroke="#0f172a"
              stroke-width="0.6"
              :class="{ 'close-snap': i === 0 && isNearFirstVertex }"
            />

            <!-- Preview line from last vertex to cursor -->
            <line
              v-if="isDrawing && lastVertex"
              :x1="lastVertex[0]"
              :y1="lastVertex[1]"
              :x2="mousePos.x"
              :y2="mousePos.y"
              stroke="#60a5fa"
              stroke-width="2"
              stroke-dasharray="6,4"
              pointer-events="none"
            />

            <!-- Live dimension while drawing current wall -->
            <line
              v-if="previewWall"
              :x1="dimLinePoints(previewWall).x1"
              :y1="dimLinePoints(previewWall).y1"
              :x2="dimLinePoints(previewWall).x2"
              :y2="dimLinePoints(previewWall).y2"
              stroke="#60a5fa"
              stroke-width="0.9"
              marker-start="url(#dimArrowL)"
              marker-end="url(#dimArrowR)"
              pointer-events="none"
            />
            <text
              v-if="previewWall"
              :x="dimLinePoints(previewWall).tx"
              :y="dimLinePoints(previewWall).ty"
              text-anchor="middle"
              fill="#93c5fd"
              font-size="8"
              font-weight="700"
              pointer-events="none"
            >
              {{ formatLength(previewWall.length) }}
            </text>

            <polygon
              v-if="previewWall && showInsideSideIndicator"
              :points="wallInsideAreaPoints(previewWall, true)"
              class="inside-side-area preview"
              pointer-events="none"
            />

            <!-- Preview snap circle at cursor when near first vertex -->
            <circle
              v-if="isDrawing && isNearFirstVertex && firstVertex"
              :cx="firstVertex[0]"
              :cy="firstVertex[1]"
              r="12"
              fill="none"
              stroke="#22c55e"
              stroke-width="2"
              stroke-dasharray="4,3"
              class="close-indicator"
            />

            <g
              v-for="item in roomStore.items"
              :key="item.id"
              :transform="`translate(${itemSvgPos(item).x}, ${itemSvgPos(item).y})${isVerticalWall(item.wallId) ? ' rotate(90)' : ''}`"
              class="placed-item"
              :class="{ selected: selectedItemId === item.id }"
              @pointerdown="startItemDrag(item.id, item.wallId ?? '', $event)"
              @click.stop="selectItem(item.id, $event)"
            >
              <!-- Wall-band cutout rectangle -->
              <rect
                :x="-item.width / 2"
                :y="-itemWallBandThickness(item) / 2"
                :width="item.width"
                :height="itemWallBandThickness(item)"
                :fill="item.category === 'door' ? 'rgba(249, 115, 22, 0.18)' : 'rgba(6, 182, 212, 0.18)'"
                :stroke="
                  selectedItemId === item.id
                    ? item.category === 'door'
                      ? '#f97316'
                      : item.type === 'window' || item.category === 'wall_decorator'
                        ? '#06b6d4'
                        : '#fbbf24'
                    : itemColor(item.category)
                "
                :stroke-width="selectedItemId === item.id ? 1.5 : 1"
                rx="1"
                style="cursor: grab"
              />

              <!-- Architectural window glass details -->
              <g v-if="item.type === 'window'" pointer-events="none">
                <line
                  :x1="-item.width / 2"
                  y1="0"
                  :x2="item.width / 2"
                  y2="0"
                  :stroke="itemColor(item.category)"
                  stroke-width="1.2"
                />
                <line
                  :x1="-item.width / 4"
                  :y1="-itemWallBandThickness(item) / 2"
                  :x2="-item.width / 4"
                  :y2="itemWallBandThickness(item) / 2"
                  :stroke="itemColor(item.category)"
                  stroke-width="0.8"
                  opacity="0.6"
                />
                <line
                  :x1="item.width / 4"
                  :y1="-itemWallBandThickness(item) / 2"
                  :x2="item.width / 4"
                  :y2="itemWallBandThickness(item) / 2"
                  :stroke="itemColor(item.category)"
                  stroke-width="0.8"
                  opacity="0.6"
                />
              </g>

              <!-- Architectural door opening details (window style in orange) -->
              <g v-else-if="item.category === 'door'" pointer-events="none">
                <line
                  :x1="-item.width / 2"
                  y1="0"
                  :x2="item.width / 2"
                  y2="0"
                  :stroke="itemColor(item.category)"
                  stroke-width="1.2"
                />
                <line
                  :x1="-item.width / 4"
                  :y1="-itemWallBandThickness(item) / 2"
                  :x2="-item.width / 4"
                  :y2="itemWallBandThickness(item) / 2"
                  :stroke="itemColor(item.category)"
                  stroke-width="0.8"
                  opacity="0.6"
                />
                <line
                  :x1="item.width / 4"
                  :y1="-itemWallBandThickness(item) / 2"
                  :x2="item.width / 4"
                  :y2="itemWallBandThickness(item) / 2"
                  :stroke="itemColor(item.category)"
                  stroke-width="0.8"
                  opacity="0.6"
                />
              </g>

              <!-- Item type label -->
              <text
                x="0"
                :y="-itemWallBandThickness(item) / 2 - 3"
                text-anchor="middle"
                :fill="itemColor(item.category)"
                font-size="4"
                font-weight="600"
              >
                {{ itemLabel(item.type) }}
              </text>
              <!-- Measurement label -->
              <text
                v-if="isDoorOrWindowItem(item)"
                x="0"
                :y="-itemWallBandThickness(item) / 2 - 7.5"
                text-anchor="middle"
                fill="#cbd5e1"
                font-size="3.5"
                font-weight="600"
              >
                {{ itemMeasurementLabel(item) }}
              </text>
              <!-- Delete handle badge -->
              <g
                v-if="selectedItemId === item.id"
                @click.stop="deleteSelectedItem"
                style="cursor: pointer"
              >
                <circle
                  :cx="item.width / 2 + 4"
                  :cy="-itemWallBandThickness(item) / 2"
                  r="3.5"
                  fill="#ef4444"
                  stroke="#0f172a"
                  stroke-width="0.8"
                />
                <text
                  :x="item.width / 2 + 4"
                  y="-0.5"
                  text-anchor="middle"
                  fill="white"
                  font-size="4"
                  font-weight="bold"
                  dominant-baseline="central"
                >
                  ×
                </text>
              </g>
            </g>
          </svg>

          <div
            v-if="showElevationOverlay"
            class="elevation-overlay"
            data-testid="elevation-overlay"
            @click.self="onElevationBackgroundClick"
          >
            <div class="elevation-header">
              <h4 class="elevation-title">
                Wall {{ elevationWall?.label ?? "-" }} Elevation
              </h4>
              <button
                type="button"
                class="elevation-close-btn"
                data-testid="close-elevation-btn"
                @click="closeElevationOverlay"
              >
                Close Elevation
              </button>
            </div>

            <template v-if="elevationWall">
              <svg
                ref="elevationSvgRef"
                class="elevation-svg"
                :viewBox="`0 0 ${ELEVATION_VIEW_WIDTH} ${ELEVATION_VIEW_HEIGHT}`"
                xmlns="http://www.w3.org/2000/svg"
                @click="onElevationBackgroundClick"
              >
                <defs>
                  <!-- Premium Chrome linear gradient for hanging rods and handles -->
                  <linearGradient
                    id="chrome-gradient"
                    x1="0%"
                    y1="0%"
                    x2="0%"
                    y2="100%"
                  >
                    <stop offset="0%" stop-color="#f8fafc" />
                    <stop offset="30%" stop-color="#cbd5e1" />
                    <stop offset="50%" stop-color="#94a3b8" />
                    <stop offset="70%" stop-color="#cbd5e1" />
                    <stop offset="100%" stop-color="#475569" />
                  </linearGradient>

                  <!-- Premium wood linear gradient for shelves and carcass -->
                  <linearGradient
                    id="wood-gradient"
                    x1="0%"
                    y1="0%"
                    x2="0%"
                    y2="100%"
                  >
                    <stop offset="0%" stop-color="#a16207" />
                    <stop offset="50%" stop-color="#ca8a04" />
                    <stop offset="100%" stop-color="#854d0e" />
                  </linearGradient>

                  <!-- Cross-hatch pattern for adjacent-wall tower blockage -->
                  <pattern
                    id="adj-tower-hatch"
                    patternUnits="userSpaceOnUse"
                    width="10"
                    height="10"
                    patternTransform="rotate(45)"
                  >
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="10"
                      stroke="rgba(239,68,68,0.7)"
                      stroke-width="2"
                    />
                  </pattern>
                </defs>

                <g
                  v-if="hasPrevElevationWall"
                  class="elevation-nav-arrow"
                  @click.stop="goPrevElevationWall"
                  style="cursor: pointer"
                >
                  <path
                    d="M40 310 L60 295 L60 305 L100 305 L100 315 L60 315 L60 325 Z"
                    fill="#93c5fd"
                  />
                </g>

                <g
                  v-if="hasNextElevationWall"
                  class="elevation-nav-arrow"
                  @click.stop="goNextElevationWall"
                  style="cursor: pointer"
                >
                  <path
                    d="M940 310 L920 295 L920 305 L880 305 L880 315 L920 315 L920 325 Z"
                    fill="#93c5fd"
                  />
                </g>
                <rect
                  :x="elevationLayout.wallX"
                  :y="elevationLayout.wallY"
                  :width="elevationLayout.wallWidthPx"
                  :height="elevationLayout.wallHeightPx"
                  class="elevation-wall"
                />

                <rect
                  v-if="elevationWallConnectivity.startConnected"
                  :x="elevationLayout.wallX - elevationConnectedBandWidthsPx.start"
                  :y="elevationLayout.wallY"
                  :width="elevationConnectedBandWidthsPx.start"
                  :height="elevationLayout.wallHeightPx"
                  class="elevation-connected-band"
                />

                <rect
                  v-if="elevationWallConnectivity.endConnected"
                  :x="
                    elevationLayout.wallX +
                    elevationLayout.wallWidthPx
                  "
                  :y="elevationLayout.wallY"
                  :width="elevationConnectedBandWidthsPx.end"
                  :height="elevationLayout.wallHeightPx"
                  class="elevation-connected-band"
                />

                <line
                  :x1="elevationLayout.wallX"
                  :y1="elevationLayout.wallY + elevationLayout.wallHeightPx"
                  :x2="elevationLayout.wallX + elevationLayout.wallWidthPx"
                  :y2="elevationLayout.wallY + elevationLayout.wallHeightPx"
                  class="elevation-floor-line"
                />

                <text
                  :x="elevationLayout.wallX + elevationLayout.wallWidthPx / 2"
                  :y="elevationLayout.wallY - 10"
                  text-anchor="middle"
                  class="elevation-dim"
                >
                  {{ formatLength(elevationWall.length) }}
                </text>

                <text
                  :x="elevationLayout.wallX - 10"
                  :y="elevationLayout.wallY + elevationLayout.wallHeightPx / 2"
                  text-anchor="end"
                  dominant-baseline="middle"
                  class="elevation-dim"
                >
                  {{ formatLength(roomStore.height) }}
                </text>

                <g
                  v-for="item in elevationItems"
                  :key="`elevation-${item.id}`"
                  class="elevation-item"
                  :class="{ selected: selectedItemId === item.id }"
                  @pointerdown="startElevationItemDrag(item.id, $event)"
                  @click.stop="selectElevationItem(item.id, $event)"
                >
                  <rect
                    :x="elevationItemRect(item).x"
                    :y="elevationItemRect(item).y"
                    :width="elevationItemRect(item).width"
                    :height="elevationItemRect(item).height"
                    :data-testid="`elevation-item-${item.id}`"
                    class="elevation-item-rect"
                  />
                  <text
                    :x="
                      elevationItemRect(item).x +
                      elevationItemRect(item).width / 2
                    "
                    :y="elevationItemRect(item).y - 8"
                    text-anchor="middle"
                    class="elevation-item-label"
                  >
                    {{ itemLabel(item.type) }} ·
                    {{ formatLength(item.width) }} x
                    {{ formatLength(item.height) }}
                  </text>

                  <g
                    v-if="selectedItemId === item.id"
                    class="elevation-resize-handles"
                  >
                    <circle
                      :cx="
                        elevationItemRect(item).x +
                        elevationItemRect(item).width
                      "
                      :cy="
                        elevationItemRect(item).y +
                        elevationItemRect(item).height / 2
                      "
                      r="5"
                      class="elevation-handle elevation-handle-width"
                      @pointerdown.stop.prevent="
                        startElevationItemResize(
                          item.id,
                          'resize-width',
                          $event,
                        )
                      "
                    />
                    <circle
                      :cx="
                        elevationItemRect(item).x +
                        elevationItemRect(item).width / 2
                      "
                      :cy="elevationItemRect(item).y"
                      r="5"
                      class="elevation-handle elevation-handle-height"
                      @pointerdown.stop.prevent="
                        startElevationItemResize(
                          item.id,
                          'resize-height',
                          $event,
                        )
                      "
                    />
                    <rect
                      :x="
                        elevationItemRect(item).x +
                        elevationItemRect(item).width -
                        4
                      "
                      :y="elevationItemRect(item).y - 4"
                      width="8"
                      height="8"
                      rx="1.5"
                      class="elevation-handle elevation-handle-corner"
                      @pointerdown.stop.prevent="
                        startElevationItemResize(item.id, 'resize-both', $event)
                      "
                    />
                  </g>
                </g>

                <g
                  v-for="block in elevationClosetBlocks"
                  :key="block.id"
                  class="elevation-closet"
                  :class="{ selected: selectedElevationClosetId === block.id }"
                  @pointerdown="startElevationClosetDrag(block.id, $event)"
                  @click.stop="selectElevationCloset(block.id, $event)"
                >
                  <rect
                    :x="elevationClosetRect(block).x"
                    :y="elevationClosetRect(block).y"
                    :width="elevationClosetRect(block).width"
                    :height="elevationClosetRect(block).height"
                    :data-testid="`elevation-closet-${block.id}`"
                    class="elevation-closet-rect"
                  />
                  <!-- Dashed horizontal lines to make placeholder draft blocks look authentic -->
                  <line
                    v-for="i in 4"
                    :key="`dash-${i}`"
                    :x1="elevationClosetRect(block).x"
                    :y1="
                      elevationClosetRect(block).y +
                      (elevationClosetRect(block).height / 5) * i
                    "
                    :x2="
                      elevationClosetRect(block).x +
                      elevationClosetRect(block).width
                    "
                    :y2="
                      elevationClosetRect(block).y +
                      (elevationClosetRect(block).height / 5) * i
                    "
                    stroke="rgba(255, 255, 255, 0.25)"
                    stroke-width="1"
                    stroke-dasharray="3,3"
                  />
                  <text
                    :x="
                      elevationClosetRect(block).x +
                      elevationClosetRect(block).width / 2
                    "
                    :y="elevationClosetRect(block).y - 8"
                    text-anchor="middle"
                    class="elevation-closet-label"
                  >
                    Closet · {{ formatLength(block.widthCm) }} x
                    {{ formatLength(block.heightCm) }}
                  </text>

                  <g
                    v-if="selectedElevationClosetId === block.id"
                    class="elevation-closet-handles"
                  >
                    <circle
                      :cx="
                        elevationClosetRect(block).x +
                        elevationClosetRect(block).width
                      "
                      :cy="
                        elevationClosetRect(block).y +
                        elevationClosetRect(block).height / 2
                      "
                      r="5"
                      class="elevation-closet-handle elevation-closet-handle-width"
                      @pointerdown.stop.prevent="
                        startElevationClosetResize(
                          block.id,
                          'resize-width',
                          $event,
                        )
                      "
                    />
                    <circle
                      :cx="
                        elevationClosetRect(block).x +
                        elevationClosetRect(block).width / 2
                      "
                      :cy="elevationClosetRect(block).y"
                      r="5"
                      class="elevation-closet-handle elevation-closet-handle-height"
                      @pointerdown.stop.prevent="
                        startElevationClosetResize(
                          block.id,
                          'resize-height',
                          $event,
                        )
                      "
                    />
                    <rect
                      :x="
                        elevationClosetRect(block).x +
                        elevationClosetRect(block).width -
                        4
                      "
                      :y="elevationClosetRect(block).y - 4"
                      width="8"
                      height="8"
                      rx="1.5"
                      class="elevation-closet-handle elevation-closet-handle-corner"
                      @pointerdown.stop.prevent="
                        startElevationClosetResize(
                          block.id,
                          'resize-both',
                          $event,
                        )
                      "
                    />
                  </g>
                </g>

                <!-- Active Elevation Towers (Shelves, Rods, Drawers, Shoe Shelves, Selection Highlight) -->
                <g
                  v-for="tower in activeElevationTowers"
                  :key="tower.id"
                  class="elevation-tower"
                  :class="{
                    selected: selectionStore.selectedTowerId === tower.id,
                  }"
                  @pointerdown="startElevationTowerDrag(tower.id, $event)"
                  @click.stop="selectionStore.selectTower(tower.id)"
                  style="cursor: grab"
                >
                  <!-- Cabinet interior & carcass -->
                  <template v-if="isCabinet(tower)">
                    <!-- Carcass background -->
                    <rect
                      :x="towerElevationRect(tower).x + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :y="towerElevationRect(tower).y + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :width="towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * 2 * elevationLayout.scale"
                      :height="towerElevationRect(tower).height - towerBottomGap(tower) * elevationLayout.scale - (closetStore.cabinet?.thickness ?? 0.75) * 2 * elevationLayout.scale"
                      class="elevation-tower-carcass-bg"
                    />

                  <!-- Side panels extending to floor -->
                  <!-- Left side -->
                  <rect
                    :x="towerElevationRect(tower).x"
                    :y="towerElevationRect(tower).y"
                    :width="(closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :height="towerElevationRect(tower).height - (isCabinetWithDoors(tower) ? towerBottomGap(tower) * elevationLayout.scale : 0)"
                    class="elevation-carcass-panel"
                  />
                  <!-- Right side -->
                  <rect
                    :x="towerElevationRect(tower).x + towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :y="towerElevationRect(tower).y"
                    :width="(closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :height="towerElevationRect(tower).height - (isCabinetWithDoors(tower) ? towerBottomGap(tower) * elevationLayout.scale : 0)"
                    class="elevation-carcass-panel"
                  />
                  <!-- Top panel -->
                  <rect
                    :x="towerElevationRect(tower).x + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :y="towerElevationRect(tower).y"
                    :width="towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * 2 * elevationLayout.scale"
                    :height="(closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    class="elevation-carcass-panel"
                  />
                  <!-- Bottom panel -->
                  <rect
                    :x="towerElevationRect(tower).x + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :y="towerElevationRect(tower).y + towerElevationRect(tower).height - towerBottomGap(tower) * elevationLayout.scale - (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    :width="towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * 2 * elevationLayout.scale"
                    :height="(closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                    class="elevation-carcass-panel"
                  />

                  <!-- Built-in toe-kick line for cabinets without doors (blank inside, matching CAD drawing) -->
                  <template v-if="!isCabinetWithDoors(tower) && !hasAttachedToeKick(tower)">
                    <line
                      :x1="towerElevationRect(tower).x + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :x2="towerElevationRect(tower).x + towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :y1="towerElevationRect(tower).y + towerElevationRect(tower).height - 0.5 * elevationLayout.scale"
                      :y2="towerElevationRect(tower).y + towerElevationRect(tower).height - 0.5 * elevationLayout.scale"
                      class="elevation-carcass-seam"
                    />
                  </template>

                  <!-- 2-Box Separation: Horizontal seam line across side panels -->
                  <template v-if="isTwoBoxCabinet(tower) && tower.categoryCode !== 'CLH' && tower.categoryCode !== 'CCL' && tower.categoryCode !== 'CDH' && tower.categoryCode !== 'CCH'">
                    <!-- Left side seam -->
                    <line
                      :x1="towerElevationRect(tower).x"
                      :x2="towerElevationRect(tower).x + (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :y1="towerElevationRect(tower).y + getTwoBoxHeights(tower.height, tower.categoryCode).upperBoxHeight * elevationLayout.scale"
                      :y2="towerElevationRect(tower).y + getTwoBoxHeights(tower.height, tower.categoryCode).upperBoxHeight * elevationLayout.scale"
                      class="elevation-carcass-seam"
                    />
                    <!-- Right side seam -->
                    <line
                      :x1="towerElevationRect(tower).x + towerElevationRect(tower).width - (closetStore.cabinet?.thickness ?? 0.75) * elevationLayout.scale"
                      :x2="towerElevationRect(tower).x + towerElevationRect(tower).width"
                      :y1="towerElevationRect(tower).y + getTwoBoxHeights(tower.height, tower.categoryCode).upperBoxHeight * elevationLayout.scale"
                      :y2="towerElevationRect(tower).y + getTwoBoxHeights(tower.height, tower.categoryCode).upperBoxHeight * elevationLayout.scale"
                      class="elevation-carcass-seam"
                    />
                  </template>
                  
                  <!-- Legs (Only for cabinets with doors, not without doors or custom parts) -->
                  <template v-if="isCabinetWithDoors(tower) && !hasAttachedToeKick(tower)">
                    <!-- Left leg -->
                    <rect
                      :x="towerElevationRect(tower).x + 2 * elevationLayout.scale"
                      :y="towerElevationRect(tower).y + towerElevationRect(tower).height - 4.5 * elevationLayout.scale"
                      :width="2 * elevationLayout.scale"
                      :height="4.5 * elevationLayout.scale"
                      class="elevation-carcass-panel"
                    />
                    <!-- Right leg -->
                    <rect
                      :x="towerElevationRect(tower).x + towerElevationRect(tower).width - 4 * elevationLayout.scale"
                      :y="towerElevationRect(tower).y + towerElevationRect(tower).height - 4.5 * elevationLayout.scale"
                      :width="2 * elevationLayout.scale"
                      :height="4.5 * elevationLayout.scale"
                      class="elevation-carcass-panel"
                    />
                  </template>

                  <!-- Shelves -->
                  <g
                    v-for="(shelf, sIdx) in getTowerAccessoriesLayout(tower)
                      .shelves"
                    :key="`shelf-${sIdx}`"
                  >
                    <rect
                      :x="
                        elevationLayout.wallX + shelf.x * elevationLayout.scale
                      "
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) *
                          elevationLayout.scale
                      "
                      :width="shelf.w * elevationLayout.scale"
                      :height="shelf.h * elevationLayout.scale"
                      :class="shelf.isFixed ? 'elevation-shelf-fixed' : 'elevation-shelf'"
                    />
                    <!-- Dotted line under shelf (only for adjustable shelves) -->
                    <line
                      v-if="!shelf.isFixed"
                      :x1="elevationLayout.wallX + shelf.x * elevationLayout.scale"
                      :y1="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale + shelf.h * elevationLayout.scale + 1"
                      :x2="elevationLayout.wallX + (shelf.x + shelf.w) * elevationLayout.scale"
                      :y2="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale + shelf.h * elevationLayout.scale + 1"
                      class="elevation-shelf-pin-line"
                    />
                  </g>

                  <!-- Hanging Rods with realistic chrome look and wall brackets -->
                  <g
                    v-for="(rod, rIdx) in getTowerAccessoriesLayout(tower).rods"
                    :key="`rod-${rIdx}`"
                  >
                    <!-- Brackets -->
                    <rect
                      v-for="(bracket, bIdx) in rod.brackets"
                      :key="`bracket-${bIdx}`"
                      :x="
                        elevationLayout.wallX +
                        bracket.x * elevationLayout.scale
                      "
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm -
                          (bracket.y + bracket.h)) *
                          elevationLayout.scale
                      "
                      :width="bracket.w * elevationLayout.scale"
                      :height="bracket.h * elevationLayout.scale"
                      class="elevation-rod-bracket"
                    />
                    <!-- Rod bar -->
                    <rect
                      :x="elevationLayout.wallX + rod.x * elevationLayout.scale"
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (rod.y + rod.h)) *
                          elevationLayout.scale
                      "
                      :width="rod.w * elevationLayout.scale"
                      :height="rod.h * elevationLayout.scale"
                      class="elevation-rod-bar"
                    />
                  </g>

                  <!-- ── CDH / CLH Clothes-Hanger icons (hook + shoulders) ── -->
                  <g
                    v-for="(hanger, hIdx) in getTowerAccessoriesLayout(tower).hangers"
                    :key="`hanger-${hIdx}`"
                    class="elevation-hanger"
                  >
                    <!--
                      Clothes hanger shape (front-view elevation):
                      • Small circle = hook loop resting on the rod
                      • Two diagonal lines descend from the hook to form the shoulder bar
                      • Horizontal centre-bar connects the two shoulders at the bottom
                      All coords in the same bottom-up cm space, flipped by the standard formula.
                    -->
                    <!-- Hook circle -->
                    <circle
                      :cx="elevationLayout.wallX + hanger.cx * elevationLayout.scale"
                      :cy="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - hanger.rodY) *
                          elevationLayout.scale
                      "
                      :r="hanger.hookR * elevationLayout.scale"
                      class="elevation-hanger-hook"
                    />
                    <!-- Vertical neck stem (hook -> shoulder apex) -->
                    <line
                      :x1="elevationLayout.wallX + hanger.cx * elevationLayout.scale"
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.hookR)) *
                          elevationLayout.scale
                      "
                      :x2="elevationLayout.wallX + hanger.cx * elevationLayout.scale"
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.hookR - hanger.stemH)) *
                          elevationLayout.scale
                      "
                      class="elevation-hanger-arm"
                    />
                    <!-- Left shoulder arm (apex → bottom-left) -->
                    <line
                      :x1="elevationLayout.wallX + hanger.cx * elevationLayout.scale"
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.hookR - hanger.stemH)) *
                          elevationLayout.scale
                      "
                      :x2="
                        elevationLayout.wallX +
                        (hanger.cx - hanger.sW) * elevationLayout.scale
                      "
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.dropH)) *
                          elevationLayout.scale
                      "
                      class="elevation-hanger-arm"
                    />
                    <!-- Right shoulder arm (apex → bottom-right) -->
                    <line
                      :x1="elevationLayout.wallX + hanger.cx * elevationLayout.scale"
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.hookR - hanger.stemH)) *
                          elevationLayout.scale
                      "
                      :x2="
                        elevationLayout.wallX +
                        (hanger.cx + hanger.sW) * elevationLayout.scale
                      "
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.dropH)) *
                          elevationLayout.scale
                      "
                      class="elevation-hanger-arm"
                    />
                    <!-- Horizontal bar at the bottom of the shoulders -->
                    <line
                      :x1="
                        elevationLayout.wallX +
                        (hanger.cx - hanger.sW) * elevationLayout.scale
                      "
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.dropH)) *
                          elevationLayout.scale
                      "
                      :x2="
                        elevationLayout.wallX +
                        (hanger.cx + hanger.sW) * elevationLayout.scale
                      "
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (hanger.rodY - hanger.dropH)) *
                          elevationLayout.scale
                      "
                      class="elevation-hanger-arm"
                    />
                  </g>

                  <!-- Drawers with warm wood fronts and polished chrome handle strips -->
                  <g
                    v-for="(drawer, dIdx) in getTowerAccessoriesLayout(tower)
                      .drawers"
                    :key="`drawer-${dIdx}`"
                  >
                    <!-- Drawer Face -->
                    <rect
                      :x="
                        elevationLayout.wallX + drawer.x * elevationLayout.scale
                      "
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (drawer.y + drawer.h)) *
                          elevationLayout.scale
                      "
                      :width="drawer.w * elevationLayout.scale"
                      :height="drawer.h * elevationLayout.scale"
                      class="elevation-drawer-face"
                    />
                    <!-- Drawer Handle -->
                    <rect
                      :x="
                        elevationLayout.wallX +
                        drawer.handle.x * elevationLayout.scale
                      "
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm -
                          (drawer.handle.y + drawer.handle.h)) *
                          elevationLayout.scale
                      "
                      :width="drawer.handle.w * elevationLayout.scale"
                      :height="drawer.handle.h * elevationLayout.scale"
                      class="elevation-drawer-handle"
                    />
                  </g>

                  <!-- Shoe shelves: angled shelf face, rear edge, front edge face, white guardrail fence, and side brackets -->
                  <g
                    v-for="(shoe, shIdx) in getTowerAccessoriesLayout(tower)
                      .shoeShelves"
                    :key="`shoe-${shIdx}`"
                  >
                    <!-- Slanted shelf face showing perspective depth -->
                    <rect
                      :x="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.rearY ?? (shoe.y + shoe.h + 3.25))) *
                          elevationLayout.scale
                      "
                      :width="shoe.w * elevationLayout.scale"
                      :height="(shoe.slantH ?? 3.25) * elevationLayout.scale"
                      class="elevation-shoe-surface"
                    />
                    <!-- Rear top edge line of the slanted shelf -->
                    <line
                      :x1="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.rearY ?? (shoe.y + shoe.h + 3.25))) *
                          elevationLayout.scale
                      "
                      :x2="elevationLayout.wallX + (shoe.x + shoe.w) * elevationLayout.scale"
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.rearY ?? (shoe.y + shoe.h + 3.25))) *
                          elevationLayout.scale
                      "
                      class="elevation-shoe-rear-edge"
                    />
                    <!-- Left side mounting bracket -->
                    <rect
                      :x="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.frontY ?? (shoe.y + shoe.h))) *
                          elevationLayout.scale
                      "
                      :width="(shoe.bracketW ?? 0.5) * elevationLayout.scale"
                      :height="((shoe.bracketH ?? 0.8) + (shoe.shelfH ?? shoe.h)) * elevationLayout.scale"
                      class="elevation-shoe-bracket"
                      rx="1"
                    />
                    <!-- Right side mounting bracket -->
                    <rect
                      :x="
                        elevationLayout.wallX +
                        (shoe.x + shoe.w - (shoe.bracketW ?? 0.5)) * elevationLayout.scale
                      "
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.frontY ?? (shoe.y + shoe.h))) *
                          elevationLayout.scale
                      "
                      :width="(shoe.bracketW ?? 0.5) * elevationLayout.scale"
                      :height="((shoe.bracketH ?? 0.8) + (shoe.shelfH ?? shoe.h)) * elevationLayout.scale"
                      class="elevation-shoe-bracket"
                      rx="1"
                    />
                    <!-- Front shelf edge face (brown shelf line pushed below the white line) -->
                    <rect
                      :x="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm - (shoe.frontY ?? (shoe.y + shoe.h))) *
                          elevationLayout.scale
                      "
                      :width="shoe.w * elevationLayout.scale"
                      :height="(shoe.shelfH ?? shoe.h) * elevationLayout.scale"
                      class="elevation-shoe-shelf"
                    />
                    <!-- Front guardrail fence bar (starts at the brown line and extends above) -->
                    <rect
                      :x="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm -
                          ((shoe.frontY ?? (shoe.y + shoe.h)) + (shoe.guardrailH ?? 1.2))) *
                          elevationLayout.scale
                      "
                      :width="shoe.w * elevationLayout.scale"
                      :height="(shoe.guardrailH ?? 1.2) * elevationLayout.scale"
                      class="elevation-shoe-guardrail-bar"
                      rx="1"
                    />
                    <!-- Pure white line along the top of the guardrail fence -->
                    <line
                      :x1="elevationLayout.wallX + shoe.x * elevationLayout.scale"
                      :y1="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm -
                          ((shoe.frontY ?? (shoe.y + shoe.h)) + (shoe.guardrailH ?? 1.2))) *
                          elevationLayout.scale
                      "
                      :x2="elevationLayout.wallX + (shoe.x + shoe.w) * elevationLayout.scale"
                      :y2="
                        elevationLayout.wallY +
                        (elevationLayout.roomHeightCm -
                          ((shoe.frontY ?? (shoe.y + shoe.h)) + (shoe.guardrailH ?? 1.2))) *
                          elevationLayout.scale
                      "
                      class="elevation-shoe-guardrail"
                    />
                  </g>

                  <!-- Door (if applicable) -->
                  <g v-if="isCabinetWithDoors(tower) || hasTowerElevationSplit(tower)" class="elevation-door">
                    <!-- Blind Corner Cabinet or Corner Cabinet with Elevation Split -->
                    <template v-if="hasTowerElevationSplit(tower)">
                      <!-- Blind panel (non-door area) -->
                      <rect
                        :x="towerBlindElevationLayout(tower).blindX"
                        :y="towerBlindElevationLayout(tower).doorY"
                        :width="towerBlindElevationLayout(tower).blindWidthPx"
                        :height="towerBlindElevationLayout(tower).doorH"
                        class="elevation-door-face elevation-blind-panel"
                        :class="{ selected: selectionStore.selectedTowerId === tower.id }"
                        @click.stop="selectionStore.selectTower(tower.id)"
                      />

                      <!-- Door face (only for cabinets with doors) -->
                      <rect
                        v-if="isCabinetWithDoors(tower)"
                        :x="towerBlindElevationLayout(tower).doorX"
                        :y="towerBlindElevationLayout(tower).doorY"
                        :width="towerBlindElevationLayout(tower).doorWidthPx"
                        :height="towerBlindElevationLayout(tower).doorH"
                        class="elevation-door-face"
                        :class="{ selected: selectionStore.selectedTowerId === tower.id }"
                        @click.stop="selectionStore.selectTower(tower.id)"
                      />

                      <!-- Glass Door Inner Rectangle -->
                      <template v-if="isCabinetWithDoors(tower) && tower.isGlassDoor">
                        <rect
                          v-for="(glassRect, gIdx) in getGlassDoorRects(tower)"
                          :key="`blind-glass-${tower.id}-${gIdx}`"
                          :x="glassRect.x"
                          :y="glassRect.y"
                          :width="glassRect.width"
                          :height="glassRect.height"
                          class="elevation-glass-door-pane"
                          pointer-events="none"
                        />
                      </template>

                      <!-- Split line dividing door/opening and blind panel -->
                      <line
                        :x1="towerBlindElevationLayout(tower).splitX"
                        :y1="towerBlindElevationLayout(tower).doorY"
                        :x2="towerBlindElevationLayout(tower).splitX"
                        :y2="towerBlindElevationLayout(tower).doorY + towerBlindElevationLayout(tower).doorH"
                        class="elevation-door-center-split"
                        pointer-events="none"
                      />

                      <template v-if="isCabinetWithDoors(tower)">
                        <!-- Horizontal Dashed Lines for Shelves Behind Door (in door area) -->
                        <g
                          v-for="(shelf, sIdx) in getTowerAccessoriesLayout(tower).shelves"
                          :key="`blind-door-shelf-${sIdx}`"
                        >
                          <line
                            :x1="towerBlindElevationLayout(tower).doorX"
                            :y1="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale"
                            :x2="towerBlindElevationLayout(tower).doorX + towerBlindElevationLayout(tower).doorWidthPx"
                            :y2="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale"
                            class="elevation-door-shelf-line"
                            pointer-events="none"
                          />
                        </g>

                        <!-- Diagonal Dashed Lines (Arrow / Door swing indicator) -->
                        <template v-if="towerBlindElevationLayout(tower).effectiveHinge === 'right'">
                          <!-- Right Hinge: Vertex meets on right edge of door (Blind Right default) -->
                          <line
                            :x1="towerBlindElevationLayout(tower).doorX"
                            :y1="towerBlindElevationLayout(tower).doorY"
                            :x2="towerBlindElevationLayout(tower).doorX + towerBlindElevationLayout(tower).doorWidthPx"
                            :y2="towerBlindElevationLayout(tower).doorY + (towerBlindElevationLayout(tower).doorH / 2)"
                            class="elevation-door-hinge-line"
                            pointer-events="none"
                          />
                          <line
                            :x1="towerBlindElevationLayout(tower).doorX"
                            :y1="towerBlindElevationLayout(tower).doorY + towerBlindElevationLayout(tower).doorH"
                            :x2="towerBlindElevationLayout(tower).doorX + towerBlindElevationLayout(tower).doorWidthPx"
                            :y2="towerBlindElevationLayout(tower).doorY + (towerBlindElevationLayout(tower).doorH / 2)"
                            class="elevation-door-hinge-line"
                            pointer-events="none"
                          />
                        </template>
                        <template v-else>
                          <!-- Left Hinge: Vertex meets on left edge of door (Blind Left default) -->
                          <line
                            :x1="towerBlindElevationLayout(tower).doorX + towerBlindElevationLayout(tower).doorWidthPx"
                            :y1="towerBlindElevationLayout(tower).doorY"
                            :x2="towerBlindElevationLayout(tower).doorX"
                            :y2="towerBlindElevationLayout(tower).doorY + (towerBlindElevationLayout(tower).doorH / 2)"
                            class="elevation-door-hinge-line"
                            pointer-events="none"
                          />
                          <line
                            :x1="towerBlindElevationLayout(tower).doorX + towerBlindElevationLayout(tower).doorWidthPx"
                            :y1="towerBlindElevationLayout(tower).doorY + towerBlindElevationLayout(tower).doorH"
                            :x2="towerBlindElevationLayout(tower).doorX"
                            :y2="towerBlindElevationLayout(tower).doorY + (towerBlindElevationLayout(tower).doorH / 2)"
                            class="elevation-door-hinge-line"
                            pointer-events="none"
                          />
                        </template>
                      </template>

                      <!-- Blind / Bridge width in the blind panel -->
                      <text
                        :x="towerBlindElevationLayout(tower).blindX + (towerBlindElevationLayout(tower).blindWidthPx / 2)"
                        :y="towerBlindElevationLayout(tower).doorY + (towerBlindElevationLayout(tower).doorH * 0.75)"
                        class="elevation-door-label-middle"
                      >
                        {{ towerBlindElevationLayout(tower).panelLabel || 'Blind' }} {{ formatLength(towerBlindElevationLayout(tower).blindWidth) }}
                      </text>
                    </template>

                    <!-- Standard Cabinet with Doors -->
                    <template v-else>
                    <rect
                      :x="towerElevationRect(tower).x"
                      :y="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                      :width="(tower.doorWidth || tower.width) * elevationLayout.scale"
                      :height="(tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale"
                      class="elevation-door-face"
                      :class="{ selected: selectionStore.selectedTowerId === tower.id }"
                      @click.stop="selectionStore.selectTower(tower.id)"
                    />
                    
                    <!-- Glass Door Inner Rectangle(s) -->
                    <template v-if="tower.isGlassDoor">
                      <rect
                        v-for="(glassRect, gIdx) in getGlassDoorRects(tower)"
                        :key="`std-glass-${tower.id}-${gIdx}`"
                        :x="glassRect.x"
                        :y="glassRect.y"
                        :width="glassRect.width"
                        :height="glassRect.height"
                        class="elevation-glass-door-pane"
                        pointer-events="none"
                      />
                    </template>
                    
                    <!-- Horizontal Dashed Lines for Shelves Behind Door -->
                    <g
                      v-for="(shelf, sIdx) in getTowerAccessoriesLayout(tower).shelves"
                      :key="`door-shelf-${sIdx}`"
                    >
                      <line
                        :x1="elevationLayout.wallX + shelf.x * elevationLayout.scale"
                        :y1="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale"
                        :x2="elevationLayout.wallX + (shelf.x + shelf.w) * elevationLayout.scale"
                        :y2="elevationLayout.wallY + (elevationLayout.roomHeightCm - (shelf.y + shelf.h)) * elevationLayout.scale"
                        class="elevation-door-shelf-line"
                        pointer-events="none"
                      />
                    </g>
                    
                    <!-- Diagonal Dashed Lines (Hinge indicator) -->
                    <template v-if="tower.doorCount === 2">
                      <!-- Left Door: Center to Top-Left and Bottom-Left -->
                      <line
                        :x1="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <line
                        :x1="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <!-- Right Door: Center to Top-Right and Bottom-Right -->
                      <line
                        :x1="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <line
                        :x1="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <!-- Center Solid Line -->
                      <line
                        :x1="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x + (((tower.doorWidth || tower.width) / 2) * elevationLayout.scale)"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale)"
                        class="elevation-door-center-split"
                        pointer-events="none"
                      />
                    </template>
                    <template v-else-if="tower.doorHinge === 'right'">
                      <line
                        :x1="towerElevationRect(tower).x"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <line
                        :x1="towerElevationRect(tower).x"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                    </template>
                    <template v-else>
                      <line
                        :x1="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                      <line
                        :x1="towerElevationRect(tower).x + ((tower.doorWidth || tower.width) * elevationLayout.scale)"
                        :y1="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale)"
                        :x2="towerElevationRect(tower).x"
                        :y2="towerElevationRect(tower).y + ((tower.height - 4.5 - (tower.doorHeight || (tower.height - 4.5))) * elevationLayout.scale) + ((tower.doorHeight || (tower.height - 4.5)) * elevationLayout.scale / 2)"
                        class="elevation-door-hinge-line"
                        pointer-events="none"
                      />
                    </template>
                    </template>
                  </g>
                  </template>

                  <!-- Custom Part Solid Block (L-Hor, L-Vert, Toe kick, Panel, Filler) -->
                  <template v-else>
                    <rect
                      :x="towerElevationRect(tower).x"
                      :y="towerElevationRect(tower).y"
                      :width="towerElevationRect(tower).width"
                      :height="towerElevationRect(tower).height"
                      class="elevation-carcass-panel"
                    />
                    <text
                      :x="towerElevationRect(tower).x + towerElevationRect(tower).width / 2"
                      :y="towerElevationRect(tower).y + towerElevationRect(tower).height / 2"
                      class="elevation-door-label-top"
                      text-anchor="middle"
                      dominant-baseline="central"
                      pointer-events="none"
                    >
                      {{ formatElevationPartLabel(tower) }}
                    </text>
                  </template>

                </g>

                <!-- Selection Highlight Overlay for Selected Cabinet -->
                <template
                  v-for="tower in activeElevationTowers"
                  :key="`highlight-${tower.id}`"
                >
                  <rect
                    v-if="selectionStore.selectedTowerId === tower.id"
                    :x="towerElevationRect(tower).x - 2"
                    :y="towerElevationRect(tower).y - 2"
                    :width="towerElevationRect(tower).width + 4"
                    :height="towerElevationRect(tower).height + 4"
                    class="elevation-tower-selection-highlight"
                    pointer-events="none"
                  />
                </template>

                <!-- Cross-section zones: areas blocked by towers on adjacent walls -->
                <g
                  v-for="zone in adjacentTowerBlockedZones"
                  :key="`adj-zone-${zone.side}`"
                  class="adj-tower-blocked-zone"
                  pointer-events="none"
                >
                  <!-- Filled semi-transparent red zone -->
                  <rect
                    :x="
                      zone.side === 'start'
                        ? elevationLayout.wallX
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          zone.depthCm * elevationLayout.scale
                    "
                    :y="elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm) * elevationLayout.scale"
                    :width="zone.depthCm * elevationLayout.scale"
                    :height="zone.heightCm * elevationLayout.scale"
                    fill="url(#adj-tower-hatch)"
                    opacity="0.55"
                  />
                  <!-- Solid red border on the inner edge of the zone -->
                  <line
                    :x1="
                      zone.side === 'start'
                        ? elevationLayout.wallX +
                          zone.depthCm * elevationLayout.scale
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          zone.depthCm * elevationLayout.scale
                    "
                    :y1="elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm) * elevationLayout.scale"
                    :x2="
                      zone.side === 'start'
                        ? elevationLayout.wallX +
                          zone.depthCm * elevationLayout.scale
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          zone.depthCm * elevationLayout.scale
                    "
                    :y2="elevationLayout.wallY + elevationLayout.wallHeightPx - zone.bottomCm * elevationLayout.scale"
                    stroke="rgba(239,68,68,0.9)"
                    stroke-width="2"
                    stroke-dasharray="6,3"
                  />
                  <!-- Solid red border on the top edge of the zone -->
                  <line
                    :x1="
                      zone.side === 'start'
                        ? elevationLayout.wallX
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          zone.depthCm * elevationLayout.scale
                    "
                    :y1="elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm) * elevationLayout.scale"
                    :x2="
                      zone.side === 'start'
                        ? elevationLayout.wallX +
                          zone.depthCm * elevationLayout.scale
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx
                    "
                    :y2="elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm) * elevationLayout.scale"
                    stroke="rgba(239,68,68,0.9)"
                    stroke-width="2"
                    stroke-dasharray="6,3"
                  />
                  <!-- Label showing blocked depth -->
                  <text
                    :x="
                      zone.side === 'start'
                        ? elevationLayout.wallX +
                          (zone.depthCm * elevationLayout.scale) / 2
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          (zone.depthCm * elevationLayout.scale) / 2
                    "
                    :y="
                      elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm / 2) * elevationLayout.scale -
                      12
                    "
                    text-anchor="middle"
                    dominant-baseline="middle"
                    fill="rgba(239,68,68,0.95)"
                    font-size="10"
                    font-weight="700"
                    transform-origin="center"
                  >
                    Blocked
                  </text>
                  <text
                    :x="
                      zone.side === 'start'
                        ? elevationLayout.wallX +
                          (zone.depthCm * elevationLayout.scale) / 2
                        : elevationLayout.wallX +
                          elevationLayout.wallWidthPx -
                          (zone.depthCm * elevationLayout.scale) / 2
                    "
                    :y="
                      elevationLayout.wallY + elevationLayout.wallHeightPx - (zone.bottomCm + zone.heightCm / 2) * elevationLayout.scale +
                      4
                    "
                    text-anchor="middle"
                    dominant-baseline="middle"
                    fill="rgba(239,68,68,0.85)"
                    font-size="9"
                    font-weight="600"
                  >
                    {{ formatLength(zone.labelCm) }}
                  </text>
                </g>
              </svg>

              <!-- Elevation info bar -->
              <div class="elevation-info-bar">
                <!-- Selected tower chip -->
                <template
                  v-if="
                    selectionStore.selectedTowerId &&
                    activeElevationTowers.find(
                      (t) => t.id === selectionStore.selectedTowerId,
                    )
                  "
                >
                  <div class="elev-info-chip tower-chip">
                    <span class="elev-info-icon">&#9635;</span>
                    <span class="elev-info-label">{{
                      activeElevationTowers.find(
                        (t) => t.id === selectionStore.selectedTowerId,
                      )!.label
                    }}</span>
                    <span class="elev-info-sep">&middot;</span>
                    <span class="elev-info-value">{{
                      formatLength(
                        activeElevationTowers.find(
                          (t) => t.id === selectionStore.selectedTowerId,
                        )!.width,
                      )
                    }}</span>
                    <span class="elev-info-dim-sep">&times;</span>
                    <span class="elev-info-value">{{
                      formatLength(
                        activeElevationTowers.find(
                          (t) => t.id === selectionStore.selectedTowerId,
                        )!.depth,
                      )
                    }}</span>
                    <span class="elev-info-sep">&middot;</span>
                    <span class="elev-info-seg"
                      ><span class="elev-seg-label">E</span>
                      {{
                        formatLength(
                          activeElevationTowers.find(
                            (t) => t.id === selectionStore.selectedTowerId,
                          )!.elevation ?? 0,
                        )
                      }}</span
                    >
                  </div>
                </template>
                <!-- Selected item L/R/E chip -->
                <template v-if="selectedDoorWindowItem">
                  <div class="elev-info-chip clearance-chip">
                    <span class="elev-info-icon">&#8596;</span>
                    <span class="elev-info-seg"
                      ><span class="elev-seg-label">L</span>
                      {{
                        formatPositionInches(
                          selectedDoorWindowItem.leftPosition,
                        )
                      }}"</span
                    >
                    <span class="elev-info-sep">&middot;</span>
                    <span class="elev-info-seg"
                      ><span class="elev-seg-label">R</span>
                      {{
                        formatPositionInches(
                          selectedDoorWindowItem.rightPosition,
                        )
                      }}"</span
                    >
                    <span class="elev-info-sep">&middot;</span>
                    <span class="elev-info-seg"
                      ><span class="elev-seg-label">E</span>
                      {{
                        formatPositionInches(selectedDoorWindowItem.elevation)
                      }}"</span
                    >
                  </div>
                </template>
                <!-- Fallback when nothing selected -->
                <span
                  v-if="
                    !selectionStore.selectedTowerId && !selectedDoorWindowItem
                  "
                  class="elev-info-hint"
                >
                  Click a tower or opening to inspect
                </span>
              </div>

              <div
                class="elevation-measurements-panel"
                data-testid="elevation-measurements-panel"
              >
                <template v-if="elevationOrderMetrics">
                  <h5 class="elevation-measurements-title">
                    Order Measurements
                  </h5>
                  <p class="elevation-measurements-row">
                    Left Gap:
                    {{ formatLength(elevationOrderMetrics.leftGapCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Right Gap:
                    {{ formatLength(elevationOrderMetrics.rightGapCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Nearest Opening:
                    {{
                      elevationOrderMetrics.nearestOpeningGapCm === null
                        ? "N/A"
                        : formatLength(
                            elevationOrderMetrics.nearestOpeningGapCm,
                          )
                    }}
                  </p>
                  <p class="elevation-measurements-row">
                    Total Closet Width:
                    {{ formatLength(elevationOrderMetrics.totalWidthCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Unit Widths:
                    {{
                      elevationOrderMetrics.unitWidthsCm
                        .map((v) => formatLength(v))
                        .join(" | ")
                    }}
                  </p>
                  <p class="elevation-measurements-row">
                    Top Clearance:
                    {{ formatLength(elevationOrderMetrics.topClearanceCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Bottom Elevation:
                    {{ formatLength(elevationOrderMetrics.bottomCm) }}
                  </p>
                </template>

                <template v-else-if="elevationOpeningMetrics">
                  <h5 class="elevation-measurements-title">
                    Opening Measurements
                  </h5>
                  <p class="elevation-measurements-row">
                    Type: {{ elevationOpeningMetrics.label }}
                  </p>
                  <p class="elevation-measurements-row">
                    Width x Height:
                    {{ formatLength(elevationOpeningMetrics.widthCm) }} x
                    {{ formatLength(elevationOpeningMetrics.heightCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Left Gap:
                    {{ formatLength(elevationOpeningMetrics.leftGapCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Right Gap:
                    {{ formatLength(elevationOpeningMetrics.rightGapCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Top Clearance:
                    {{ formatLength(elevationOpeningMetrics.topClearanceCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Bottom Elevation:
                    {{ formatLength(elevationOpeningMetrics.bottomCm) }}
                  </p>
                </template>

                <template v-else-if="elevationWallContextMetrics">
                  <h5 class="elevation-measurements-title">Wall Context</h5>
                  <p class="elevation-measurements-row">
                    Wall Width:
                    {{ formatLength(elevationWallContextMetrics.wallLengthCm) }}
                  </p>
                  <p class="elevation-measurements-row">
                    Usable Width:
                    {{
                      formatLength(elevationWallContextMetrics.usableWidthCm)
                    }}
                  </p>
                  <p class="elevation-measurements-row">
                    Blocked Left:
                    <template v-if="elevationWallContextMetrics.blockedLeftHeightCm > 0">
                      {{ formatLength(elevationWallContextMetrics.blockedLeftCm).replace('"', '') }}"W;
                      {{ formatLength(elevationWallContextMetrics.blockedLeftHeightCm).replace('"', '') }}"H
                    </template>
                    <template v-else>
                      {{
                        formatLength(elevationWallContextMetrics.blockedLeftCm)
                      }}
                    </template>
                  </p>
                  <p class="elevation-measurements-row">
                    Blocked Right:
                    <template v-if="elevationWallContextMetrics.blockedRightHeightCm > 0">
                      {{ formatLength(elevationWallContextMetrics.blockedRightCm).replace('"', '') }}"W;
                      {{ formatLength(elevationWallContextMetrics.blockedRightHeightCm).replace('"', '') }}"H
                    </template>
                    <template v-else>
                      {{
                        formatLength(elevationWallContextMetrics.blockedRightCm)
                      }}
                    </template>
                  </p>
                  <p class="elevation-measurements-row">
                    Openings: {{ elevationWallContextMetrics.openingCount }}
                  </p>
                  <p class="elevation-measurements-row">
                    Closet Units: {{ elevationWallContextMetrics.closetCount }}
                  </p>
                </template>
              </div>
            </template>

            <div v-else class="elevation-empty">
              Selected wall is no longer available.
            </div>
          </div>
        </div>

        <!-- Hint overlay -->
        <div
          class="canvas-hint"
          v-if="!showElevationOverlay && !props.elevationOnly && isDrawing"
        >
          Click to place vertices · Click near first point to close · Esc to
          finish
        </div>
        <div
          class="canvas-hint"
          v-else-if="!showElevationOverlay && !props.elevationOnly && isClosed"
        >
          Click a wall to select and edit · Click empty area to deselect
        </div>
        <div
          class="canvas-hint"
          v-else-if="!showElevationOverlay && !props.elevationOnly"
        >
          Select a preset or click Custom Room to redraw the room
        </div>
      </main>

      <aside v-if="!props.elevationOnly" class="sidebar sidebar-right">
        <div class="sidebar-section">
          <h3 class="sidebar-heading">Wall Options</h3>

          <div class="draw-input-grid">
            <div class="prop-row">
              <label class="prop-label">Wall Height</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(roomStore.height)
                "
                @change="onDrawHeightInput"
                @blur="onDrawHeightInput"
                @keyup.enter="onDrawHeightInput"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Wall Thickness</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="formatTo4DecimalsNoRound(drawWallThicknessInput)"
                @change="onDrawThicknessInput"
                @blur="onDrawThicknessInput"
                @keyup.enter="onDrawThicknessInput"
              />
            </div>
          </div>

          <div v-if="selectedWall" class="wall-props">
            <h4 class="sidebar-subheading">Wall {{ selectedWall.label }}</h4>

            <p v-if="canAddWallFromSelectedWall" class="draw-hint">
              Click <strong>Add Wall</strong> to continue from the selected wall
              endpoint.
            </p>

            <button
              v-if="canAddWallFromSelectedWall"
              type="button"
              class="sidebar-action-btn draw-btn"
              @click="continueDrawing"
            >
              Add Wall
            </button>

            <div class="prop-row">
              <label class="prop-label">Label</label>
              <input
                class="prop-input"
                :value="selectedWall.label"
                @change="
                  (e: Event) =>
                    roomStore.updateWallProps(selectedWall!.id, {
                      label: (e.target as HTMLInputElement).value,
                    })
                "
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Length</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(selectedWall.length)
                "
                @change="onSelectedWallLengthInput"
                @blur="onSelectedWallLengthInput"
                @keyup.enter="onSelectedWallLengthInput"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Height</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(roomStore.height)
                "
                @change="onDrawHeightInput"
                @blur="onDrawHeightInput"
                @keyup.enter="onDrawHeightInput"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Thickness</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="formatTo4DecimalsNoRound(selectedWall.thickness)"
                @change="
                  (e: Event) => {
                    const target = e.target as HTMLInputElement;
                    const val = snapTo16th(clampDrawThickness(parseFractionInput(target.value)));
                    roomStore.updateWallProps(selectedWall!.id, { thickness: val });
                    target.value = formatTo4DecimalsNoRound(selectedWall!.thickness);
                  }
                "
                @blur="
                  (e: Event) => {
                    const target = e.target as HTMLInputElement;
                    const val = snapTo16th(clampDrawThickness(parseFractionInput(target.value)));
                    roomStore.updateWallProps(selectedWall!.id, { thickness: val });
                    target.value = formatTo4DecimalsNoRound(selectedWall!.thickness);
                  }
                "
                @keyup.enter="
                  (e: Event) => {
                    const target = e.target as HTMLInputElement;
                    const val = snapTo16th(clampDrawThickness(parseFractionInput(target.value)));
                    roomStore.updateWallProps(selectedWall!.id, { thickness: val });
                    target.value = formatTo4DecimalsNoRound(selectedWall!.thickness);
                  }
                "
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">{{
                isClosed ? "Rotate Room" : "Angle"
              }}</label>
              <div class="angle-controls">
                <button
                  type="button"
                  class="angle-btn"
                  @click="rotateSelectedWall(-1)"
                  title="Rotate -1°"
                >
                  -1°
                </button>
                <input
                  class="prop-input angle-input"
                  type="number"
                  step="1"
                  :value="selectedWallAngleDeg"
                  @change="onSelectedWallAngleInput"
                />
                <button
                  type="button"
                  class="angle-btn"
                  @click="rotateSelectedWall(1)"
                  title="Rotate +1°"
                >
                  +1°
                </button>
              </div>
            </div>

            <div class="prop-row">
              <label class="prop-label">Visible</label>
              <input
                type="checkbox"
                :checked="selectedWall.visible"
                @change="
                  (e: Event) =>
                    roomStore.updateWallProps(selectedWall!.id, {
                      visible: (e.target as HTMLInputElement).checked,
                    })
                "
              />
            </div>

            <button
              type="button"
              class="sidebar-action-btn draw-btn"
              data-testid="open-elevation-btn"
              @click="openElevationForSelectedWall"
            >
              Elevation
            </button>

            <button
              type="button"
              class="sidebar-action-btn draw-btn"
              data-testid="add-elevation-closet-btn"
              :disabled="!canAddElevationClosetForSelectedWall"
              @click="addElevationClosetBlockForSelectedWall"
            >
              Add Closet Unit
            </button>

            <button
              v-if="selectedElevationClosetForSelectedWall"
              type="button"
              class="sidebar-action-btn delete-wall-btn"
              data-testid="remove-elevation-closet-btn"
              @click="removeSelectedElevationClosetForSelectedWall"
            >
              Remove Selected Unit
            </button>

            <button
              type="button"
              class="sidebar-action-btn draw-btn"
              @click="roomStore.setClosetWall(selectedWall.id)"
            >
              Use As Closet Wall
            </button>

            <button
              type="button"
              class="sidebar-action-btn delete-wall-btn"
              @click.stop.prevent="removeSelectedWall"
            >
              Remove Wall
            </button>
          </div>

          <p v-else class="sidebar-empty-text">
            Select a wall to edit wall properties.
          </p>

          <h4 class="sidebar-subheading">Add Options</h4>
          <div class="item-grid">
            <button class="item-card" @click="addArchItem(DOOR_ITEMS[0]!)">
              <div class="item-icon">🚪</div>
              <span class="item-label">Add Door</span>
            </button>
            <button class="item-card" @click="addArchItem(DECO_ITEMS[0]!)">
              <div class="item-icon">🪟</div>
              <span class="item-label">Add Window</span>
            </button>
          </div>

          <div v-if="selectedDoorWindowItem" class="wall-props">
            <h4 class="sidebar-subheading">
              Selected {{ itemLabel(selectedDoorWindowItem.type) }}
            </h4>

            <div class="prop-row">
              <label class="prop-label">Width</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(
                    selectedDoorWindowItem.width,
                  )
                "
                @change="onSelectedItemSizeInput('width', $event)"
                @blur="onSelectedItemSizeInput('width', $event)"
                @keyup.enter="onSelectedItemSizeInput('width', $event)"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Height</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(
                    selectedDoorWindowItem.height,
                  )
                "
                @change="onSelectedItemSizeInput('height', $event)"
                @blur="onSelectedItemSizeInput('height', $event)"
                @keyup.enter="onSelectedItemSizeInput('height', $event)"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Left Position</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                data-testid="left-position-input"
                :value="
                  formatTo4DecimalsNoRound(
                    Number(selectedDoorWindowItem.leftPosition),
                  )
                "
                @change="onSelectedItemSideInput('leftPosition', $event)"
                @blur="onSelectedItemSideInput('leftPosition', $event)"
                @keyup.enter="onSelectedItemSideInput('leftPosition', $event)"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Right Position</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                data-testid="right-position-input"
                :value="
                  formatTo4DecimalsNoRound(
                    Number(selectedDoorWindowItem.rightPosition),
                  )
                "
                @change="onSelectedItemSideInput('rightPosition', $event)"
                @blur="onSelectedItemSideInput('rightPosition', $event)"
                @keyup.enter="onSelectedItemSideInput('rightPosition', $event)"
              />
            </div>

            <div class="prop-row">
              <label class="prop-label">Elevation</label>
              <input
                class="prop-input"
                type="text"
                inputmode="decimal"
                step="0.0625"
                :value="
                  formatTo4DecimalsNoRound(
                    Number(selectedDoorWindowItem.elevation),
                  )
                "
                @change="onSelectedItemElevationInput($event)"
                @blur="onSelectedItemElevationInput($event)"
                @keyup.enter="onSelectedItemElevationInput($event)"
              />
            </div>
          </div>
        </div>
      </aside>
    </div>

    <Teleport to="body">
      <div
        v-if="showPresetReplaceDialog"
        class="dialog-overlay"
        @click.self="cancelQuickPresetReplacement"
      >
        <div class="dialog-box">
          <h3 class="dialog-title">Replace Current Layout?</h3>
          <p class="dialog-desc">
            Applying a quick preset will replace existing walls and architecture
            items in this room.
          </p>

          <div class="dialog-actions">
            <button
              class="dialog-btn cancel"
              @click="cancelQuickPresetReplacement"
            >
              Cancel
            </button>
            <button
              class="dialog-btn apply"
              @click="confirmQuickPresetReplacement"
            >
              Replace Layout
            </button>
          </div>
        </div>
      </div>

      <!-- Enter Closet Name Dialog -->
      <div
        v-if="showClosetNameDialog"
        class="dialog-overlay"
        @click.self="cancelClosetNameDialog"
      >
        <div class="dialog-box closet-name-dialog-box">
          <h3 class="dialog-title">Enter Closet Name</h3>
          <p class="dialog-desc">
            Provide a name for this closet to organize and build your design.
          </p>

          <div class="dialog-input-group">
            <input
              ref="closetNameInputRef"
              v-model="closetNameInput"
              type="text"
              class="dialog-text-input"
              placeholder="Enter closet name"
              @keydown.enter.prevent="confirmClosetNameAndProceed"
              @keydown.esc="cancelClosetNameDialog"
            />
          </div>

          <div class="dialog-actions">
            <button
              class="dialog-btn cancel"
              @click="cancelClosetNameDialog"
            >
              Cancel
            </button>
            <button
              class="dialog-btn apply"
              :disabled="!closetNameInput.trim()"
              @click="confirmClosetNameAndProceed"
            >
              Proceed
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.floorplan-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #0b1220;
  color: #e2e8f0;
}

.floorplan-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* Sidebars */
.sidebar {
  width: 240px;
  flex-shrink: 0;
  overflow-y: auto;
  border-color: rgba(255, 255, 255, 0.06);
  background: rgba(15, 23, 42, 0.6);
  padding: 16px 12px;
}

.sidebar-left {
  border-right: 1px solid rgba(255, 255, 255, 0.06);
}

.sidebar-right {
  border-left: 1px solid rgba(255, 255, 255, 0.06);
}

@media (min-width: 1024px) {
  .sidebar-left {
    order: 2;
    border-right: none;
    border-left: 1px solid rgba(255, 255, 255, 0.06);
  }

  .floorplan-canvas-area {
    order: 1;
  }

  .sidebar-right {
    order: 0;
    border-left: none;
    border-right: 1px solid rgba(255, 255, 255, 0.06);
  }
}

.sidebar-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sidebar-heading {
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #94a3b8;
  margin: 0;
}

.sidebar-subheading {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  margin: 8px 0 0;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.sidebar-action-btn {
  padding: 8px 12px;
  border: 1px solid rgba(251, 191, 36, 0.2);
  border-radius: 8px;
  background: rgba(251, 191, 36, 0.08);
  color: #fbbf24;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}

.sidebar-action-btn:hover {
  background: rgba(251, 191, 36, 0.15);
  border-color: rgba(251, 191, 36, 0.35);
}

.sidebar-action-btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  background: rgba(148, 163, 184, 0.08);
  border-color: rgba(148, 163, 184, 0.2);
  color: #94a3b8;
}

.preset-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preset-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.38);
  color: #cbd5e1;
  cursor: pointer;
  transition: all 0.15s;
}

.preset-card:hover {
  border-color: rgba(251, 191, 36, 0.35);
  background: rgba(51, 65, 85, 0.72);
}

.preset-card.active {
  border-color: rgba(251, 191, 36, 0.6);
  background: rgba(251, 191, 36, 0.14);
}

.preset-title {
  font-size: 11px;
  font-weight: 700;
  color: #f1f5f9;
}

.preset-desc {
  font-size: 10px;
  color: #94a3b8;
  line-height: 1.35;
}

.resize-lock-group {
  display: flex;
  gap: 6px;
}

.lock-btn {
  flex: 1;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.46);
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 600;
  padding: 7px 6px;
  cursor: pointer;
  transition: all 0.15s;
}

.lock-btn:hover {
  border-color: rgba(251, 191, 36, 0.38);
  color: #f1f5f9;
}

.lock-btn.active {
  border-color: rgba(251, 191, 36, 0.7);
  background: rgba(251, 191, 36, 0.18);
  color: #fbbf24;
}

/* Item grid */
.item-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.item-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.4);
  cursor: pointer;
  transition: all 0.15s;
  color: inherit;
  font-family: inherit;
}

.item-card:hover {
  border-color: rgba(255, 255, 255, 0.15);
  background: rgba(30, 41, 59, 0.7);
  transform: translateY(-1px);
}

.item-icon {
  font-size: 20px;
}

.item-label {
  font-size: 9px;
  color: #94a3b8;
  text-align: center;
  line-height: 1.2;
}

.quick-wall-badge {
  pointer-events: none;
}

/* Canvas area */
.floorplan-canvas-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  background:
    radial-gradient(
      ellipse at center,
      rgba(15, 23, 42, 0) 0%,
      rgba(2, 6, 23, 0.5) 100%
    ),
    linear-gradient(180deg, #0f172a 0%, #0b1220 100%);
}

.canvas-container {
  width: 80%;
  max-width: 600px;
  aspect-ratio: 1;
  position: relative;
  overflow: hidden;
  border-radius: 12px;
}

.canvas-container.elevation-mode {
  width: 96%;
  max-width: 1080px;
  aspect-ratio: 16 / 10;
}

.floorplan-svg {
  width: 100%;
  height: 100%;
}

.elevation-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: 1fr 260px;
  grid-template-rows: auto 1fr;
  gap: 8px;
  padding: 10px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 12px;
  background: linear-gradient(
    180deg,
    rgba(2, 6, 23, 0.96) 0%,
    rgba(15, 23, 42, 0.96) 100%
  );
}

.elevation-header {
  grid-column: 1 / 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.elevation-title {
  margin: 0;
  font-size: 13px;
  color: #e2e8f0;
  letter-spacing: 0.02em;
}

.elevation-close-btn {
  border: 1px solid rgba(96, 165, 250, 0.35);
  border-radius: 8px;
  background: rgba(96, 165, 250, 0.12);
  color: #93c5fd;
  font-size: 11px;
  font-weight: 600;
  padding: 6px 10px;
  cursor: pointer;
}

.elevation-close-btn:hover {
  background: rgba(96, 165, 250, 0.2);
  border-color: rgba(96, 165, 250, 0.5);
}

.elevation-svg {
  grid-column: 1;
  grid-row: 2;
  width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background:
    repeating-linear-gradient(
      0deg,
      rgba(148, 163, 184, 0.07) 0,
      rgba(148, 163, 184, 0.07) 1px,
      transparent 1px,
      transparent 24px
    ),
    linear-gradient(180deg, #0f172a 0%, #0b1220 100%);
}

.elevation-wall {
  fill: rgba(212, 201, 184, 0.2);
  stroke: #cbd5e1;
  stroke-width: 1;
  rx: 2;
}

.elevation-floor-line {
  stroke: #fbbf24;
  stroke-width: 1.5;
  stroke-dasharray: 4, 3;
}

.elevation-connected-band {
  fill: rgba(148, 163, 184, 0.28);
  stroke: rgba(100, 116, 139, 0.75);
  stroke-width: 1;
  stroke-dasharray: 3, 2;
}

.elevation-dim {
  fill: #cbd5e1;
  font-size: 12px;
  font-weight: 700;
}

.elevation-item {
  cursor: grab;
}

.elevation-item-rect {
  fill: rgba(14, 165, 233, 0.6);
  stroke: rgba(186, 230, 253, 0.9);
  stroke-width: 1;
  rx: 3;
}

.elevation-item.selected .elevation-item-rect {
  fill: rgba(14, 165, 233, 0.85);
  stroke: #fbbf24;
  stroke-width: 1.6;
}

.elevation-item-label {
  fill: #e2e8f0;
  font-size: 11px;
  font-weight: 600;
}

.elevation-item-meta {
  fill: #93c5fd;
  font-size: 10px;
  font-weight: 600;
}

.elevation-closet {
  cursor: grab;
}

.elevation-closet-rect {
  fill: rgba(59, 130, 246, 0.34);
  stroke: rgba(147, 197, 253, 0.95);
  stroke-width: 1.2;
  rx: 3;
}

.elevation-closet.selected .elevation-closet-rect {
  fill: rgba(59, 130, 246, 0.45);
  stroke: #fbbf24;
  stroke-width: 1.8;
}

.elevation-closet-label {
  fill: #dbeafe;
  font-size: 11px;
  font-weight: 700;
}

.elevation-closet-handles {
  pointer-events: all;
}

.elevation-closet-handle {
  fill: #fbbf24;
  stroke: #0f172a;
  stroke-width: 1.2;
}

.elevation-closet-handle:hover {
  fill: #fde68a;
}

.elevation-closet-handle-width {
  cursor: ew-resize;
}

.elevation-closet-handle-height {
  cursor: ns-resize;
}

.elevation-closet-handle-corner {
  cursor: nwse-resize;
}

.elevation-measurements-panel {
  grid-column: 2;
  grid-row: 2;
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 10px;
  padding: 8px 10px;
  background: rgba(15, 23, 42, 0.78);
  overflow: auto;
}

@media (max-width: 1100px) {
  .canvas-container.elevation-mode {
    width: 92%;
    max-width: 860px;
    aspect-ratio: 4 / 3;
  }

  .elevation-overlay {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr auto;
  }

  .elevation-header {
    grid-column: 1;
  }

  .elevation-svg {
    grid-column: 1;
    grid-row: 2;
  }

  .elevation-measurements-panel {
    grid-column: 1;
    grid-row: 3;
  }
}

.elevation-measurements-title {
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 700;
  color: #e2e8f0;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.elevation-measurements-row {
  margin: 2px 0;
  font-size: 11px;
  color: #cbd5e1;
  line-height: 1.3;
}

.elevation-resize-handles {
  pointer-events: all;
}

.elevation-handle {
  fill: #fbbf24;
  stroke: #0f172a;
  stroke-width: 1.2;
}

.elevation-handle:hover {
  fill: #fde68a;
}

.elevation-handle-width {
  cursor: ew-resize;
}

.elevation-handle-height {
  cursor: ns-resize;
}

.elevation-handle-corner {
  cursor: nwse-resize;
}

.elevation-empty {
  flex: 1;
  display: grid;
  place-items: center;
  color: #94a3b8;
  font-size: 13px;
}

.resize-handle {
  cursor: pointer;
  transition: all 0.15s;
}

.resize-handle:hover {
  r: 7;
  fill: #f59e0b;
}

.canvas-hint {
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 99px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.06);
  font-size: 12px;
  color: #64748b;
  pointer-events: none;
}

/* Swatch UI */
.option-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.option-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.swatch-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.swatch-btn {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  border: 2px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: all 0.15s;
}

.swatch-btn:hover {
  border-color: rgba(255, 255, 255, 0.3);
  transform: scale(1.08);
}

.swatch-btn.active {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.3);
}

.swatch-labeled {
  width: 28px;
  height: 28px;
}

.swatch-none-label {
  font-size: 14px;
  color: #64748b;
}

/* ─── Draw Walls Mode ───────────────────────────────────────────────── */
.mode-toggle {
  display: flex;
  gap: 4px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.06);
  padding: 3px;
}

.mode-btn {
  flex: 1;
  padding: 8px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}

.mode-btn:hover {
  color: #e2e8f0;
  background: rgba(255, 255, 255, 0.04);
}

.mode-btn.active {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
  box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.25);
}

.draw-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.draw-input-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
}

.draw-btn {
  background: rgba(96, 165, 250, 0.1) !important;
  border-color: rgba(96, 165, 250, 0.2) !important;
  color: #60a5fa !important;
}

.draw-btn:hover {
  background: rgba(96, 165, 250, 0.2) !important;
  border-color: rgba(96, 165, 250, 0.35) !important;
}

.build-closet-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid rgba(251, 191, 36, 0.35);
  border-radius: 8px;
  background: linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%);
  color: #0f172a;
  font-size: 13px;
  font-weight: 800;
  text-decoration: none;
  cursor: pointer;
  transition:
    transform 0.15s,
    box-shadow 0.15s;
}

.build-closet-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 18px rgba(251, 191, 36, 0.18);
}

.undo-btn {
  background: rgba(239, 68, 68, 0.08) !important;
  border-color: rgba(239, 68, 68, 0.2) !important;
  color: #f87171 !important;
}

.undo-btn:hover {
  background: rgba(239, 68, 68, 0.15) !important;
  border-color: rgba(239, 68, 68, 0.3) !important;
}

.delete-wall-btn {
  margin-top: 8px;
  background: rgba(239, 68, 68, 0.08) !important;
  border-color: rgba(239, 68, 68, 0.2) !important;
  color: #f87171 !important;
}

.delete-wall-btn:hover {
  background: rgba(239, 68, 68, 0.15) !important;
  border-color: rgba(239, 68, 68, 0.3) !important;
}

.draw-hint {
  font-size: 11px;
  color: #64748b;
  line-height: 1.6;
  margin: 0;
  padding: 8px 0;
}

.draw-hint strong {
  color: #22c55e;
}

.draw-hint-accent {
  color: #22c55e;
  font-weight: 700;
}

.draw-hint kbd {
  display: inline-block;
  padding: 1px 5px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.05);
  font-size: 10px;
  font-family: monospace;
  color: #e2e8f0;
}

.draw-complete {
  color: #22c55e;
  font-weight: 600;
}

.sidebar-empty-text {
  margin: 0;
  font-size: 12px;
  color: #94a3b8;
  line-height: 1.4;
}

/* Wall properties panel */
.wall-props {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  margin-top: 8px;
}

.prop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.indicator-toggle-row {
  padding-top: 2px;
}

.indicator-toggle {
  width: 16px;
  height: 16px;
  accent-color: #22c55e;
  cursor: pointer;
}

.prop-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  min-width: 60px;
}

.prop-input {
  width: 100px;
  padding: 5px 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.8);
  color: #e2e8f0;
  font-size: 12px;
  font-weight: 500;
  text-align: center;
  outline: none;
  transition: border-color 0.15s;
}

.prop-input:focus {
  border-color: #fbbf24;
}

.prop-value {
  font-size: 12px;
  color: #e2e8f0;
  font-weight: 500;
}

.angle-controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.angle-input {
  width: 62px;
}

.angle-btn {
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.04);
  color: #cbd5e1;
  padding: 4px 6px;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  transition: all 0.15s;
}

.angle-btn:hover {
  border-color: rgba(96, 165, 250, 0.4);
  color: #93c5fd;
}

/* SVG draw canvas */
.draw-canvas {
  cursor: crosshair;
}

.wall-segment {
  cursor: pointer;
  transition:
    fill 0.1s,
    stroke 0.1s;
}

.wall-segment:hover {
  fill: #e8c88a;
  stroke: #f59e0b;
}

.inside-side-area {
  fill: rgba(2, 6, 23, 0.24);
  stroke: none;
  cursor: pointer;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.22));
}

.inside-side-area.preview {
  fill: rgba(2, 6, 23, 0.3);
}

.close-snap {
  filter: drop-shadow(0 0 4px rgba(34, 197, 94, 0.6));
}

.close-indicator {
  animation: pulse-ring 1s ease-in-out infinite;
}

@keyframes pulse-ring {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

.floorplan-body.elevation-only {
  display: flex;
  width: 100%;
  height: 100%;
}
.floorplan-body.elevation-only .floorplan-canvas-area {
  flex: 1;
  width: 100%;
  height: 100%;
}

.floorplan-page.elevation-only-page {
  background: transparent;
  height: 100%;
}
.floorplan-body.elevation-only .floorplan-canvas-area {
  background: transparent;
}

/* Carcass and interior backing */
.elevation-tower-carcass-bg {
  fill: #faedd2; /* light wood color matching door */
}

.elevation-carcass-panel {
  fill: #faedd2;
  stroke: #1e293b;
  stroke-width: 1px;
}

.elevation-carcass-panel-fixed,
.elevation-shelf-fixed {
  fill: #1e293b;
  stroke: #0f172a;
  stroke-width: 1.5px;
}

.elevation-carcass-seam {
  stroke: #0f172a;
  stroke-width: 1.5px;
}

/* Accessory items */
.elevation-shelf {
  fill: #faedd2;
  stroke: #1e293b;
  stroke-width: 1px;
}

.elevation-shelf-pin-line {
  stroke: #1e293b;
  stroke-width: 1px;
  stroke-dasharray: 2, 2;
}

.elevation-rod-bracket {
  fill: #64748b;
  stroke: #334155;
  stroke-width: 0.8px;
}

.elevation-rod-bar {
  fill: url(#chrome-gradient);
  stroke: #334155;
  stroke-width: 0.8px;
  rx: 1px;
}

/* ── Clothes-hanger icons (CDH / CLH) ─────────────────────────────────── */
.elevation-hanger {
  pointer-events: none;
}

.elevation-hanger-hook {
  fill: none;
  stroke: #334155;
  stroke-width: 1px;
}

.elevation-hanger-arm {
  stroke: #334155;
  stroke-width: 1px;
  stroke-linecap: round;
}

.elevation-drawer-face {
  fill: url(#wood-gradient);
  stroke: #451a03;
  stroke-width: 1px;
  rx: 2px;
}

.elevation-drawer-handle {
  fill: url(#chrome-gradient);
  stroke: #334155;
  stroke-width: 0.8px;
  rx: 1px;
}

.elevation-shoe-surface {
  fill: #d7b58c;
  fill-opacity: 0.45;
}

.elevation-shoe-rear-edge {
  stroke: #78350f;
  stroke-width: 1.2px;
}

.elevation-shoe-shelf {
  fill: url(#wood-gradient);
  stroke: #451a03;
  stroke-width: 1.2px;
}

.elevation-shoe-guardrail-bar {
  fill: rgba(255, 255, 255, 0.35);
  stroke: #ffffff;
  stroke-width: 1.2px;
}

.elevation-shoe-guardrail {
  stroke: #ffffff;
  stroke-width: 2px;
  stroke-linecap: round;
}

.elevation-shoe-bracket {
  fill: #cbd5e1;
  stroke: #475569;
  stroke-width: 0.8px;
}

/* Door Face */
.elevation-door-face {
  fill: #faedd2; /* light wood color */
  stroke: #1e293b;
  stroke-width: 1.5px;
  rx: 2px;
  transition: fill 0.2s, stroke 0.2s, stroke-width 0.2s;
  cursor: pointer;
}
.elevation-door-face:hover {
  fill: #fdf6e3;
}

.elevation-glass-door-pane {
  fill: rgba(219, 234, 254, 0.45);
  stroke: #1e293b;
  stroke-width: 1.5px;
  rx: 1px;
}

.elevation-blind-panel {
  fill: #f4e8cf;
}
.elevation-blind-panel:hover {
  fill: #faf2dc;
}

.elevation-door-shelf-line {
  stroke: #64748b;
  stroke-width: 1px;
  stroke-dasharray: 4, 4;
}

.elevation-door-hinge-line {
  stroke: #94a3b8;
  stroke-width: 1.2px;
  stroke-dasharray: 6, 6;
}

.elevation-door-center-split {
  stroke: #1e293b;
  stroke-width: 1.5px;
}

.elevation-door-label-top,
.elevation-door-label-top-right,
.elevation-door-label-middle {
  fill: #0f172a;
  pointer-events: none;
}
.elevation-door-label-top {
  font-size: 10px;
  font-weight: 700;
  text-anchor: middle;
}
.elevation-door-label-top-right {
  font-size: 10px;
  font-weight: 600;
  text-anchor: end;
}
.elevation-door-label-middle {
  font-size: 10px;
  font-weight: 600;
  text-anchor: middle;
}

/* Selection Highlight */
.elevation-tower-selection-highlight {
  fill: rgba(251, 191, 36, 0.12);
  stroke: #fbbf24;
  stroke-width: 2.5px;
  rx: 3px;
  filter: drop-shadow(0 0 6px rgba(251, 191, 36, 0.45));
}



/* Labels */
.elevation-tower-label {
  fill: #cbd5e1;
  font-size: 10px;
  font-weight: 600;
}
</style>
<!-- Unscoped for Teleport -->
<style>
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
}

.dialog-box {
  background: linear-gradient(180deg, #1e293b 0%, #0f172a 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  padding: 28px 32px;
  min-width: 340px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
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

.dialog-input-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 24px;
}

.dialog-input {
  width: 100px;
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.8);
  color: #e2e8f0;
  font-size: 16px;
  font-weight: 600;
  text-align: center;
  outline: none;
  transition: border-color 0.15s;
}

.dialog-input:focus {
  border-color: #fbbf24;
}

.dialog-unit {
  font-size: 14px;
  color: #94a3b8;
  font-weight: 500;
}

.dialog-imperial {
  font-size: 13px;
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

.dialog-btn.cancel:hover {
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

.dialog-btn.apply:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  background: rgba(251, 191, 36, 0.08);
  color: #94a3b8;
}

.closet-name-dialog-box {
  min-width: 380px;
  max-width: 440px;
  width: 100%;
}

.dialog-input-group {
  margin-bottom: 24px;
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

/* ─── Elevation info bar ──────────────────────────────────────────────── */
.elevation-info-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: rgba(10, 16, 30, 0.7);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  min-height: 36px;
  flex-shrink: 0;
}

.elev-info-chip {
  display: flex;
  align-items: center;
  gap: 5px;
  background: rgba(15, 23, 42, 0.9);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 11.5px;
  color: #e2e8f0;
  white-space: nowrap;
}

.elev-info-chip.tower-chip {
  border: 1px solid rgba(251, 191, 36, 0.4);
}

.elev-info-chip.clearance-chip {
  border: 1px solid rgba(148, 163, 184, 0.3);
}

.elev-info-icon {
  font-size: 10px;
  opacity: 0.55;
  margin-right: 1px;
}

.elev-info-label {
  font-weight: 700;
  color: #fbbf24;
}

.elev-info-sep {
  opacity: 0.35;
}

.elev-info-dim-sep {
  opacity: 0.45;
  font-size: 10px;
}

.elev-info-value {
  font-weight: 600;
  color: #f8fafc;
}

.elev-info-seg {
  display: flex;
  align-items: center;
  gap: 3px;
}

.elev-seg-label {
  font-size: 9.5px;
  font-weight: 700;
  color: #94a3b8;
  letter-spacing: 0.04em;
}

.elev-info-hint {
  font-size: 11px;
  color: #475569;
  font-style: italic;
}
</style>
