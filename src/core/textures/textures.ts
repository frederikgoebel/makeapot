import type { TextureLayer } from '../types';
import { curveAt, curveFast, type CurvePoint } from './curve';
import { blurredImage, sampleImage, sampleMask } from './mask';
import { placedUV } from './placement';
import { DEFAULT_PATTERN, patternMask } from './noise';
import { leanLimit, reduceRing } from './overhangReduce';

export interface TexCtx {
  z: number;
  /** total printed height, mm (for the height-range masks) */
  H: number;
  /** position around the loop, 0..1 (wraps) */
  t: number;
  /** distance travelled along the wall path so far, mm (texture noise is measured in mm along it, so the point spacing does not matter) */
  arc: number;
  /** z above which textures may start (top of floor) */
  zStart: number;
  fadeIn: number;
  /** layer height, mm */
  lh: number;
  /** angle around the vertical axis 0..1, and height / model height 0..1, for painted masks */
  u: number;
  v: number;
  /** angle (rad, atan2) and distance of the base point around the layer's centre, for decals */
  ang: number;
  rad: number;
  /** signed curvature of the contour here, 1/mm (convex +); only filled in for curvature masks */
  curv?: number;
}

const TAU = Math.PI * 2;

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

/** deterministic hash noise in [-1, 1] */
function hash(seed: number, n: number): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function valueNoise(seed: number, x: number): number {
  const xi = Math.floor(x);
  const t = smooth(x - xi);
  return hash(seed, xi) * (1 - t) + hash(seed, xi + 1) * t;
}

/** Size of one noise cell of a fuzzy texture, mm (no wavelength: about the old point spacing). */
export const fuzzySize = (l: TextureLayer): number =>
  Math.max(0.5, l.wavelength > 0 ? l.wavelength : 1.5);

function tri(phase: number): number {
  return 2 * Math.abs(2 * (phase - Math.floor(phase + 0.5))) - 1;
}

function heightMask(l: TextureLayer, z: number, H: number): number {
  const zf = (l.from / 100) * H;
  const zt = (l.to / 100) * H;
  if (z < zf || z > zt) return 0;
  // zero at `from`, eases in to full strength at `solidFrom`, holds until `solid`, eases out to
  // zero at `to` (older saves have no fade handles: both then sit on the ends = hard edges)
  const za = Math.min(zt, Math.max(zf, ((l.solidFrom ?? l.from) / 100) * H));
  const zs = Math.min(zt, Math.max(za, ((l.solid ?? l.to) / 100) * H));
  if (z < za) return za > zf ? smooth((z - zf) / (za - zf)) : 1;
  if (z <= zs || zt <= zs) return 1;
  return 1 - smooth((z - zs) / (zt - zs));
}

/** True when a texture uses a curvature mask, so callers know to compute the contour curvature. */
export const needsCurvature = (layers: TextureLayer[]): boolean =>
  layers.some(
    (l) =>
      l.enabled &&
      (l.maskPattern?.kind === 'curvature' ||
        (l.type === 'offset' && l.pattern?.kind === 'curvature')),
  );

/**
 * The mask values of the point being worked on: a layer's mask is asked for several times per
 * point (its offset, the clip weight of the layer below it, flow, blobs), and a noise pattern
 * costs a few noise lookups each time.
 */
let memoCtx: TexCtx | null = null;
const memo = new Map<TextureLayer, number>();

/** Painted mask times pattern mask (noise, stripes, image ...) at a point; 1 where there is none. */
function maskValue(l: TextureLayer, c: TexCtx): number {
  if (!l.mask && !l.maskPattern) return 1;
  if (c !== memoCtx) {
    memoCtx = c;
    memo.clear();
  } else {
    const v = memo.get(l);
    if (v !== undefined) return v;
  }
  let m = l.mask ? sampleMask(l.mask, c.u, c.v) : 1;
  if (m > 0 && l.maskPattern) m *= patternMask(l.maskPattern, c, l.maskImage);
  memo.set(l, m);
  return m;
}

/** Decal value 0..1 at this point (image placed on the surface, in mm); -1 outside the picture. */
function decalValue(l: TextureLayer, c: TexCtx): number {
  if (!l.image) return -1;
  const uv = placedUV(l, c.ang, c.rad, c.z);
  if (!uv) return -1;
  const g = sampleImage(blurredImage(l.image, l.blur), uv[0], uv[1]);
  return l.invert ? 1 - g : g;
}

function blendInto(off: number, value: number, m: number, blend: TextureLayer['blend']): number {
  // 'clip' / 'clipOut' add, weighted by the layer above (already in m)
  if (blend === 'max') return off + (Math.max(off, value) - off) * m;
  if (blend === 'replace') return off + (value - off) * m;
  return off + value * m;
}

/** Centre of mass (0..1) of a curve's area, so an asymmetric profile is judged at its middle. */
const centroidCache = new WeakMap<object, number>();
function curveCentroid(points: CurvePoint[] | undefined): number {
  if (!points || points.length < 2) return 0.5;
  const hit = centroidCache.get(points);
  if (hit !== undefined) return hit;
  let sum = 0;
  let mom = 0;
  for (let i = 0; i < 64; i++) {
    const x = (i + 0.5) / 64;
    const y = Math.max(0, curveAt(points, x));
    sum += y;
    mom += y * x;
  }
  const c = sum > 1e-9 ? mom / sum : 0.5;
  centroidCache.set(points, c);
  return c;
}

/**
 * Outdent 0..1: the height curve across the texture's range times the curve around the object.
 * Also returns the middle of the outdent this point belongs to (one cell of the grid of repeats):
 * its height and its offset around the object, so the fades and the mask can be judged once for
 * the whole outdent instead of point by point.
 */
function ledgeCell(
  l: TextureLayer,
  c: TexCtx,
): { value: number; zc: number; du: number; cell: number } | null {
  const zf = (l.from / 100) * c.H;
  const zt = (l.to / 100) * c.H;
  if (zt <= zf) return null;
  const n = Math.max(1, Math.round((zt - zf) / Math.max(l.wavelength, 0.1)));
  const s = Math.min(n - 1e-9, Math.max(0, ((c.z - zf) / (zt - zf)) * n));
  const k = Math.floor(s);
  const along = curveFast(l.curveV, s - k);
  // each repeat in height is turned a little further around the object
  const u = c.u + (k * (l.rotStep ?? 0)) / 360;
  const cnt = Math.max(1, l.count);
  const uc = u * cnt;
  const f = uc % 1;
  const fr = f < 0 ? f + 1 : f;
  const around = Math.floor(uc) % cnt;
  return {
    value: along * curveFast(l.curveA, fr),
    zc: zf + ((k + curveCentroid(l.curveV)) / n) * (zt - zf),
    du: (curveCentroid(l.curveA) - fr) / cnt,
    cell: k * cnt + (around < 0 ? around + cnt : around),
  };
}

/** The point's context moved to the middle of its outdent. */
function atOutdentCentre(c: TexCtx, zc: number, du: number): TexCtx {
  const u = c.u + du;
  return {
    ...c,
    z: zc,
    u: u - Math.floor(u),
    v: c.z > 1e-9 ? (c.v * zc) / c.z : c.v,
    ang: c.ang + du * TAU,
    t: c.t + du,
  };
}

/**
 * Sling 0..1: a triangular spike outward (the nozzle leaves the wall and comes back), in rows every
 * `wavelength` mm, `count` per row, each row turned by `rotStep` degrees, `layersDown` consecutive
 * layers drooping. `width` is its width along the wall in mm.
 */
function slingValue(l: TextureLayer, c: TexCtx): number {
  if (l.count < 1 || l.width <= 0) return 0;
  const down = Math.max(1, Math.round(l.layersDown ?? 1));
  const every = Math.max(down, l.wavelength > 0 ? Math.round(l.wavelength / c.lh) : 1);
  const layer = Math.floor(c.z / c.lh + 1e-6);
  if (layer % every >= down) return 0; // only the first `down` layers of each row droop
  const row = Math.floor(layer / every);
  const f = l.count * (c.t + (row * (l.rotStep ?? 0)) / 360);
  const arc = (f - Math.floor(f) - 0.5) * ((TAU * c.rad) / l.count);
  return Math.max(0, 1 - Math.abs(arc) / (l.width / 2));
}

/** Strength of every outdent already worked out in this slice, per layer and outdent. */
let cellCache = new WeakMap<TextureLayer, Map<number, number>>();

/** Forget the per-outdent values: call before evaluating a new wall (settings may have changed). */
export function resetTextureCache(): void {
  cellCache = new WeakMap();
}

/** Total radial offset (mm, along the outward normal) from all non-twist layers.
 * Layers are applied in list order like image layers: each one blends onto the result so far,
 * weighted by its height range and its (painted, grayscale) mask.
 */
export function radialOffset(layers: TextureLayer[], c: TexCtx): number {
  const gate = fadeGate(c);
  if (gate === 0) return 0;
  let off = 0;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.enabled || !isOffset(l)) continue;
    const t = offsetTerms(l, c, gate);
    if (!t) continue;
    const value = t[0];
    let m = t[1];
    if (l.blend === 'clip' || l.blend === 'clipOut') {
      m *= clipWeight(l, layers, i, c);
      if (m === 0) continue;
    }
    off = blendInto(off, value, m, l.blend);
  }
  return off * gate;
}

const fadeGate = (c: TexCtx) =>
  c.fadeIn > 0 ? smooth((c.z - c.zStart) / c.fadeIn) : c.z >= c.zStart ? 1 : 0;

/**
 * Layers that push the wall in or out (the others twist it, stand still, change the flow or
 * reduce overhangs, which needs whole rings: see ringOffsets).
 */
const isOffset = (l: TextureLayer) =>
  l.type !== 'twist' && l.type !== 'blobs' && l.type !== 'flow' && l.type !== 'reduce';

/** True when an enabled "Reduce overhangs" layer is in the stack (the wall then goes ring by ring). */
export const hasReducer = (layers: TextureLayer[]): boolean =>
  layers.some((l) => l.enabled && l.type === 'reduce');

/** What "Reduce overhangs" layers remember of the previous ring (see ringOffsets). */
export interface ReduceState {
  /** base points of the previous ring (x0, y0, x1, y1 ...) */
  base: Float64Array | null;
  /** per reducer layer: the offsets of the previous ring right after it (mm, corrected) */
  stages: Map<TextureLayer, Float64Array>;
}
export const newReduceState = (): ReduceState => ({ base: null, stages: new Map() });

/**
 * Radial offsets (mm along the outward normals) of one whole ring of points, in stack order.
 * Like radialOffset point by point, except for "Reduce overhangs" layers: such a layer looks at
 * the offsets the layers above it made, compares them with the previous ring at the same stage
 * and pulls back where the wall now leans further than the angle allows (spread along the
 * ring). The model's own lean is kept: where the model itself leans further, the textures may
 * not add to it, but the model is not changed (that is the model option). The layers below a
 * reducer add their offsets afterwards, so they may lean out again.
 *
 * @param ctx   texture context of every point (index = point index in the ring)
 * @param bx, by, nx, ny  base points and outward unit normals
 * @param state what the reducers remember of the previous ring; updated for the next ring
 * @param step  distance between neighbouring points, mm
 * @param dz    height between this ring and the previous one, mm
 */
export function ringOffsets(
  layers: TextureLayer[],
  ctx: TexCtx[],
  bx: Float64Array,
  by: Float64Array,
  nx: Float64Array,
  ny: Float64Array,
  state: ReduceState,
  step: number,
  dz: number,
): Float64Array {
  const n = ctx.length;
  const gate = new Float64Array(n);
  for (let k = 0; k < n; k++) gate[k] = fadeGate(ctx[k]);
  // how far the model itself leans out past the ring below at each point
  const baseOut = new Float64Array(n).fill(NaN);
  const pb = state.base;
  if (pb && pb.length === 2 * n)
    for (let k = 0; k < n; k++)
      baseOut[k] = (bx[k] - pb[2 * k]) * nx[k] + (by[k] - pb[2 * k + 1]) * ny[k];
  const off = new Float64Array(n);
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.enabled) continue;
    if (l.type === 'reduce') {
      const prev = state.stages.get(l);
      const lim = leanLimit(l.ohAngle ?? 35, dz);
      const out = new Float64Array(n).fill(NaN);
      const maxOut = new Float64Array(n);
      const maxIn = new Float64Array(n);
      const weight = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        if (prev && prev.length === n && !Number.isNaN(baseOut[k]))
          out[k] = baseOut[k] + off[k] * gate[k] - prev[k];
        maxOut[k] = Math.max(lim, baseOut[k] || 0);
        maxIn[k] = Math.max(lim, -(baseOut[k] || 0));
        if (gate[k] > 0) weight[k] = gate[k] * layerStrength(layers, i, ctx[k]);
      }
      const corr = reduceRing(out, maxOut, maxIn, weight, step, {
        angle: l.ohAngle ?? 35,
        strength: l.amplitude / 100,
        smooth: l.ohSmooth ?? 20,
        inward: !!l.ohInward,
      });
      const stage = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        if (gate[k] > 0) off[k] += corr[k] / gate[k];
        stage[k] = off[k] * gate[k];
      }
      state.stages.set(l, stage);
      continue;
    }
    if (!isOffset(l)) continue;
    for (let k = 0; k < n; k++) {
      if (gate[k] === 0) continue;
      const t = offsetTerms(l, ctx[k], gate[k]);
      if (!t) continue;
      let m = t[1];
      if (l.blend === 'clip' || l.blend === 'clipOut') {
        m *= clipWeight(l, layers, i, ctx[k]);
        if (m === 0) continue;
      }
      off[k] = blendInto(off[k], t[0], m, l.blend);
    }
  }
  const base = new Float64Array(2 * n);
  for (let k = 0; k < n; k++) {
    base[2 * k] = bx[k];
    base[2 * k + 1] = by[k];
  }
  state.base = base;
  for (let k = 0; k < n; k++) off[k] *= gate[k];
  return off;
}

/**
 * One offset layer at a point: its offset in mm and its weight (height range x masks; for an
 * outdent judged at the outdent's centre). Null where it does nothing.
 */
function offsetTerms(l: TextureLayer, c: TexCtx, gate: number): [number, number] | null {
  if (l.type === 'ledge') {
    // an outdent is one piece: the height range, the fade-in and the mask are taken at its
    // middle, so the whole outdent gets the same strength instead of being cut up by them
    const cell = ledgeCell(l, c);
    if (!cell || cell.value === 0) return null;
    // the same for every point of the outdent: worked out once per outdent (except for a
    // curvature mask, which looks at the point's own contour)
    const perPoint = l.maskPattern?.kind === 'curvature';
    let cells = perPoint ? undefined : cellCache.get(l);
    let mg = cells?.get(cell.cell);
    if (mg === undefined) {
      const cc = atOutdentCentre(c, cell.zc, cell.du);
      mg = heightMask(l, cc.z, cc.H);
      if (mg !== 0) mg *= maskValue(l, cc);
      if (mg !== 0) mg *= fadeGate({ ...c, z: cc.z });
      if (!perPoint) {
        if (!cells) cellCache.set(l, (cells = new Map()));
        cells.set(cell.cell, mg);
      }
    }
    if (mg === 0) return null;
    return [l.amplitude * cell.value, mg / gate];
  }
  let m = heightMask(l, c.z, c.H);
  if (m === 0) return null;
  m *= maskValue(l, c);
  if (m === 0) return null;
  if (l.type === 'sling') {
    const value = l.amplitude * slingValue(l, c);
    return value === 0 ? null : [value, m];
  }
  const phase = l.count * c.t + (l.wavelength > 0 ? c.z / l.wavelength : 0);
  let v = 0;
  switch (l.type) {
    case 'fuzzy':
      v = valueNoise(l.seed, c.arc / fuzzySize(l));
      break;
    case 'wave':
      v = Math.sin(TAU * phase);
      break;
    case 'zigzag':
      v = tri(phase);
      break;
    case 'ribs':
      v = 2 * Math.sqrt(Math.abs(Math.sin(Math.PI * phase))) - 1;
      break;
    case 'decal':
      v = decalValue(l, c);
      if (v < 0) return null;
      break;
    case 'offset':
      // the pattern 0..1 itself is the offset: out by the strength (in, when negative);
      // an image pattern without a picture yet does nothing
      if (l.pattern?.kind === 'image' && !l.patternImage) return null;
      v = patternMask(
        l.pattern ?? DEFAULT_PATTERN,
        { ang: c.ang, rad: c.rad, z: c.z, H: c.H, u: c.u, v: c.v, curv: c.curv },
        l.patternImage,
      );
      break;
  }
  return [l.amplitude * v, m];
}

/**
 * How much layer i is "there" at this point, 0..1: for a layer that pushes the wall, its
 * offset relative to its full amplitude times its weight; for blobs and flow their height range
 * and masks; for a twist its height range. A layer set to "mask by layer above" is itself only
 * there where the layer above it is.
 */
function layerStrength(layers: TextureLayer[], i: number, c: TexCtx): number {
  const l = layers[i];
  let st: number;
  if (l.type === 'twist') st = heightMask(l, c.z, c.H);
  else if (l.type === 'blobs' || l.type === 'flow' || l.type === 'reduce') {
    st = heightMask(l, c.z, c.H);
    if (st > 0) st *= maskValue(l, c);
  } else {
    const gate = fadeGate(c) || 1;
    const t = offsetTerms(l, c, gate);
    st = t && l.amplitude !== 0 ? Math.min(1, Math.abs(t[0] / l.amplitude)) * Math.min(1, t[1]) : 0;
  }
  if (st > 0) st *= clipWeight(l, layers, i, c);
  return st;
}

/**
 * How much a layer is let through by the layer above: 'clip' only where that one applies,
 * 'clipOut' only where it does not; 1 for the other blend modes.
 */
function clipWeight(l: TextureLayer, layers: TextureLayer[], i: number, c: TexCtx): number {
  if (l.blend === 'clip') return strengthAbove(layers, i, c);
  if (l.blend === 'clipOut') return 1 - strengthAbove(layers, i, c);
  return 1;
}

/** Strength of the nearest enabled layer above layer i (earlier in the list); 0 if none. */
function strengthAbove(layers: TextureLayer[], i: number, c: TexCtx): number {
  for (let j = i - 1; j >= 0; j--) if (layers[j].enabled) return layerStrength(layers, j, c);
  return 0;
}

/** Twist angle in radians at height z. */
export function twistAngle(layers: TextureLayer[], z: number, H: number): number {
  let a = 0;
  for (const l of layers) {
    if (!l.enabled || l.type !== 'twist') continue;
    const zf = (l.from / 100) * H;
    const zt = (l.to / 100) * H;
    const f = zt > zf ? Math.min(1, Math.max(0, (z - zf) / (zt - zf))) : 0;
    a += ((l.amplitude * Math.PI) / 180) * smooth(f);
  }
  return a;
}

/**
 * Seconds to stand still (while extruding) at this point, to build up a blob of clay.
 * Scaled by the fades and the painted mask.
 * Blobs sit in rows every `wavelength` mm (rounded to whole layers; 0 = every layer),
 * `count` per row, and alternate rows are shifted by half a spacing. A blob is placed at
 * the first point past each blob position; `dt` is the loop step between points.
 */
export function dwellSeconds(
  layers: TextureLayer[],
  c: TexCtx,
  layerHeight: number,
  dt: number,
): number {
  if (c.z < c.zStart) return 0;
  const gate = c.fadeIn > 0 ? smooth((c.z - c.zStart) / c.fadeIn) : 1;
  let total = 0;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.enabled || l.type !== 'blobs' || l.count < 1 || l.amplitude <= 0) continue;
    // the dwell time scales with everything that fades the effect: the height range and its
    // soft edges, the start fade-in, and the painted mask (a half-painted spot gets half the dwell)
    let m = heightMask(l, c.z, c.H) * gate;
    m *= maskValue(l, c);
    if (m > 0) m *= clipWeight(l, layers, i, c);
    if (l.amplitude * m < 0.02) continue;
    const every = l.wavelength > 0 ? Math.max(1, Math.round(l.wavelength / layerHeight)) : 1;
    const layer = Math.floor(c.z / layerHeight + 1e-6);
    if (layer % every !== 0) continue;
    const off = 0.5 * ((layer / every) % 2);
    if (Math.floor(l.count * c.t + off) !== Math.floor(l.count * (c.t - dt) + off))
      total += l.amplitude * m;
  }
  return total;
}

/** How far the nozzle rises (mm) while standing still extruding a blob. */
export function blobLift(layers: TextureLayer[]): number {
  let lift = 0;
  for (const l of layers) if (l.enabled && l.type === 'blobs') lift = Math.max(lift, l.lift ?? 0);
  return lift;
}

/**
 * Extrusion multiplier at this point (1 = unchanged) from the 'flow' layers: each adds
 * amplitude % (positive = more clay, negative = less) times its pattern, height range and masks.
 * The pattern is constant, or a sine around / up the object when `count` or `wavelength` is set.
 */
export function flowFactor(layers: TextureLayer[], c: TexCtx): number {
  if (c.z < c.zStart) return 1;
  const gate = c.fadeIn > 0 ? smooth((c.z - c.zStart) / c.fadeIn) : 1;
  let f = 1;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.enabled || l.type !== 'flow' || l.amplitude === 0) continue;
    let m = heightMask(l, c.z, c.H) * gate;
    if (m === 0) continue;
    m *= maskValue(l, c);
    if (m > 0) m *= clipWeight(l, layers, i, c);
    if (m === 0) continue;
    const wavy = l.count > 0 || l.wavelength > 0;
    const v = wavy
      ? Math.sin(TAU * (l.count * c.t + (l.wavelength > 0 ? c.z / l.wavelength : 0)))
      : 1;
    f += (l.amplitude / 100) * v * m;
  }
  return Math.max(0.05, f);
}

/** True when any enabled layer changes the extrusion rate. */
export const hasFlow = (layers: TextureLayer[]): boolean =>
  layers.some((l) => l.enabled && l.type === 'flow' && l.amplitude !== 0);
