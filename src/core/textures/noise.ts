import { blurredImage, sampleImage } from './mask';
import { DEFAULT_PLACEMENT, placedUV } from './placement';
import type { Mask, MaskPattern, PatternKind } from '../types';

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- 3D simplex noise (after Gustavson), seeded permutation table ----

/** The 12 gradient directions, flat (x, y, z per entry). */
const G3 = new Float64Array([
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1,
  0, 1, -1, 0, -1, -1,
]);
const permCache = new Map<number, Uint8Array>();
/** permutation index (0..11 gradient, times 3) per table entry, for the last seed asked for */
let lastSeed = NaN;
let lastPerm: Uint8Array = new Uint8Array(512);
let lastGrad: Uint8Array = new Uint8Array(512);
/** permutation and gradient index tables per (small, whole) seed: fbm switches seed every octave */
const tables: ([Uint8Array, Uint8Array] | undefined)[] = [];

function perm(seed: number): Uint8Array {
  const key = Math.round(seed);
  let p = permCache.get(key);
  if (p) return p;
  const base = Array.from({ length: 256 }, (_, i) => i);
  let s = (key * 2654435761 + 1013904223) >>> 0;
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  if (permCache.size > 32) permCache.clear();
  permCache.set(key, p);
  return p;
}

const F3 = 1 / 3;
const G = 1 / 6;

/**
 * Simplex noise, about -1..1. Called millions of times per slice (fuzzy skin, pattern masks):
 * written without closures, array destructuring or map lookups on the hot path.
 */
export function simplex3(x: number, y: number, z: number, seed = 0): number {
  if (seed !== lastSeed) {
    lastSeed = seed;
    const key = Math.round(seed);
    const small = key >= 0 && key < 4096;
    let tb = small ? tables[key] : undefined;
    if (!tb) {
      const p = perm(seed);
      const g = new Uint8Array(512);
      for (let n = 0; n < 512; n++) g[n] = (p[n] % 12) * 3;
      tb = [p, g];
      if (small) tables[key] = tb;
    }
    lastPerm = tb[0];
    lastGrad = tb[1];
  }
  const P = lastPerm;
  const GI = lastGrad;
  const s = (x + y + z) * F3;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const k = Math.floor(z + s);
  const t = (i + j + k) * G;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const z0 = z - (k - t);
  let i1 = 0;
  let j1 = 0;
  let k1 = 0;
  let i2 = 0;
  let j2 = 0;
  let k2 = 0;
  if (x0 >= y0) {
    if (y0 >= z0) {
      i1 = 1;
      i2 = 1;
      j2 = 1;
    } else if (x0 >= z0) {
      i1 = 1;
      i2 = 1;
      k2 = 1;
    } else {
      k1 = 1;
      i2 = 1;
      k2 = 1;
    }
  } else if (y0 < z0) {
    k1 = 1;
    j2 = 1;
    k2 = 1;
  } else if (x0 < z0) {
    j1 = 1;
    j2 = 1;
    k2 = 1;
  } else {
    j1 = 1;
    i2 = 1;
    j2 = 1;
  }
  const ii = i & 255;
  const jj = j & 255;
  const kk = k & 255;
  let n = 0;
  let a = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
  if (a > 0) {
    const g = GI[ii + P[jj + P[kk]]];
    a *= a;
    n += a * a * (G3[g] * x0 + G3[g + 1] * y0 + G3[g + 2] * z0);
  }
  const x1 = x0 - i1 + G;
  const y1 = y0 - j1 + G;
  const z1 = z0 - k1 + G;
  a = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
  if (a > 0) {
    const g = GI[ii + i1 + P[jj + j1 + P[kk + k1]]];
    a *= a;
    n += a * a * (G3[g] * x1 + G3[g + 1] * y1 + G3[g + 2] * z1);
  }
  const x2 = x0 - i2 + 2 * G;
  const y2 = y0 - j2 + 2 * G;
  const z2 = z0 - k2 + 2 * G;
  a = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
  if (a > 0) {
    const g = GI[ii + i2 + P[jj + j2 + P[kk + k2]]];
    a *= a;
    n += a * a * (G3[g] * x2 + G3[g + 1] * y2 + G3[g + 2] * z2);
  }
  const x3 = x0 - 1 + 3 * G;
  const y3 = y0 - 1 + 3 * G;
  const z3 = z0 - 1 + 3 * G;
  a = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
  if (a > 0) {
    const g = GI[ii + 1 + P[jj + 1 + P[kk + 1]]];
    a *= a;
    n += a * a * (G3[g] * x3 + G3[g + 1] * y3 + G3[g + 2] * z3);
  }
  return 32 * n;
}

/** Layered simplex noise (fractal), normalised to about -1..1. */
function fbm(
  x: number,
  y: number,
  z: number,
  seed: number,
  octaves: number,
  gain: number,
  shape: 'plain' | 'ridged' | 'billow',
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    let n = simplex3(x * f, y * f, z * f, seed + o * 17);
    if (shape === 'ridged') n = 1 - 2 * Math.abs(n);
    else if (shape === 'billow') n = 2 * Math.abs(n) - 1;
    sum += n * amp;
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return sum / norm;
}

// ---- 3D cellular (Worley) noise ----

const hash3 = (x: number, y: number, z: number, seed: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(seed + 1, 1274126177), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Distances to the nearest and second nearest feature point (cells of size 1). */
function worley(x: number, y: number, z: number, seed: number): [number, number] {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let f1 = 9;
  let f2 = 9;
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = xi + dx;
        const cy = yi + dy;
        const cz = zi + dz;
        const px = cx + hash3(cx, cy, cz, seed);
        const py = cy + hash3(cx, cy, cz, seed + 101);
        const pz = cz + hash3(cx, cy, cz, seed + 202);
        const d = Math.hypot(px - x, py - y, pz - z);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) f2 = d;
      }
  return [f1, f2];
}

// ---- the pattern mask ----

export const PATTERN_KINDS: readonly (readonly [PatternKind, string])[] = [
  ['simplex', 'Simplex noise'],
  ['billow', 'Billowy noise (soft lumps)'],
  ['ridged', 'Ridged noise (veins)'],
  ['cells', 'Cells (pebbles)'],
  ['cracks', 'Cracks (dried clay)'],
  ['stripes', 'Stripes'],
  ['checker', 'Checkerboard'],
  ['gradient', 'Gradient (bottom to top)'],
  ['curvature', 'Curvature (corners / flat areas)'],
  ['image', 'Image'],
];

/** An Offset texture's own pattern can also be the same everywhere, to paint where it goes. */
export const OFFSET_PATTERN_KINDS: readonly (readonly [PatternKind, string])[] = [
  ['everywhere', 'Everywhere (paint where it goes)'],
  ...PATTERN_KINDS,
];

export const DEFAULT_PATTERN: MaskPattern = {
  kind: 'simplex',
  scale: 20,
  detail: 3,
  stretch: 1,
  warp: 0,
  rotate: 0,
  coverage: 50,
  softness: 30,
  seed: 1,
  invert: false,
  curvature: 'either',
  tilesU: 1,
  tilesV: 1,
  place: DEFAULT_PLACEMENT,
};

/** Where a mask is asked for: angle around the object, radius, height (mm), model height. */
export interface PatternCtx {
  ang: number;
  rad: number;
  z: number;
  H: number;
  /** angle 0..1 and height / model height 0..1 */
  u: number;
  v: number;
  /** signed curvature of the contour, 1/mm, convex positive */
  curv?: number;
}

/** Raw 0..1 value of the pattern before coverage / softness. */
function patternField(p: MaskPattern, c: PatternCtx, image: Mask | null | undefined): number {
  const scale = Math.max(0.5, p.scale);
  const sz = Math.max(0.05, p.stretch);
  const seed = p.seed;
  // position on the surface, as a point on a cylinder so the noise is seamless around the object
  const cx = Math.cos(c.ang) * c.rad;
  const cy = Math.sin(c.ang) * c.rad;
  let x = cx / scale;
  let y = cy / scale;
  let z = c.z / (scale * sz);
  if (p.warp > 0) {
    const w = (p.warp / 100) * 1.5;
    x += w * simplex3(x * 0.6 + 11.3, y * 0.6, z * 0.6, seed + 5);
    y += w * simplex3(x * 0.6, y * 0.6 + 7.1, z * 0.6, seed + 6);
    z += w * simplex3(x * 0.6, y * 0.6, z * 0.6 + 3.7, seed + 7);
  }
  const lift = (n: number) => Math.min(1, Math.max(0, 0.5 + 0.75 * n));
  switch (p.kind) {
    case 'simplex':
      return lift(fbm(x, y, z, seed, p.detail, 0.5, 'plain'));
    case 'billow':
      return lift(fbm(x, y, z, seed, p.detail, 0.5, 'billow'));
    case 'ridged':
      return lift(fbm(x, y, z, seed, p.detail, 0.5, 'ridged'));
    case 'cells': {
      const [f1] = worley(x, y, z, seed);
      return Math.min(1, Math.max(0, 1 - f1 * 1.3));
    }
    case 'cracks': {
      const [f1, f2] = worley(x, y, z, seed);
      return 1 - smooth(0, 0.35, f2 - f1);
    }
    case 'stripes':
    case 'checker': {
      // pattern axes turned by `rotate`; a whole number of repeats fits around the object
      const a = (p.rotate * Math.PI) / 180;
      const circ = TAU * Math.max(c.rad, 1);
      const around = Math.max(1, Math.round((circ * Math.abs(Math.cos(a))) / scale));
      const wob =
        p.warp > 0 ? 0.75 * (p.warp / 100) * simplex3(x * 0.5, y * 0.5, z * 0.5, seed + 9) : 0;
      const along = c.u * around * (Math.cos(a) < 0 ? -1 : 1);
      const up = c.z / (scale * sz);
      const ph = along + up * Math.sin(a) + wob;
      if (p.kind === 'stripes') return 0.5 + 0.5 * Math.sin(TAU * ph);
      const q = up * Math.cos(a) + wob;
      return (Math.floor(2 * ph) + Math.floor(2 * q)) % 2 === 0 ? 1 : 0;
    }
    case 'gradient': {
      // direction: 0 = bottom to top, 90 = from the +X side round to the opposite side (a rise and
      // fall rather than a jump, so there is no seam); negative turns it the other way round
      const a = (p.rotate * Math.PI) / 180;
      const side = Math.abs(2 * (c.u - 0.5)); // 0 at +X, 1 at -X
      const sum = Math.cos(a) + Math.abs(Math.sin(a));
      const t = (c.v * Math.cos(a) + (a < 0 ? 1 - side : side) * Math.abs(Math.sin(a))) / sum;
      const bend = p.warp > 0 ? 0.25 * (p.warp / 100) * fbm(x, y, z, seed, 2, 0.5, 'plain') : 0;
      return Math.min(1, Math.max(0, t + bend));
    }
    case 'curvature':
    case 'everywhere':
      return 1; // handled in patternMask
    case 'image': {
      if (!image) return 1;
      // placed on the wall like a decal; outside the picture: -1 (the texture does not apply
      // there, inverted or not)
      const place = p.place ?? DEFAULT_PLACEMENT;
      const uv = placedUV(place, c.ang, c.rad, c.z);
      return uv ? sampleImage(blurredImage(image, place.blur), uv[0], uv[1]) : -1;
    }
  }
}

/** Mask strength 0..1 of a pattern at a point. */
export function patternMask(p: MaskPattern, c: PatternCtx, image?: Mask | null): number {
  if (p.kind === 'everywhere') return 1;
  if (p.kind === 'curvature') {
    // sharper than `scale` mm radius: curvature x radius >= 1
    const k = c.curv ?? 0;
    const mode = p.curvature ?? 'either';
    const eff = mode === 'convex' ? k : mode === 'concave' ? -k : Math.abs(k);
    const half = (p.softness / 100) * 0.9 + 1e-3;
    const m = smooth(1 - half, 1 + half, Math.max(0, eff) * Math.max(0.5, p.scale));
    return p.invert ? 1 - m : m;
  }
  const v = patternField(p, c, image);
  let m: number;
  if (p.kind === 'image') {
    if (v < 0) return 0; // outside the picture: never applies, also when inverted
    m = v;
  } else {
    const half = (p.softness / 100) * 0.5 + 1e-3;
    const thr = (1 - p.coverage / 100) * (1 + 2 * half) - half;
    m = smooth(thr - half, thr + half, v);
  }
  return p.invert ? 1 - m : m;
}
