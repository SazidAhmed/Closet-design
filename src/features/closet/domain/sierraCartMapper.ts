import {
  GRAIN_IDS,
  MATERIAL_IDS,
} from './materials/materialConstants';
import {
  hasCabinetsWithDoors,
  hasGlassDoorCabinets,
  isCabinetTower,
  resolveAutoDoorGrain,
} from '../../../composables/useMaterialHelpers';
import {
  type ClosetCabinetEntry,
  type ClosetCatalogCategory,
  type ClosetCatalogEntry,
} from './closetCatalogs';
import { mapCustomPartDimensions } from './customPartMapper';
import { isBlindCornerCabinet, type Tower } from './types/tower';

export type ResolvedCatalogCabinet = {
  catalog: ClosetCatalogEntry | null;
  cabinet: ClosetCabinetEntry | null;
};

export function hasClosetRodInTower(
  tower: Tower,
  catalog?: { has_closet_rod?: number | boolean } | null,
): boolean {
  if (catalog && catalog.has_closet_rod !== undefined) {
    return Boolean(Number(catalog.has_closet_rod));
  }
  const code = String(tower?.categoryCode || '').toUpperCase();
  if (['CDH', 'CLH', 'CCH', 'CCL'].includes(code)) return true;
  return (
    Array.isArray(tower?.accessories) &&
    tower.accessories.some((a) => a.type === 'rod' && Number(a.count) > 0)
  );
}

export function findCatalogAndCabinetForTower(
  catalogCategories: ClosetCatalogCategory[],
  catalogId?: number,
  cabinetId?: number,
  cabinetCode?: string,
): ResolvedCatalogCabinet {
  if (!Array.isArray(catalogCategories)) {
    return { catalog: null, cabinet: null };
  }

  let matchedCatalog: ClosetCatalogEntry | null = null;
  let matchedCabinet: ClosetCabinetEntry | null = null;

  for (const category of catalogCategories) {
    const pools = [
      ...(category.catalogs || []),
      ...(category.cornerLeftCatalogs || []),
      ...(category.cornerRightCatalogs || []),
    ];

    for (const catalog of pools) {
      if (catalogId && Number(catalog.catalogId) === Number(catalogId)) {
        matchedCatalog = catalog;
      }

      const foundCabinet = (catalog.cabinets || []).find(
        (c) =>
          (cabinetId && Number(c.id) === Number(cabinetId)) ||
          (cabinetCode &&
            String(c.code || '').trim().toLowerCase() ===
              String(cabinetCode).trim().toLowerCase()),
      );

      if (foundCabinet) {
        return { catalog, cabinet: foundCabinet };
      }
    }
  }

  return { catalog: matchedCatalog, cabinet: matchedCabinet };
}

export function resolveCabinetOptionForTower(
  tower: Tower,
  isBridge = false,
): string | null {
  if (isBridge) return null;

  if (tower.doorMode === 'without_doors') {
    return (tower.boxCount ?? 2) === 1 ? 'Single Box' : '2 Boxes (Standard)';
  }

  if (tower.doorMode === 'with_doors') {
    if (isBlindCornerCabinet(tower) || (tower.doorCount ?? 1) === 1) {
      return tower.doorHinge === 'right' ? 'Right Hinge' : 'Left Hinge';
    }
    return null;
  }

  return null;
}

function resolveGlassDoorGrain(materials: any): any {
  return (
    materials?.glass_door_grain ||
    resolveAutoDoorGrain(materials?.glass_door_material_colors, []) ||
    { id: GRAIN_IDS.N_A, title: 'N/A' }
  );
}

export function buildSierraRoomMaterials(materials: any, towers: Tower[] = []): Record<string, any> {
  const hasGlass = hasGlassDoorCabinets(towers);
  const glassOnly = hasGlass && !hasCabinetsWithDoors(towers);

  return {
    box_materials: materials?.box_materials || null,
    box_material_colors: materials?.box_material_colors || null,
    door_types:
      glassOnly
        ? materials?.glass_door_type || { id: MATERIAL_IDS.GLASS_DOOR_TYPE_ID, title: 'Glass Doors' }
        : materials?.door_types || null,
    door_finish_materials:
      glassOnly && materials?.glass_door_materials
        ? materials.glass_door_materials
        : materials?.door_finish_materials || null,
    door_finish_material_colors:
      glassOnly && materials?.glass_door_material_colors
        ? materials.glass_door_material_colors
        : materials?.door_finish_material_colors || null,
    grains:
      glassOnly
        ? resolveGlassDoorGrain(materials)
        : materials?.grains || null,
    glass_or_mirror: hasGlass ? materials?.glass_or_mirror || null : null,
    glass_mirror_type: hasGlass ? materials?.glass_mirror_type || null : null,
    glass_door_materials: hasGlass ? materials?.glass_door_materials || null : null,
    glass_door_material_colors: hasGlass ? materials?.glass_door_material_colors || null : null,
    glass_door_grain: hasGlass ? materials?.glass_door_grain || null : null,
    drawer_types: materials?.drawer_types || null,
    drawer_materials: materials?.drawer_materials || null,
    closet_rod_style: materials?.closet_rod_style || null,
    closet_rod_style_id: materials?.closet_rod_style?.id || null,
    closet_rod_style_title: materials?.closet_rod_style?.title || null,
    closet_rod_style_image: materials?.closet_rod_style?.image || null,
    custom_part_material: materials?.custom_part_material || null,
    custom_part_material_color: materials?.custom_part_material_color || null,
    custom_part_grain: materials?.custom_part_grain || null,
  };
}

function buildItemRoomMaterials(materials: any, useGlassDoor: boolean): Record<string, any> {
  if (useGlassDoor) {
    return {
      ...buildSierraRoomMaterials(materials, []),
      door_types: materials?.glass_door_type || { id: MATERIAL_IDS.GLASS_DOOR_TYPE_ID, title: 'Glass Doors' },
      door_finish_materials: materials?.glass_door_materials || null,
      door_finish_material_colors: materials?.glass_door_material_colors || null,
      grains: resolveGlassDoorGrain(materials),
      glass_or_mirror: materials?.glass_or_mirror || null,
      glass_mirror_type: materials?.glass_mirror_type || null,
      glass_door_materials: materials?.glass_door_materials || null,
      glass_door_material_colors: materials?.glass_door_material_colors || null,
      glass_door_grain: materials?.glass_door_grain || null,
    };
  }
  return buildSierraRoomMaterials(materials, []);
}

export function buildCabinetPricingRequest(params: {
  tower: Tower;
  cabinetId: number;
  materials: any;
  width: number;
  height: number;
  depth: number;
  hasLegs?: boolean;
  isBridge?: boolean;
  catalog?: ClosetCatalogEntry | null;
}): Record<string, any> {
  const { tower, cabinetId, materials, width, height, depth, hasLegs, isBridge = false, catalog } = params;
  const useGlassDoor = !isBridge && tower.doorMode === 'with_doors' && Boolean(tower.isGlassDoor);
  const useRod = !isBridge && hasClosetRodInTower(tower, catalog);

  const doorTypeId = useGlassDoor
    ? MATERIAL_IDS.GLASS_DOOR_TYPE_ID
    : materials?.door_types?.id || null;
  const doorMaterialId = useGlassDoor
    ? materials?.glass_door_materials?.id || null
    : materials?.door_finish_materials?.id || null;
  const doorMaterialColorId = useGlassDoor
    ? materials?.glass_door_material_colors?.id || null
    : materials?.door_finish_material_colors?.id || null;
  const doorGrainId = useGlassDoor
    ? resolveGlassDoorGrain(materials)?.id || GRAIN_IDS.N_A
    : materials?.grains?.id || GRAIN_IDS.N_A;

  return {
    box_material_id: materials?.box_materials?.id || null,
    box_material_color_id: materials?.box_material_colors?.id || null,
    door_type_id: doorTypeId,
    door_material_id: doorMaterialId,
    door_material_color_id: doorMaterialColorId,
    door_grain_id: doorGrainId,
    glass_or_mirror: useGlassDoor ? materials?.glass_or_mirror?.key || null : null,
    glass_mirror_type: useGlassDoor ? materials?.glass_mirror_type?.key || null : null,
    drawer_type_id: materials?.drawer_types?.id || null,
    drawer_material_id: materials?.drawer_materials?.id || null,
    cabinet_id: cabinetId,
    width_of_cabinet: Number(width),
    height_of_cabinet: Number(height),
    depth_of_cabinet: Number(depth),
    remove_doors: false,
    choosen_side: null,
    cabinet_option: resolveCabinetOptionForTower(tower, isBridge),
    has_legs: hasLegs !== undefined ? hasLegs : tower.doorMode === 'with_doors',
    closet_rod_style_id: useRod ? materials?.closet_rod_style?.id || null : null,
    closet_rod_style_title: useRod ? materials?.closet_rod_style?.title || null : null,
  };
}

export function extractCabinetPriceFromResponse(response: any, cabinetCode?: string): number {
  if (!response) return 0;

  if (Array.isArray(response.auto_pricing) && response.auto_pricing.length > 0) {
    const match = cabinetCode
      ? response.auto_pricing.find((a: any) => a?.code === cabinetCode)
      : null;
    const entry = match || response.auto_pricing[0];
    const autoPrice = parseFloat(entry?.new_cabinet_price || 0);
    if (!Number.isNaN(autoPrice) && autoPrice > 0) {
      return Math.round(autoPrice * 100) / 100;
    }
  }

  if (Array.isArray(response.prices) && response.prices.length > 0) {
    const match = cabinetCode
      ? response.prices.find((p: any) => p?.code === cabinetCode)
      : response.prices[0];
    const basePrice = parseFloat(match?.price ?? match?.current_price ?? match?.original_price ?? 0);
    if (!Number.isNaN(basePrice) && basePrice > 0) {
      return Math.round(basePrice * 100) / 100;
    }
  }

  return 0;
}

export function buildCustomPartPricingRequest(params: {
  tower: Tower;
  partDef: any;
  materials: any;
}): Record<string, any> {
  const { tower, partDef, materials } = params;
  const partMat = materials?.custom_part_material;
  const partColor = materials?.custom_part_material_color;
  const mapped = mapCustomPartDimensions({
    partType: tower.partType || partDef?.title,
    width: tower.width,
    height: tower.height,
    depth: tower.depth,
    partDef,
  });

  return {
    width: String(mapped.width ?? 0),
    height: String(mapped.height ?? 0),
    depth: String(mapped.depth ?? 0),
    parts_id: String(partDef.id),
    material_id: String(partMat?.material_id ?? partMat?.id ?? ''),
    part_material_color_id: String(partColor?.id ?? '1'),
    part_title: String(
      mapped.isConvertedLShape
        ? mapped.targetPartTitle
        : partDef.title || mapped.targetPartTitle || 'Custom Part',
    ),
    custom_multiplier_input: '1',
    custom_multiplier_dropdown: null,
    material_id_2: '0',
    width_2: '0',
  };
}

export function extractCustomPartPriceFromResponse(response: any): number {
  const raw = parseFloat(response?.part_prices?.final_price || 0);
  if (Number.isNaN(raw) || raw < 0) return 0;
  return Math.round(raw * 100) / 100;
}

export function buildSierraCabinetCartItem(params: {
  tower: Tower;
  catalog: ClosetCatalogEntry | null;
  cabinet: ClosetCabinetEntry;
  materials: any;
  price: number;
  width: number;
  height: number;
  depth: number;
  orderId: string;
  roomId: string;
  isBridge?: boolean;
}): Record<string, any> {
  const {
    tower,
    catalog,
    cabinet,
    materials,
    price,
    width,
    height,
    depth,
    orderId,
    roomId,
    isBridge = false,
  } = params;

  const useGlassDoor = !isBridge && tower.doorMode === 'with_doors' && Boolean(tower.isGlassDoor);
  const useRod = !isBridge && hasClosetRodInTower(tower, catalog);
  const option = resolveCabinetOptionForTower(tower, isBridge);

  return {
    type: 'cabinet',
    cabinet: {
      ...cabinet,
      width: Number(cabinet.width || width),
      height: Number(cabinet.height || height),
      depth: Number(cabinet.depth || depth),
    },
    options: {
      rightHinge: option === 'Right Hinge',
      leftHinge: option === 'Left Hinge',
      looseDoor: false,
    },
    option,
    dimensions: {
      width: Number(width).toFixed(4),
      height: Number(height).toFixed(4),
      depth: Number(depth).toFixed(4),
    },
    note: tower.label && tower.label !== cabinet.code ? `Closet section: ${tower.label}` : '',
    images: [],
    documents: [],
    price,
    quantity: 1,
    lineSubtotal: price,
    custom_multiplier_dropdown: null,
    custom_multiplier_input: null,
    orderId,
    roomId,
    catalogId: catalog?.catalogId ?? (isBridge ? (tower as any).bridgeCatalogId : tower.catalogId),
    roomMaterials: buildItemRoomMaterials(materials, useGlassDoor),
    removeDoors: false,
    finishedSide: null,
    golaStyleId: null,
    golaStyleTitle: null,
    golaStyleImage: null,
    closetRodStyleId: useRod ? materials?.closet_rod_style?.id || null : null,
    closetRodStyleTitle: useRod ? materials?.closet_rod_style?.title || null : null,
    closetRodStyleImage: useRod ? materials?.closet_rod_style?.image || null : null,
    hasLegs: Boolean((cabinet as any)?.legs ?? (tower.doorMode === 'with_doors')),
    catalog: catalog
      ? {
          id: catalog.catalogId,
          code: catalog.code,
          name: tower.categoryName || catalog.code,
          has_gola: 0,
          has_closet_rod: useRod ? 1 : 0,
        }
      : null,
    source: 'closet-designer',
    closetTowerId: tower.id,
    date: new Date().toISOString(),
  };
}

export function buildSierraCustomPartCartItem(params: {
  tower: Tower;
  partDef: any;
  materials: any;
  pricingResponse: any;
  price: number;
  quantity?: number;
  orderId: string;
  roomId: string;
}): Record<string, any> {
  const { tower, partDef, materials, pricingResponse, price, quantity = 1, orderId, roomId } = params;
  const partMat = materials?.custom_part_material;
  const partColor = materials?.custom_part_material_color;
  const partGrain = materials?.custom_part_grain;
  const partPrices = pricingResponse?.part_prices || {};

  const matId = partMat?.material_id ?? partMat?.id;
  const matTitle = partPrices.material_title || partMat?.title || partMat?.material_name || '';
  const colorName = partPrices.part_material_color || partColor?.color || partColor?.title || '';
  const mapped = mapCustomPartDimensions({
    partType: tower.partType || partDef?.title,
    width: tower.width,
    height: tower.height,
    depth: tower.depth,
    partDef,
  });
  const resolvedPartTitle = mapped.isConvertedLShape
    ? mapped.targetPartTitle
    : partDef.title || mapped.targetPartTitle;

  return {
    type: 'custom-part',
    orderId,
    roomId,
    partId: partDef.id,
    materialId: matId,
    materialColorId: partColor?.id,
    material2Id: null,
    material2: null,
    part: {
      id: partDef.id,
      name: resolvedPartTitle,
      title: mapped.isConvertedLShape ? resolvedPartTitle : partPrices.parts_title || resolvedPartTitle,
      image: partDef.image || null,
    },
    material: {
      id: matId,
      name: matTitle,
      title: matTitle,
    },
    materialColor: {
      id: partColor?.id,
      color: colorName,
      name: colorName,
    },
    dimensions: {
      width: mapped.width !== null ? Number(mapped.width).toFixed(4) : '',
      height: mapped.height !== null ? Number(mapped.height).toFixed(4) : '',
      depth: mapped.depth !== null ? Number(mapped.depth).toFixed(4) : '',
    },
    calculatedDimensions: {
      width: mapped.width !== null ? partPrices.w ?? mapped.width : 0,
      height: mapped.height !== null ? partPrices.h ?? mapped.height : 0,
      depth: mapped.depth !== null ? partPrices.d ?? mapped.depth : 0,
    },
    price,
    quantity,
    lineSubtotal: Math.round(price * quantity * 100) / 100,
    pricing: partPrices || null,
    multiplier: 1,
    note: mapped.includeOrientation && tower.orientation ? `Orientation: ${tower.orientation}` : '',
    images: [],
    documents: [],
    date: new Date().toISOString(),
    part_material: colorName ? `${matTitle} - ${colorName}` : matTitle,
    material3Id: null,
    material3: null,
    linearFeetExtraWire: null,
    grain: partGrain || null,
    catalogId: partDef.id,
    roomMaterials: buildSierraRoomMaterials(materials, [tower]),
    dimensionVisibility: mapped.dimensionVisibility,
    catalog: {
      id: partDef.id,
      name: resolvedPartTitle,
      title: resolvedPartTitle,
      has_width: mapped.dimensionVisibility.width ? 1 : 0,
      has_height: mapped.dimensionVisibility.height ? 1 : 0,
      has_depth: mapped.dimensionVisibility.depth ? 1 : 0,
    },
    source: 'closet-designer',
    closetTowerId: tower.id,
  };
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `order-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export type SierraRoomMergeInput = {
  key?: string;
  name: string;
  roomMaterials: Record<string, any>;
  items: Array<Record<string, any>>;
};

export type MatchedSierraOrder = {
  id: string;
  name: string;
  closetId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  itemCount: number;
  matchType: 'closetId' | 'name';
};

function isClosetDesignerOrder(order: Record<string, any>, cart: any[]): boolean {
  if (!order || typeof order !== 'object') return false;
  if (order.source === 'closet-designer') return true;
  const rooms = order.rooms && typeof order.rooms === 'object' ? Object.values(order.rooms) : [];
  if (rooms.some((r: any) => r?.source === 'closet-designer')) return true;
  return cart.some((item: any) => item?.orderId === order.id && item?.source === 'closet-designer');
}

function orderRecencyMs(order: Record<string, any>): number {
  const raw = order?.updatedAt || order?.createdAt;
  if (!raw) return 0;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : 0;
}

export function findMatchingSierraOrder(
  snapshot: any,
  params: {
    closetId?: string | null;
    orderName?: string;
    closetName?: string;
  },
): MatchedSierraOrder | null {
  const rawOrders =
    snapshot?.orders && typeof snapshot.orders === 'object' && !Array.isArray(snapshot.orders)
      ? snapshot.orders
      : {};
  const cart: any[] = Array.isArray(snapshot?.cart) ? snapshot.cart : [];

  const targetClosetId = params.closetId ? String(params.closetId).trim() : '';
  const targetName = String(params.orderName || params.closetName || '')
    .trim()
    .toLowerCase();

  const candidates: Array<{ order: Record<string, any>; id: string; matchType: 'closetId' | 'name' }> = [];

  for (const [id, rawOrder] of Object.entries(rawOrders)) {
    if (!id || id === 'new-order' || !rawOrder || typeof rawOrder !== 'object' || Array.isArray(rawOrder)) {
      continue;
    }
    const order = rawOrder as Record<string, any>;
    if (!isClosetDesignerOrder(order, cart)) continue;

    if (targetClosetId && order.closetId != null && String(order.closetId).trim() === targetClosetId) {
      candidates.push({ order, id, matchType: 'closetId' });
    } else if (targetName && String(order.name || '').trim().toLowerCase() === targetName) {
      candidates.push({ order, id, matchType: 'name' });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === 'closetId' ? -1 : 1;
    }
    return orderRecencyMs(b.order) - orderRecencyMs(a.order);
  });

  const best = candidates[0]!;
  const itemCount = cart
    .filter((item) => item?.orderId === best.id)
    .reduce((sum, item) => sum + Math.max(1, Number(item?.quantity ?? 1) || 1), 0);

  return {
    id: best.id,
    name: String(best.order.name || 'Closet Order'),
    closetId: best.order.closetId != null ? String(best.order.closetId) : null,
    createdAt: best.order.createdAt ? String(best.order.createdAt) : null,
    updatedAt: best.order.updatedAt ? String(best.order.updatedAt) : null,
    itemCount,
    matchType: best.matchType,
  };
}

export function mergeClosetIntoCartSnapshot(
  snapshot: any,
  params: {
    closetId?: string | null;
    targetOrderId?: string | null;
    orderName?: string;
    roomName?: string;
    closetName?: string;
    roomMaterials?: Record<string, any>;
    items?: Array<Record<string, any>>;
    rooms?: SierraRoomMergeInput[];
  },
): {
  cart: any[];
  orders: Record<string, any>;
  currentOrderId: string;
  selectedRoomId: string;
  selectedCatalog: any;
  selectedSearchType: string | null;
  wasUpdate: boolean;
} {
  const existingCart: any[] = Array.isArray(snapshot?.cart) ? [...snapshot.cart] : [];
  const rawOrders =
    snapshot?.orders && typeof snapshot.orders === 'object' && !Array.isArray(snapshot.orders)
      ? JSON.parse(JSON.stringify(snapshot.orders))
      : {};
  const existingOrders: Record<string, any> = {};
  for (const [id, order] of Object.entries(rawOrders)) {
    if (order && typeof order === 'object' && !Array.isArray(order)) {
      const o = order as Record<string, any>;
      existingOrders[id] = {
        ...o,
        rooms: o.rooms && typeof o.rooms === 'object' && !Array.isArray(o.rooms) ? o.rooms : {},
      };
    }
  }

  const requestedTargetId = params.targetOrderId ? String(params.targetOrderId) : '';
  const isUpdatingExisting = Boolean(requestedTargetId && existingOrders[requestedTargetId]);

  let targetOrderId = requestedTargetId;
  if (!isUpdatingExisting) {
    targetOrderId = createUuid();
    while (existingOrders[targetOrderId]) {
      targetOrderId = createUuid();
    }
  }

  const nowIso = new Date().toISOString();
  const baseTimestamp = Date.now();
  const resolvedOrderName = (params.orderName || params.closetName || 'Closet Order').trim() || 'Closet Order';
  const defaultRoomName = (params.roomName || params.closetName || resolvedOrderName || 'Closet').trim() || 'Closet';

  const inputRooms: SierraRoomMergeInput[] =
    Array.isArray(params.rooms) && params.rooms.length > 0
      ? params.rooms
      : [
          {
            name: defaultRoomName,
            roomMaterials: params.roomMaterials || {},
            items: params.items || [],
          },
        ];

  const roomsMap: Record<string, any> = {};
  const stampedItems: any[] = [];
  let primaryRoomId = '';
  let itemOffset = 0;

  inputRooms.forEach((roomSpec, roomIdx) => {
    const suffix = roomSpec.key ? `-${roomSpec.key}` : inputRooms.length > 1 ? `-${roomIdx + 1}` : '';
    const roomId = `room-${baseTimestamp}${suffix}`;
    if (roomIdx === 0) {
      primaryRoomId = roomId;
    }

    const roomName = (roomSpec.name || defaultRoomName).trim() || defaultRoomName;
    roomsMap[roomId] = {
      id: roomId,
      name: roomName,
      materials: roomSpec.roomMaterials || {},
      source: 'closet-designer',
    };

    for (const item of roomSpec.items || []) {
      stampedItems.push({
        ...item,
        id: baseTimestamp + itemOffset + Math.random(),
        orderId: targetOrderId,
        roomId,
      });
      itemOffset += 1;
    }
  });

  if (isUpdatingExisting) {
    const prevOrder = existingOrders[targetOrderId]!;
    const prevRooms = prevOrder.rooms && typeof prevOrder.rooms === 'object' ? prevOrder.rooms : {};
    const preservedRooms: Record<string, any> = {};
    for (const [roomId, roomObj] of Object.entries(prevRooms)) {
      if ((roomObj as any)?.source !== 'closet-designer') {
        preservedRooms[roomId] = roomObj;
      }
    }

    const retainedCart = existingCart.filter((item) => {
      if (item?.orderId !== targetOrderId) return true;
      const isClosetItem =
        item?.source === 'closet-designer' || prevRooms?.[item?.roomId]?.source === 'closet-designer';
      return !isClosetItem;
    });

    existingOrders[targetOrderId] = {
      ...prevOrder,
      id: targetOrderId,
      name: resolvedOrderName,
      rooms: {
        ...preservedRooms,
        ...roomsMap,
      },
      createdAt: prevOrder.createdAt || nowIso,
      updatedAt: nowIso,
      source: 'closet-designer',
      closetId: params.closetId ?? prevOrder.closetId ?? null,
    };

    return {
      cart: [...retainedCart, ...stampedItems],
      orders: existingOrders,
      currentOrderId: targetOrderId,
      selectedRoomId: primaryRoomId,
      selectedCatalog: null,
      selectedSearchType: null,
      wasUpdate: true,
    };
  }

  existingOrders[targetOrderId] = {
    id: targetOrderId,
    name: resolvedOrderName,
    rooms: roomsMap,
    series: { description: '' },
    customPart: '',
    createdAt: nowIso,
    updatedAt: nowIso,
    source: 'closet-designer',
    closetId: params.closetId ?? null,
  };

  return {
    cart: [...existingCart, ...stampedItems],
    orders: existingOrders,
    currentOrderId: targetOrderId,
    selectedRoomId: primaryRoomId,
    selectedCatalog: null,
    selectedSearchType: null,
    wasUpdate: false,
  };
}

export function isTowerCabinet(tower: Tower): boolean {
  return isCabinetTower(tower);
}

/**
 * Legacy/default closets initialize `towers` with 4 sample `createDefaultTower()` rows
 * (`Tower 1..4`) that have never been placed on a wall (`wallId` missing) and carry no
 * catalog/cabinet/part metadata. Exclude those unplaced placeholders from cart & PDF export.
 */
export function isUnplacedPlaceholderTower(tower: any): boolean {
  if (!tower) return true;
  return (
    !tower.partType &&
    !tower.wallId &&
    !tower.catalogId &&
    !tower.cabinetId &&
    !tower.cabinetCode &&
    !tower.categoryCode
  );
}
