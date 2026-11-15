import { curvatureAt } from '../geometry/contour';
import { meshHeight } from '../geometry/mesh';
import { buildRings, type RingSet } from '../toolpath/rings';
import type { Mask, MaskPattern, SliceSettings, TextureLayer } from '../types';
import { angleU, blurredImage, sampleImage, sampleMask } from './mask';

/** Resolution of the masks drawn on the model (finer than the painted masks: sharper edges). */
export const OVERLAY_W = 512;
export const OVERLAY_H = 512;
const MASK_W = OVERLAY_W;
const MASK_H = OVERLAY_H;
import { placedUV, type ImagePlacement } from './placement';
import { patternMask } from './noise';

const ROWS = 128;

interface Lookup {
  set: RingSet;
  rowH: number;
  /** per ring: point indices sorted by their angle around Z (angleU, 0..1), and those angles */
  order: ({ idx: Int32Array; u: Float64Array } | undefined)[];
}

const cache = new WeakMap<Float32Array, Map<number, Lookup | null>>();

function lookupFor(mesh: Float32Array, s: SliceSettings, step: number): Lookup | null {
  let byStep = cache.get(mesh);
  if (!byStep) cache.set(mesh, (byStep = new Map()));
  const hit = byStep.get(step);
  if (hit !== undefined) return hit;
  const rowH = meshHeight(mesh) / ROWS;
  let out: Lookup | null;
  try {
    const set = buildRings(mesh, {
      ...s,
      textures: [],
      layerHeight: rowH,
      floorLayers: 0,
      floorBelow: false,
      mode: 'spiral',
      topCurves: 'closed',
      sampleMm: step,
      seamAngle: 0,
    });
    out = { set, rowH, order: [] };
  } catch {
    out = null;
  }
  byStep.set(step, out);
  return out;
}

function ringOrder(lk: Lookup, j: number) {
  const have = lk.order[j];
  if (have) return have;
  const r = lk.set.rings[j];
  const n = lk.set.N;
  const us = Array.from({ length: n }, (_, k) => angleU(r.xy[2 * k], r.xy[2 * k + 1]));
  const idx = Int32Array.from({ length: n }, (_, k) => k).sort((a, b) => us[a] - us[b]);
  const u = Float64Array.from(idx, (k) => us[k]);
  return (lk.order[j] = { idx, u });
}

/** The ring point seen from the Z axis at angle u (0..1), the way painted masks are mapped. */
function pointAtU(lk: Lookup, j: number, u: number): number {
  const { idx, u: us } = ringOrder(lk, j);
  let lo = 0;
  let hi = us.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (us[mid] < u) lo = mid + 1;
    else hi = mid;
  }
  const a = lo % us.length;
  const b = (lo - 1 + us.length) % us.length;
  const da = Math.abs(us[a] - u);
  const db = Math.abs(us[b] - u);
  return idx[Math.min(da, 1 - da) <= Math.min(db, 1 - db) ? a : b];
}

/** Point of the sliced surface seen at a texel: its angle, radius and curvature around its layer. */
interface TexelCtx {
  ang: number;
  rad: number;
  z: number;
  H: number;
  u: number;
  v: number;
  curv: number;
}

/** Fill an unwrapped texture (OVERLAY_W x OVERLAY_H) (x = angle around Z, y = height) with f at every texel. */
function rasterize(
  mesh: Float32Array,
  s: SliceSettings,
  step: number,
  curved: boolean,
  f: (c: TexelCtx) => number,
): Uint8Array {
  const data = new Uint8Array(MASK_W * MASK_H).fill(255);
  const lk = lookupFor(mesh, s, step);
  if (!lk) return data;
  const { set, rowH } = lk;
  const H = set.zmax;
  for (let jj = 0; jj < MASK_H; jj++) {
    const v = (jj + 0.5) / MASK_H;
    const z = v * H;
    const j = Math.min(set.layers - 1, Math.max(0, Math.round(z / rowH - 0.5)));
    const r = set.rings[j];
    for (let ii = 0; ii < MASK_W; ii++) {
      const u = (ii + 0.5) / MASK_W;
      const k = pointAtU(lk, j, u);
      const x = r.xy[2 * k];
      const y = r.xy[2 * k + 1];
      const m = f({
        ang: Math.atan2(y - r.cy, x - r.cx),
        rad: Math.hypot(x - r.cx, y - r.cy),
        z,
        H,
        u,
        v,
        curv: curved ? curvatureAt(r.nxy, k, set.N, r.perimeter) : 0,
      });
      data[jj * MASK_W + ii] = Math.round(255 * Math.min(1, Math.max(0, m)));
    }
  }
  return data;
}

const patCache = new WeakMap<MaskPattern, { key: unknown[]; data: Uint8Array }>();

/**
 * The pattern mask (noise, stripes, image, curvature ...) unwrapped like a painted mask:
 * OVERLAY_W x OVERLAY_H bytes, x = angle around Z, y = height. Every texel is judged at the point of the
 * sliced contour seen at that angle and height, with that point's radius and curvature, so what
 * is shown is what the slicer textures.
 */
export function patternTexture(
  mesh: Float32Array,
  s: SliceSettings,
  pattern: MaskPattern,
  image: Mask | null | undefined,
): Uint8Array {
  const curved = pattern.kind === 'curvature';
  const step = curved ? Math.max(0.5, s.segLen) : 2;
  const key = [mesh, image, step];
  const hit = patCache.get(pattern);
  if (hit && hit.key.every((k, i) => k === key[i])) return hit.data;
  const data = rasterize(mesh, s, step, curved, (c) => patternMask(pattern, c, image));
  patCache.set(pattern, { key, data });
  return data;
}

/** A decal unwrapped the same way: its picture (bright = raised) where it sits, 0 elsewhere. */
export function decalTexture(
  mesh: Float32Array,
  s: SliceSettings,
  place: ImagePlacement,
  image: Mask,
  invert: boolean,
): Uint8Array {
  return rasterize(mesh, s, 2, false, (c) => {
    const uv = placedUV(place, c.ang, c.rad, c.z);
    if (!uv) return 0;
    const g = sampleImage(blurredImage(image, place.blur), uv[0], uv[1]);
    // a little tint across the whole picture so dark parts still show where it is
    return 0.2 + 0.8 * (invert ? 1 - g : g);
  });
}

/** Whether a texture is limited by a painted mask or a pattern at all. */
export const hasMask = (t: TextureLayer, painted: Mask | undefined): boolean =>
  Boolean(painted) || Boolean(t.maskPattern);

/**
 * Where a texture applies by its masks (painted times pattern), unwrapped like a painted mask;
 * 255 everywhere when it has neither.
 */
export function effectiveMask(
  mesh: Float32Array,
  s: SliceSettings,
  t: TextureLayer,
  painted: Mask | undefined,
  patternImage: Mask | null | undefined,
): Uint8Array {
  const pat = t.maskPattern ? patternTexture(mesh, s, t.maskPattern, patternImage) : null;
  const out = new Uint8Array(MASK_W * MASK_H);
  for (let jj = 0; jj < MASK_H; jj++)
    for (let ii = 0; ii < MASK_W; ii++) {
      const i = jj * MASK_W + ii;
      const p = painted ? sampleMask(painted, (ii + 0.5) / MASK_W, (jj + 0.5) / MASK_H) : 1;
      out[i] = Math.round(p * (pat ? pat[i] : 255));
    }
  return out;
}

/** Rows of the layer-centre table (height 0..model height). */
export const CENTRE_ROWS = 256;

/**
 * The sliced layer's centre at every height, as RGBA floats (x, y, 0, 1) per row: pictures
 * (decals, image masks) are placed around it, so the model view can draw them per pixel exactly
 * where the slicer puts them.
 */
export function centreTable(mesh: Float32Array, s: SliceSettings): Float32Array {
  const out = new Float32Array(CENTRE_ROWS * 4);
  const lk = lookupFor(mesh, s, 2);
  for (let jj = 0; jj < CENTRE_ROWS; jj++) {
    out[4 * jj + 3] = 1;
    if (!lk) continue;
    const z = ((jj + 0.5) / CENTRE_ROWS) * lk.set.zmax;
    const j = Math.min(lk.set.layers - 1, Math.max(0, Math.round(z / lk.rowH - 0.5)));
    out[4 * jj] = lk.set.rings[j].cx;
    out[4 * jj + 1] = lk.set.rings[j].cy;
  }
  return out;
}
