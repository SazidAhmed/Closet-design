import {
  hasCabinetsWithDoors,
  hasClosetRodCabinets,
  hasCustomParts,
  hasDrawerCabinets,
  hasGlassDoorCabinets,
  isCabinetTower,
  resolveCustomPartSizeConstraint,
} from '../../../composables/useMaterialHelpers';
import type { ClosetCabinetEntry, ClosetCatalogCategory } from './closetCatalogs';
import { mapCustomPartDimensions, resolveTargetCustomPartTitle } from './customPartMapper';
import { isUnplacedPlaceholderTower } from './sierraCartMapper';
import { isBlindCornerCabinet, type Tower } from './types/tower';

export type ClosetDetailsMaterialRow = {
  label: string;
  value: string;
};

export type ClosetDetailsItemRow = {
  quantity: number;
  code: string;
  description: string;
};

export type ClosetDetailsReport = {
  closetName: string;
  orderId: string;
  generatedAt: string;
  materials: ClosetDetailsMaterialRow[];
  cabinets: ClosetDetailsItemRow[];
  customParts: ClosetDetailsItemRow[];
};

function formatNumber(n: number | undefined): string {
  if (n === undefined || n === null || Number.isNaN(Number(n))) return '0';
  const rounded = Math.round(Number(n) * 10000) / 10000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatDimensions(w?: number, h?: number, d?: number): string {
  const parts: string[] = [];
  if (w !== undefined && Number(w) > 0) parts.push(`W: ${formatNumber(w)}"`);
  if (h !== undefined && Number(h) > 0) parts.push(`H: ${formatNumber(h)}"`);
  if (d !== undefined && Number(d) > 0) parts.push(`D: ${formatNumber(d)}"`);
  return parts.join(', ');
}

function getTitle(item: any): string {
  if (!item) return '';
  return String(item.title || item.color || item.name || item.label || '').trim();
}

function findCabinetInCatalogs(
  catalogCategories: ClosetCatalogCategory[],
  cabinetId?: number,
  cabinetCode?: string,
): ClosetCabinetEntry | undefined {
  if (!Array.isArray(catalogCategories) || (!cabinetId && !cabinetCode)) return undefined;

  for (const cat of catalogCategories) {
    const allCatalogs = [
      ...(cat.catalogs || []),
      ...(cat.cornerLeftCatalogs || []),
      ...(cat.cornerRightCatalogs || []),
    ];
    for (const catalog of allCatalogs) {
      const match = (catalog.cabinets || []).find(
        (c) =>
          (cabinetId && Number(c.id) === Number(cabinetId)) ||
          (cabinetCode && String(c.code).trim().toLowerCase() === String(cabinetCode).trim().toLowerCase()),
      );
      if (match) return match;
    }
  }
  return undefined;
}

function groupRows(rows: Array<{ code: string; description: string; quantity?: number }>): ClosetDetailsItemRow[] {
  const grouped = new Map<string, ClosetDetailsItemRow>();

  for (const row of rows) {
    const addQty = row.quantity ?? 1;
    const key = `${row.code}||${row.description}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += addQty;
    } else {
      grouped.set(key, {
        quantity: addQty,
        code: row.code,
        description: row.description,
      });
    }
  }

  return Array.from(grouped.values());
}

function buildMaterialsSummary(
  materials: any,
  towers: Tower[],
  catalogCategories: ClosetCatalogCategory[] = [],
): ClosetDetailsMaterialRow[] {
  if (!materials) return [];
  const rows: ClosetDetailsMaterialRow[] = [];

  if (materials.box_materials) {
    rows.push({ label: 'Box Material', value: getTitle(materials.box_materials) });
  }
  if (materials.box_material_colors) {
    rows.push({ label: 'Box Material Color', value: getTitle(materials.box_material_colors) });
  }

  if (hasCabinetsWithDoors(towers)) {
    if (materials.door_types) {
      rows.push({ label: 'Door Type', value: getTitle(materials.door_types) });
    }
    if (materials.door_finish_materials) {
      rows.push({ label: 'Door Material', value: getTitle(materials.door_finish_materials) });
    }
    if (materials.door_finish_material_colors) {
      rows.push({ label: 'Door Color', value: getTitle(materials.door_finish_material_colors) });
    }
    if (materials.grains) {
      rows.push({ label: 'Door Grain', value: getTitle(materials.grains) });
    }
  }

  if (hasGlassDoorCabinets(towers)) {
    rows.push({
      label: hasCabinetsWithDoors(towers) ? 'Glass Door Type' : 'Door Type',
      value: getTitle(materials.glass_door_type) || 'Glass Doors',
    });
    if (materials.glass_door_materials) {
      rows.push({ label: 'Glass Door Material', value: getTitle(materials.glass_door_materials) });
    }
    if (materials.glass_or_mirror) {
      const gm = getTitle(materials.glass_or_mirror);
      const gmType = getTitle(materials.glass_mirror_type);
      rows.push({ label: 'Glass or Mirror', value: gmType ? `${gm} - ${gmType}` : gm });
    }
    if (materials.glass_door_material_colors) {
      rows.push({ label: 'Glass Door Color', value: getTitle(materials.glass_door_material_colors) });
    }
    if (materials.glass_door_grain) {
      rows.push({ label: 'Glass Door Grain', value: getTitle(materials.glass_door_grain) });
    }
  }

  if (hasDrawerCabinets(towers)) {
    if (materials.drawer_types) {
      rows.push({ label: 'Drawer Type', value: getTitle(materials.drawer_types) });
    }
    if (materials.drawer_materials) {
      rows.push({ label: 'Drawer Material', value: getTitle(materials.drawer_materials) });
    }
  }

  if (hasClosetRodCabinets(towers, catalogCategories) && materials.closet_rod_style) {
    rows.push({ label: 'Closet Rod', value: getTitle(materials.closet_rod_style) });
  }

  if (hasCustomParts(towers)) {
    if (materials.custom_part_material) {
      rows.push({ label: 'Custom Parts Material', value: getTitle(materials.custom_part_material) });
    }
    if (materials.custom_part_material_color) {
      rows.push({ label: 'Custom Parts Material Color', value: getTitle(materials.custom_part_material_color) });
    }
    if (materials.custom_part_grain) {
      rows.push({ label: 'Custom Parts Grain', value: getTitle(materials.custom_part_grain) });
    }
  }

  return rows.filter((r) => Boolean(r.value));
}

/**
 * Build a pricing-free Closet Details report ordered with Cabinets first, then Custom Parts.
 */
export function buildClosetDetailsReport(params: {
  closetName: string;
  orderId: string;
  towers: Tower[];
  materials: any;
  catalogCategories?: ClosetCatalogCategory[];
  customParts?: any[];
  customPartMaterials?: any[];
  customPartMaterialsByPartId?: Record<number, any[]>;
  generatedAt?: string;
}): ClosetDetailsReport {
  const rawTowers = Array.isArray(params.towers) ? params.towers : [];
  const towers = rawTowers.filter((t) => !isUnplacedPlaceholderTower(t));
  const catalogCategories = params.catalogCategories || [];
  const customPartsCatalog = params.customParts || [];

  const towerById = new Map<string, Tower>();
  for (const t of towers) {
    towerById.set(t.id, t);
  }

  const rawCabinets: Array<{ code: string; description: string }> = [];
  const rawCustomParts: Array<{ code: string; description: string; quantity?: number }> = [];

  for (const tower of towers) {
    if (isCabinetTower(tower)) {
      const matched = findCabinetInCatalogs(catalogCategories, tower.cabinetId, tower.cabinetCode);
      const code = String(tower.cabinetCode || matched?.code || tower.categoryCode || 'N/A');
      const baseDesc = String(
        matched?.description || tower.categoryName || tower.label || 'Closet Cabinet',
      ).trim();

      const specs: string[] = [];
      const dims = formatDimensions(tower.width, tower.height, tower.depth);
      if (dims) specs.push(dims);

      if (tower.doorMode === 'with_doors') {
        if (tower.isGlassDoor) specs.push('Glass Door');
        if (isBlindCornerCabinet(tower)) {
          const orient = tower.blindOrientation === 'right' ? 'Right' : 'Left';
          specs.push(`Blind ${orient} (${formatNumber(tower.blindWidth ?? 24)}")`);
        } else if ((tower.doorCount ?? 1) === 2) {
          specs.push('2 Doors');
        } else {
          specs.push(tower.doorHinge === 'right' ? 'Right Hinge' : 'Left Hinge');
        }
      } else if (tower.doorMode === 'without_doors') {
        specs.push((tower.boxCount ?? 2) === 1 ? '1 Box' : '2 Boxes');
      }

      rawCabinets.push({
        code,
        description: specs.length > 0 ? `${baseDesc} | ${specs.join(' | ')}` : baseDesc,
      });

      const bridgeCode = (tower as any).bridgeCabinetCode;
      const bridgeId = (tower as any).bridgeCabinetId;
      if (tower.isCorner && bridgeCode) {
        const bridgeMatch = findCabinetInCatalogs(catalogCategories, bridgeId, bridgeCode);
        const bridgeBaseDesc = String(bridgeMatch?.description || 'Closet Corner Bridge').trim();
        const bridgeDims = formatDimensions(
          tower.cornerBridgeWidth,
          tower.height,
          tower.cornerBridgeDepth ?? tower.depth,
        );
        rawCabinets.push({
          code: String(bridgeCode),
          description: bridgeDims ? `${bridgeBaseDesc} | ${bridgeDims}` : bridgeBaseDesc,
        });
      }
    } else {
      const partTypeRaw = String(tower.partType || tower.label || 'Custom Part').trim();
      const targetPartTitle = resolveTargetCustomPartTitle(partTypeRaw);
      const matchedPart =
        customPartsCatalog.find(
          (p: any) => String(p?.title || '').trim().toLowerCase() === targetPartTitle.toLowerCase(),
        ) ||
        customPartsCatalog.find(
          (p: any) => String(p?.title || '').trim().toLowerCase() === partTypeRaw.toLowerCase(),
        );
      const code = String(matchedPart?.title || targetPartTitle);

      const sizeRes = resolveCustomPartSizeConstraint({
        tower,
        partDef: matchedPart,
        materials: params.materials,
        customPartMaterials: params.customPartMaterials,
        customPartMaterialsByPartId: params.customPartMaterialsByPartId,
      });

      const mapped = mapCustomPartDimensions({
        partType: partTypeRaw,
        width: sizeRes.width,
        height: sizeRes.height,
        depth: sizeRes.depth,
        partDef: matchedPart,
      });

      const descParts: string[] = [];
      const dims = formatDimensions(
        mapped.width ?? undefined,
        mapped.height ?? undefined,
        mapped.depth ?? undefined,
      );
      if (dims) descParts.push(dims);

      if (mapped.includeOrientation && tower.orientation) {
        descParts.push(`Orientation: ${tower.orientation === 'right' ? 'Right' : 'Left'}`);
      }
      if (tower.attachedToTowerId) {
        const parent = towerById.get(tower.attachedToTowerId);
        if (parent) {
          descParts.push(`Attached to ${parent.cabinetCode || parent.label}`);
        }
      }

      const partMat = getTitle(params.materials?.custom_part_material);
      const partColor = getTitle(params.materials?.custom_part_material_color);
      const partGrain = getTitle(params.materials?.custom_part_grain);
      if (partMat) {
        const matStr = partColor ? `${partMat} - ${partColor}` : partMat;
        descParts.push(partGrain ? `${matStr} (Grain: ${partGrain})` : matStr);
      }

      rawCustomParts.push({
        code,
        description: descParts.join(' | ') || code,
        quantity: sizeRes.quantity,
      });
    }
  }

  return {
    closetName: params.closetName || 'Closet Order',
    orderId: params.orderId || 'new-order',
    generatedAt:
      params.generatedAt ||
      new Date().toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
    materials: buildMaterialsSummary(params.materials, towers, catalogCategories),
    cabinets: groupRows(rawCabinets),
    customParts: groupRows(rawCustomParts),
  };
}
