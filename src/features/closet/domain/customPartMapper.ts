export type CustomPartDimensionVisibility = {
  width: boolean;
  height: boolean;
  depth: boolean;
};

export type MappedCustomPart = {
  sourcePartType: string;
  targetPartTitle: string;
  isConvertedLShape: boolean;
  width: number | null;
  height: number | null;
  depth: number | null;
  dimensionVisibility: CustomPartDimensionVisibility;
  includeOrientation: boolean;
};

export function normalizeCustomPartTitle(partType?: string | null): string {
  return String(partType || '').trim().toLowerCase();
}

/**
 * Resolve the canonical target part title for Closet Details Report and Sierra App.
 * L Shape Horizontal converts to L Shape Vertical.
 */
export function resolveTargetCustomPartTitle(partType?: string | null): string {
  const normalized = normalizeCustomPartTitle(partType);
  if (normalized === 'l shape horizontal' || normalized === 'l shape vertical') {
    return 'L Shape Vertical';
  }
  if (normalized === 'panel') return 'Panel';
  if (normalized === 'filler') return 'Filler';
  if (normalized === 'toe kick') return 'Toe Kick';
  return String(partType || 'Custom Part').trim() || 'Custom Part';
}

/**
 * Map Closet App 3D custom part dimensions (W, H, D) to Sierra App & Closet Details Report dimensions:
 * - Panel:              Closet D -> W, Closet H -> H, Closet W -> NONE (D = NONE)
 * - Filler:             Closet W -> W, Closet H -> H, Closet D -> NONE
 * - Toe Kick:           Closet H -> W, Closet W -> H, Closet D -> NONE
 * - L Shape Vertical:   Closet W -> W, Closet H -> H, Closet D -> D
 * - L Shape Horizontal: converts to L Shape Vertical (Closet H -> W, Closet W -> H, Closet D -> D)
 */
export function mapCustomPartDimensions(params: {
  partType?: string | null;
  width?: number | null;
  height?: number | null;
  depth?: number | null;
  partDef?: { has_width?: number | boolean; has_height?: number | boolean; has_depth?: number | boolean } | null;
}): MappedCustomPart {
  const sourcePartType = String(params.partType || '').trim();
  const normalized = normalizeCustomPartTitle(sourcePartType);
  const w = Number(params.width ?? 0);
  const h = Number(params.height ?? 0);
  const d = Number(params.depth ?? 0);

  if (normalized === 'panel') {
    return {
      sourcePartType,
      targetPartTitle: 'Panel',
      isConvertedLShape: false,
      width: d,
      height: h,
      depth: null,
      dimensionVisibility: { width: true, height: true, depth: false },
      includeOrientation: false,
    };
  }

  if (normalized === 'filler') {
    return {
      sourcePartType,
      targetPartTitle: 'Filler',
      isConvertedLShape: false,
      width: w,
      height: h,
      depth: null,
      dimensionVisibility: { width: true, height: true, depth: false },
      includeOrientation: false,
    };
  }

  if (normalized === 'toe kick') {
    return {
      sourcePartType,
      targetPartTitle: 'Toe Kick',
      isConvertedLShape: false,
      width: h,
      height: w,
      depth: null,
      dimensionVisibility: { width: true, height: true, depth: false },
      includeOrientation: false,
    };
  }

  if (normalized === 'l shape vertical') {
    return {
      sourcePartType,
      targetPartTitle: 'L Shape Vertical',
      isConvertedLShape: false,
      width: w,
      height: h,
      depth: d,
      dimensionVisibility: { width: true, height: true, depth: true },
      includeOrientation: false,
    };
  }

  if (normalized === 'l shape horizontal') {
    return {
      sourcePartType,
      targetPartTitle: 'L Shape Vertical',
      isConvertedLShape: true,
      width: h,
      height: w,
      depth: d,
      dimensionVisibility: { width: true, height: true, depth: true },
      includeOrientation: false,
    };
  }

  const hasW = Boolean(params.partDef?.has_width ?? 1);
  const hasH = Boolean(params.partDef?.has_height ?? 1);
  const hasD = Boolean(params.partDef?.has_depth ?? 1);

  return {
    sourcePartType,
    targetPartTitle: sourcePartType || 'Custom Part',
    isConvertedLShape: false,
    width: hasW ? w : null,
    height: hasH ? h : null,
    depth: hasD ? d : null,
    dimensionVisibility: { width: hasW, height: hasH, depth: hasD },
    includeOrientation: false,
  };
}
