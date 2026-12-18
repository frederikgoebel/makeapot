import { curvatureAt } from '../geometry/contour';
import { meshHeight } from '../geometry/mesh';
import { buildRings, type RingSet } from '../toolpath/rings';
import type { Mask, MaskPattern, SliceSettings, TextureLayer } from '../types';
import { angleU, paintedMask, paintOnly } from './mask';
import { paintAt, paintFrame, shellFor } from './paint';

/** Resolution of the masks drawn on the model (finer than the painted masks: sharper edges). */
export const OVERLAY_W = 512;
export const OVERLAY_H = 512;
const MASK_W = OVERLAY_W;
const MASK_H = OVERLAY_H;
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

/**
 * Where ring j is seen from the Z axis at angle u (0..1), the way painted masks are mapped:
 * between the two ring points around that angle (interpolated, so the result does not jump from
 * point to point), and the nearer of the two (for its curvature).
 */
function pointAtU(lk: Lookup, j: number, u: number): { x: number; y: number; k: number } {
  const { idx, u: us } = ringOrder(lk, j);
  const n = us.length;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (us[mid] < u) lo = mid + 1;
    else hi = mid;
  }
  const a = lo % n; // first at or after u (wrapping)
  const b = (lo - 1 + n) % n; // last before u
  const ua = us[a] + (lo >= n ? 1 : 0);
  const ub = us[b] - (lo === 0 ? 1 : 0);
  const span = ua - ub;
  const t = span > 1e-12 ? (u - ub) / span : 0;
  const xy = lk.set.rings[j].xy;
  const ka = idx[a];
  const kb = idx[b];
  return {
    x: xy[2 * kb] + (xy[2 * ka] - xy[2 * kb]) * t,
    y: xy[2 * kb + 1] + (xy[2 * ka + 1] - xy[2 * kb + 1]) * t,
    k: t >= 0.5 ? ka : kb,
  };
}

/** Point of the sliced surface seen at a texel: its angle, radius and curvature around its layer. */
export interface TexelCtx {
  ang: number;
  rad: number;
  z: number;
  H: number;
  u: number;
  v: number;
  curv: number;
  /** what one texel covers along the wall and up, mm (pictures are averaged over it) */
  step: number;
  lh: number;
}

/**
 * Any value over the wall, unwrapped: w x h values (x = angle around Z, y = height from the
 * bottom row up), each judged at the point of the sliced contour seen at that angle and height.
 * Null when the model cannot be sliced.
 */
export function unwrapField(
  mesh: Float32Array,
  s: SliceSettings,
  f: (c: TexelCtx) => number,
  w: number,
  h: number,
  curved: boolean,
  step = 2,
): Float32Array | null {
  const lk = lookupFor(mesh, s, step);
  if (!lk) return null;
  const data = new Float32Array(w * h);
  const { set, rowH } = lk;
  const H = set.zmax;
  for (let jj = 0; jj < h; jj++) {
    const v = (jj + 0.5) / h;
    const z = v * H;
    // between the two rings around this height (no steps from ring to ring)
    const fj = Math.min(set.layers - 1, Math.max(0, z / rowH - 0.5));
    const j0 = Math.floor(fj);
    const j1 = Math.min(set.layers - 1, j0 + 1);
    const wt = fj - j0;
    const r0 = set.rings[j0];
    const r1 = set.rings[j1];
    const cx = r0.cx + (r1.cx - r0.cx) * wt;
    const cy = r0.cy + (r1.cy - r0.cy) * wt;
    const near = wt < 0.5 ? j0 : j1;
    for (let ii = 0; ii < w; ii++) {
      const u = (ii + 0.5) / w;
      const p0 = pointAtU(lk, j0, u);
      const p1 = j1 === j0 ? p0 : pointAtU(lk, j1, u);
      const x = p0.x + (p1.x - p0.x) * wt;
      const y = p0.y + (p1.y - p0.y) * wt;
      const rn = set.rings[near];
      data[jj * w + ii] = f({
        ang: Math.atan2(y - cy, x - cx),
        rad: Math.hypot(x - cx, y - cy),
        z,
        H,
        u,
        v,
        curv: curved ? curvatureAt(rn.nxy, (near === j0 ? p0 : p1).k, set.N, rn.perimeter) : 0,
        step: (2 * Math.PI * Math.hypot(x, y)) / w,
        lh: H / h,
      });
    }
  }
  return data;
}

/** Fill an unwrapped texture (MASK_W x MASK_H bytes) with f (0..1) at every texel. */
function rasterize(
  mesh: Float32Array,
  s: SliceSettings,
  step: number,
  curved: boolean,
  f: (c: TexelCtx) => number,
): Uint8Array {
  const data = new Uint8Array(MASK_W * MASK_H).fill(255);
  const vals = unwrapField(mesh, s, f, MASK_W, MASK_H, curved, step);
  if (!vals) return data;
  for (let i = 0; i < vals.length; i++)
    data[i] = Math.round(255 * Math.min(1, Math.max(0, vals[i])));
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
  /** a grid's painted shape */
  shape?: Mask | null,
): Uint8Array {
  const curved = pattern.kind === 'curvature';
  const step = curved ? Math.max(0.5, s.segLen) : 2;
  // a painted shape changes in place: its bytes' sum tells a new stroke
  const key = [mesh, image, step, shape, shape ? sumOf(shape.data) : 0];
  const hit = patCache.get(pattern);
  if (hit && hit.key.every((k, i) => k === key[i])) return hit.data;
  const frame = paintFrame(mesh);
  const data = rasterize(mesh, s, step, curved, (c) =>
    patternMask(pattern, { ...c, frame }, image, shape),
  );
  patCache.set(pattern, { key, data });
  return data;
}

/** An Offset texture's own pattern, when it does not cover everything (it shows with the mask). */
export const ownPattern = (t: TextureLayer): MaskPattern | null =>
  t.type === 'offset' && t.pattern && t.pattern.kind !== 'everywhere' ? t.pattern : null;

/** Whether a texture is limited by a painted mask or a pattern at all. */
export const hasMask = (t: TextureLayer, painted: Mask | undefined): boolean =>
  paintOnly(t, painted) || Boolean(t.maskPattern) || ownPattern(t) !== null;

/**
 * Where a texture applies by its masks (painted times mask pattern; an Offset texture also times
 * its own pattern), as a volume over the model's paint box (paint.ts): filled in next to the
 * surface (the shell), where the model view reads it; 255 there when it has no mask.
 */
export function effectiveVolume(
  mesh: Float32Array,
  s: SliceSettings,
  t: TextureLayer,
  painted: Mask | undefined,
  maskImage: Mask | null | undefined,
  patternImage?: Mask | null,
): Uint8Array {
  const shell = shellFor(mesh);
  const { dims, frame, list } = shell;
  const pat = t.maskPattern ? patternTexture(mesh, s, t.maskPattern, maskImage, t.maskShape) : null;
  // a mask that is not used (applies everywhere in its range) does not count
  painted = paintedMask(t, painted) ?? undefined;
  const own = ownPattern(t);
  // an image pattern without its picture yet pushes nothing out
  const ownPat = !own
    ? null
    : own.kind === 'image' && !patternImage
      ? new Uint8Array(MASK_W * MASK_H)
      : patternTexture(mesh, s, own, patternImage, t.patternShape);
  const same =
    painted && painted.width === dims.nx && painted.height === dims.ny && painted.depth === dims.nz;
  const out = new Uint8Array(dims.nx * dims.ny * dims.nz);
  const sx = (2 * frame.ext) / dims.nx;
  const sy = (2 * frame.ext) / dims.ny;
  const sz = frame.H / dims.nz;
  const plane = dims.nx * dims.ny;
  for (let n = 0; n < list.length; n++) {
    const idx = list[n];
    const k = Math.floor(idx / plane);
    const j = Math.floor((idx - k * plane) / dims.nx);
    const i = idx - k * plane - j * dims.nx;
    const x = (i + 0.5) * sx - frame.ext;
    const y = (j + 0.5) * sy - frame.ext;
    const z = (k + 0.5) * sz;
    let v = 255;
    if (painted) v = same ? painted.data[idx] : Math.round(255 * paintAt(painted, frame, x, y, z));
    if (v > 0 && (pat || ownPat)) {
      const ii = Math.min(MASK_W - 1, Math.floor(angleU(x, y) * MASK_W));
      const jj = Math.min(MASK_H - 1, Math.max(0, Math.floor((z / frame.H) * MASK_H)));
      const q = jj * MASK_W + ii;
      if (pat) v = (v * pat[q]) / 255;
      if (ownPat) v = (v * ownPat[q]) / 255;
    }
    out[idx] = Math.round(v);
  }
  return out;
}

/** Rows of the layer-centre table (height 0..model height). */
export const CENTRE_ROWS = 1024;

/**
 * The sliced layer's centre at every height, as RGBA floats (x, y, 0, 1) per row: pictures
 * (image patterns) are placed around it, so the model view can draw them per pixel exactly
 * where the slicer puts them.
 */
export function centreTable(mesh: Float32Array, s: SliceSettings): Float32Array {
  const out = new Float32Array(CENTRE_ROWS * 4);
  const lk = lookupFor(mesh, s, 2);
  for (let jj = 0; jj < CENTRE_ROWS; jj++) {
    out[4 * jj + 3] = 1;
    if (!lk) continue;
    const z = ((jj + 0.5) / CENTRE_ROWS) * lk.set.zmax;
    // between the two rings around this height (no steps from ring to ring)
    const fj = Math.min(lk.set.layers - 1, Math.max(0, z / lk.rowH - 0.5));
    const j0 = Math.floor(fj);
    const j1 = Math.min(lk.set.layers - 1, j0 + 1);
    const w = fj - j0;
    const a = lk.set.rings[j0];
    const b = lk.set.rings[j1];
    out[4 * jj] = a.cx + (b.cx - a.cx) * w;
    out[4 * jj + 1] = a.cy + (b.cy - a.cy) * w;
  }
  return out;
}

function sumOf(d: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i];
  return s;
}
