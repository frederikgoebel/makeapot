import type { GridShape, Mask, MaskPattern } from '../types';

/**
 * The Grid mask pattern: shapes (or one painted shape) in rows and columns around the model.
 * Each tile is a shape of `gridW` x `gridH` mm with `gridSpaceU` / `gridSpaceV` mm of space
 * around it; a whole number of tiles fits around (measured at the model's widest, so the
 * shapes follow the girth like a wrapped picture and always sit in their column). Every other
 * row can be shifted around and every other column up, by a share of a tile.
 */
export interface GridParams {
  around: number;
  /** tile height, mm */
  pitch: number;
  /** share of the tile the shape takes, around and up */
  fillU: number;
  fillV: number;
  /** shift of every other row (around) / column (up), share of a tile */
  shiftRow: number;
  shiftCol: number;
  /** the whole grid moved around (tiles) and up (mm) */
  offU: number;
  offV: number;
}

export const GRID_DEFAULTS = {
  gridShape: 'circles' as GridShape,
  gridW: 18,
  gridH: 18,
  gridSpaceU: 12,
  gridSpaceV: 12,
  gridShiftRow: 0,
  gridShiftCol: 0,
};

/** The grid of a pattern on a model whose widest point is `ext` mm from the Z axis. */
export function gridParams(p: Partial<MaskPattern>, ext: number): GridParams {
  const w = Math.max(0.5, p.gridW ?? GRID_DEFAULTS.gridW);
  const h = Math.max(0.5, p.gridH ?? GRID_DEFAULTS.gridH);
  const su = Math.max(0, p.gridSpaceU ?? GRID_DEFAULTS.gridSpaceU);
  const sv = Math.max(0, p.gridSpaceV ?? GRID_DEFAULTS.gridSpaceV);
  const around = Math.max(1, Math.round((2 * Math.PI * Math.max(1, ext)) / (w + su)));
  return {
    around,
    pitch: h + sv,
    fillU: w / (w + su),
    fillV: h / (h + sv),
    shiftRow: (p.gridShiftRow ?? 0) / 100,
    shiftCol: (p.gridShiftCol ?? 0) / 100,
    offU: ((p.gridOffsetU ?? 0) * around) / (2 * Math.PI * Math.max(1, ext)),
    offV: p.gridOffsetV ?? 0,
  };
}

/**
 * Where a point is in its shape's box: -0.5..0.5 inside (around, up), from its angle around Z
 * (u 0..1) and height (mm). Rows are found first and shifted; the columns of the shifted rows
 * are then shifted up.
 */
export function gridBox(g: GridParams, u: number, z: number): [number, number] {
  let gu = u * g.around - g.offU;
  let gv = (z - g.offV) / g.pitch;
  gu += g.shiftRow * (Math.floor(gv) & 1);
  gv += g.shiftCol * (Math.floor(gu) & 1);
  return [(gu - Math.floor(gu) - 0.5) / g.fillU, (gv - Math.floor(gv) - 0.5) / g.fillV];
}

/** Bilinear sample of a painted shape at (x, y) 0..1 (clamped). */
export function sampleShape(m: Mask, x: number, y: number): number {
  const W = m.width;
  const H = m.height;
  const fx = Math.min(W - 1, Math.max(0, x * W - 0.5));
  const fy = Math.min(H - 1, Math.max(0, y * H - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const d = m.data;
  const top = d[y0 * W + x0] * (1 - tx) + d[y0 * W + x1] * tx;
  const bottom = d[y1 * W + x0] * (1 - tx) + d[y1 * W + x1] * tx;
  return (top * (1 - ty) + bottom * ty) / 255;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The grid's strength 0..1 at a point (before invert): inside a shape 1, else 0. */
export function gridValue(
  p: MaskPattern,
  ext: number,
  u: number,
  z: number,
  shape?: Mask | null,
): number {
  const [x, y] = gridBox(gridParams(p, ext), u, z);
  const kind = p.gridShape ?? GRID_DEFAULTS.gridShape;
  if (kind === 'painted')
    return shape && Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5
      ? sampleShape(shape, x + 0.5, y + 0.5)
      : 0;
  let d: number;
  if (kind === 'circles') d = 2 * Math.hypot(x, y);
  else if (kind === 'squares') d = 2 * Math.max(Math.abs(x), Math.abs(y));
  else {
    // pointing up: corners at the box's bottom corners and top middle (1 on its edges)
    const py = y + 1 / 6;
    d = Math.max(-3 * py, 1.5 * (2 * x + py), 1.5 * (-2 * x + py));
  }
  // a hard edge (a sliver of smoothing so the model view does not flicker)
  return 1 - smooth(1 - 1e-3, 1 + 1e-3, d);
}

/** Pixels of a painted shape (square). */
export const SHAPE_PX = 256;

export const createShape = (): Mask => ({
  width: SHAPE_PX,
  height: SHAPE_PX,
  tiles: [1, 1],
  data: new Uint8Array(SHAPE_PX * SHAPE_PX),
});

/** Where a pattern's painted shape is kept in the mask store: by its picture's key (`<id>~mask`, `<id>~pat`). */
export const shapeKey = (imageKey: string): string => `${imageKey}~shape`;
