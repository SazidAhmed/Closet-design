import ClosetService from '../../../services/ClosetService';
import {
  refreshBridgeCabinetForTower,
  refreshTowerCabinet,
  refreshTowerCatalog,
  type ClosetCatalogCategory,
} from '../domain/closetCatalogs';
import {
  buildCabinetPricingRequest,
  buildCustomPartPricingRequest,
  buildSierraCabinetCartItem,
  buildSierraCustomPartCartItem,
  buildSierraRoomMaterials,
  extractCabinetPriceFromResponse,
  extractCustomPartPriceFromResponse,
  findCatalogAndCabinetForTower,
  isTowerCabinet,
  isUnplacedPlaceholderTower,
  mergeClosetIntoCartSnapshot,
  type SierraRoomMergeInput,
} from '../domain/sierraCartMapper';
import type { Tower } from '../domain/types/tower';
import { resolveTargetCustomPartTitle } from '../domain/customPartMapper';
import { resolveCustomPartSizeConstraint } from '../../../composables/useMaterialHelpers';

export type SendClosetToCartResult = {
  orderId: string;
  roomId: string;
  roomCount: number;
  itemCount: number;
  totalPrice: number;
  cartUrl: string;
  wasUpdate: boolean;
};

export function resolveSierraCartUrl(): string {
  const configured = import.meta.env.VITE_SIERRA_APP_URL as string | undefined;
  if (configured) {
    return `${configured.replace(/\/$/, '')}/cart`;
  }

  if (typeof window !== 'undefined') {
    if (document.referrer) {
      try {
        const refOrigin = new URL(document.referrer).origin;
        if (refOrigin && refOrigin !== window.location.origin) {
          return `${refOrigin}/cart`;
        }
      } catch {
        // Ignore invalid referrer
      }
    }

    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://localhost:5173/cart';
    }
  }

  return 'https://app.sierracabinets.us/cart';
}

/**
 * Price every cabinet and custom part in the Closet design via Sierra backend APIs,
 * merge them into the authenticated user's Sierra cart snapshot, and persist via /cartSave.
 */
export async function sendClosetToCart(params: {
  closetId?: string | null;
  targetOrderId?: string | null;
  orderName?: string;
  roomName?: string;
  closetName?: string;
  towers: Tower[];
  materials: any;
  catalogCategories: ClosetCatalogCategory[];
  customParts: any[];
  customPartMaterials?: any[];
  customPartMaterialsByPartId?: Record<number, any[]>;
}): Promise<SendClosetToCartResult> {
  const rawTowers = Array.isArray(params.towers) ? params.towers : [];
  const towers = rawTowers.filter((t) => !isUnplacedPlaceholderTower(t));
  if (towers.length === 0) {
    throw new Error('Your closet has no placed cabinets or custom parts to send to cart.');
  }

  const draftOrderId = 'pending-order';
  const draftRoomId = 'pending-room';
  const regularItems: Array<Record<string, any>> = [];
  const glassItems: Array<Record<string, any>> = [];
  const regularTowers: Tower[] = [];
  const glassTowers: Tower[] = [];

  for (const rawTower of towers) {
    // Work on a shallow copy so refresh helpers never mutate unexpected refs if not needed
    const tower: Tower = { ...rawTower };

    if (isTowerCabinet(tower)) {
      if (!tower.catalogId || !tower.cabinetId) {
        refreshTowerCatalog(tower);
        refreshTowerCabinet(tower);
      }

      const { catalog, cabinet } = findCatalogAndCabinetForTower(
        params.catalogCategories,
        tower.catalogId,
        tower.cabinetId,
        tower.cabinetCode,
      );

      const resolvedCatalogId = catalog?.catalogId ?? tower.catalogId;
      const resolvedCabinetId = cabinet?.id ?? tower.cabinetId;
      const resolvedCabinetCode = cabinet?.code ?? tower.cabinetCode ?? '';

      if (!resolvedCatalogId || !resolvedCabinetId) {
        throw new Error(
          `Could not resolve catalog/cabinet ID for "${tower.label || tower.categoryCode || 'cabinet'}".`,
        );
      }

      const cabinetEntry = cabinet || {
        id: resolvedCabinetId,
        code: resolvedCabinetCode,
        width: tower.width,
        height: tower.height,
        depth: tower.depth,
        minW: tower.width,
        maxW: tower.width,
        minH: tower.height,
        maxH: tower.height,
        minD: tower.depth,
        maxD: tower.depth,
        boxOptions: [2],
        numberOfShelves: tower.numberOfShelves ?? 0,
        numOfDrawers: 0,
        numOfRollouts: 0,
        basePrice: '0',
      };

      const pricePayload = buildCabinetPricingRequest({
        tower,
        cabinetId: resolvedCabinetId,
        materials: params.materials,
        width: tower.width,
        height: tower.height,
        depth: tower.depth,
        hasLegs: Boolean((cabinetEntry as any)?.legs ?? (tower.doorMode === 'with_doors')),
        catalog,
      });

      const priceRes = await ClosetService.getCabinetPrice(resolvedCatalogId, pricePayload);
      const unitPrice = extractCabinetPriceFromResponse(priceRes, resolvedCabinetCode);

      if (unitPrice <= 0) {
        throw new Error(
          `Unable to calculate a valid price for cabinet "${resolvedCabinetCode || tower.label}".`,
        );
      }

      const isGlassCabinet = tower.doorMode === 'with_doors' && Boolean(tower.isGlassDoor);
      const targetItems = isGlassCabinet ? glassItems : regularItems;
      const targetTowers = isGlassCabinet ? glassTowers : regularTowers;

      targetTowers.push(tower);
      targetItems.push(
        buildSierraCabinetCartItem({
          tower,
          catalog,
          cabinet: cabinetEntry,
          materials: params.materials,
          price: unitPrice,
          width: tower.width,
          height: tower.height,
          depth: tower.depth,
          orderId: draftOrderId,
          roomId: draftRoomId,
        }),
      );

      // Handle corner cabinet bridge piece if present
      if (tower.isCorner) {
        if (!(tower as any).bridgeCabinetId || !(tower as any).bridgeCatalogId) {
          refreshBridgeCabinetForTower(tower);
        }

        const bridgeCatalogId = (tower as any).bridgeCatalogId;
        const bridgeCabinetId = (tower as any).bridgeCabinetId;
        const bridgeCabinetCode = (tower as any).bridgeCabinetCode;
        const bridgeWidth = Number(tower.cornerBridgeWidth ?? 0);
        const bridgeDepth = Number(tower.cornerBridgeDepth ?? tower.depth);

        if (bridgeCatalogId && bridgeCabinetId && bridgeWidth > 0) {
          const bridgeResolved = findCatalogAndCabinetForTower(
            params.catalogCategories,
            bridgeCatalogId,
            bridgeCabinetId,
            bridgeCabinetCode,
          );

          const bridgeCabinetEntry = bridgeResolved.cabinet || {
            id: bridgeCabinetId,
            code: bridgeCabinetCode || 'BRIDGE',
            width: bridgeWidth,
            height: tower.height,
            depth: bridgeDepth,
            minW: bridgeWidth,
            maxW: bridgeWidth,
            minH: tower.height,
            maxH: tower.height,
            minD: bridgeDepth,
            maxD: bridgeDepth,
            boxOptions: [2],
            numberOfShelves: 5,
            numOfDrawers: 0,
            numOfRollouts: 0,
            basePrice: '0',
          };

          const bridgePayload = buildCabinetPricingRequest({
            tower,
            cabinetId: bridgeCabinetId,
            materials: params.materials,
            width: bridgeWidth,
            height: tower.height,
            depth: bridgeDepth,
            hasLegs: false,
            isBridge: true,
          });

          const bridgePriceRes = await ClosetService.getCabinetPrice(bridgeCatalogId, bridgePayload);
          const bridgePrice = extractCabinetPriceFromResponse(
            bridgePriceRes,
            bridgeCabinetEntry.code,
          );

          if (bridgePrice <= 0) {
            throw new Error(
              `Unable to calculate a valid price for corner bridge "${bridgeCabinetEntry.code}".`,
            );
          }

          regularTowers.push({
            ...tower,
            isGlassDoor: false,
            doorMode: 'without_doors',
          });
          regularItems.push(
            buildSierraCabinetCartItem({
              tower,
              catalog: bridgeResolved.catalog,
              cabinet: bridgeCabinetEntry,
              materials: params.materials,
              price: bridgePrice,
              width: bridgeWidth,
              height: tower.height,
              depth: bridgeDepth,
              orderId: draftOrderId,
              roomId: draftRoomId,
              isBridge: true,
            }),
          );
        }
      }
    } else {
      const partTypeRaw = String(tower.partType || tower.label || '').trim();
      const targetPartTitle = resolveTargetCustomPartTitle(partTypeRaw);
      const matchedPart =
        (params.customParts || []).find(
          (p: any) => String(p?.title || '').trim().toLowerCase() === targetPartTitle.toLowerCase(),
        ) ||
        (params.customParts || []).find(
          (p: any) => String(p?.title || '').trim().toLowerCase() === partTypeRaw.toLowerCase(),
        );

      if (!matchedPart?.id) {
        throw new Error(`Could not find custom part definition for "${targetPartTitle || partTypeRaw || tower.label}".`);
      }

      const sizeRes = resolveCustomPartSizeConstraint({
        tower,
        partDef: matchedPart,
        materials: params.materials,
        customPartMaterials: params.customPartMaterials,
        customPartMaterialsByPartId: params.customPartMaterialsByPartId,
      });

      const effectivePartTower: Tower = {
        ...tower,
        width: sizeRes.width,
        height: sizeRes.height,
        depth: sizeRes.depth,
      };

      const partPayload = buildCustomPartPricingRequest({
        tower: effectivePartTower,
        partDef: matchedPart,
        materials: params.materials,
      });

      const partPriceRes = await ClosetService.getCustomPartPrice(partPayload);
      const partPrice = extractCustomPartPriceFromResponse(partPriceRes);

      if (partPrice <= 0) {
        throw new Error(`Unable to calculate a valid price for custom part "${matchedPart.title}".`);
      }

      regularTowers.push(effectivePartTower);
      regularItems.push(
        buildSierraCustomPartCartItem({
          tower: effectivePartTower,
          partDef: matchedPart,
          materials: params.materials,
          pricingResponse: partPriceRes,
          price: partPrice,
          quantity: sizeRes.quantity,
          orderId: draftOrderId,
          roomId: draftRoomId,
        }),
      );
    }
  }

  const baseRoomName =
    (params.roomName || params.closetName || params.orderName || 'Closet').trim() || 'Closet';

  const roomsPayload: SierraRoomMergeInput[] = [];
  if (regularItems.length > 0 && glassItems.length > 0) {
    roomsPayload.push(
      {
        key: 'regular',
        name: `${baseRoomName} - Regular Cabinets`,
        roomMaterials: buildSierraRoomMaterials(params.materials, regularTowers),
        items: regularItems,
      },
      {
        key: 'glass',
        name: `${baseRoomName} - Glass Door Cabinets`,
        roomMaterials: buildSierraRoomMaterials(params.materials, glassTowers),
        items: glassItems,
      },
    );
  } else if (glassItems.length > 0) {
    roomsPayload.push({
      key: 'glass',
      name: baseRoomName,
      roomMaterials: buildSierraRoomMaterials(params.materials, glassTowers),
      items: glassItems,
    });
  } else {
    roomsPayload.push({
      key: 'regular',
      name: baseRoomName,
      roomMaterials: buildSierraRoomMaterials(params.materials, regularTowers),
      items: regularItems,
    });
  }

  const allItems = [...regularItems, ...glassItems];
  const currentSnapshot = await ClosetService.getCartSnapshot();
  const mergedSnapshot = mergeClosetIntoCartSnapshot(currentSnapshot, {
    closetId: params.closetId,
    targetOrderId: params.targetOrderId,
    orderName: params.orderName || params.closetName,
    roomName: baseRoomName,
    closetName: params.closetName,
    rooms: roomsPayload,
  });

  await ClosetService.saveCartSnapshot(mergedSnapshot);

  const totalPrice = allItems.reduce(
    (sum, item) => sum + Number(item.lineSubtotal ?? item.price ?? 0),
    0,
  );

  return {
    orderId: mergedSnapshot.currentOrderId,
    roomId: mergedSnapshot.selectedRoomId,
    roomCount: roomsPayload.length,
    itemCount: allItems.length,
    totalPrice: Math.round(totalPrice * 100) / 100,
    cartUrl: resolveSierraCartUrl(),
    wasUpdate: mergedSnapshot.wasUpdate,
  };
}
