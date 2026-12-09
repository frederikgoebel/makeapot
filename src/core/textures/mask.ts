import type { Mask } from '../types';

export const MASK_W = 256;
export const MASK_H = 256;
const TAU = Math.PI * 2;

export function createMask(fill: number): Mask {
  return { width: MASK_W, height: MASK_H, data: new Uint8Array(MASK_W * MASK_H).fill(fill) };
}

export function cloneMask(m: Mask): Mask {
  return { ...m, data: m.data.slice() };
}

export function invertMask(m: Mask): Mask {
  const out = cloneMask(m);
  for (let i = 0; i < out.data.length; i++) out.data[i] = 255 - out.data[i];
  return out;
}

/** Angle in 0..1 around the vertical axis for a point (x, y). */
export function angleU(x: number, y: number): number {
  return Math.atan2(y, x) / TAU + 0.5;
}

/** Bilinear sample, u wraps around, v is clamped. Returns 0..1. */
export function sampleMask(m: Mask, u: number, v: number): number {
  const { width: W, height: H, data } = m;
  const fx = u * W - 0.5;
  const fy = Math.min(H - 1, Math.max(0, v * H - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const xa = ((x0 % W) + W) % W;
  const xb = (xa + 1) % W;
  const ya = y0;
  const yb = Math.min(H - 1, y0 + 1);
  const top = data[ya * W + xa] * (1 - tx) + data[ya * W + xb] * tx;
  const bottom = data[yb * W + xa] * (1 - tx) + data[yb * W + xb] * tx;
  return (top * (1 - ty) + bottom * ty) / 255;
}

/** Bilinear sample of an image at (u, v) in 0..1 (v up); 0 outside the picture. Returns 0..1. */
export function sampleImage(m: Mask, u: number, v: number): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
  const { width: W, height: H, data } = m;
  const fx = Math.min(W - 1, Math.max(0, u * W - 0.5));
  const fy = Math.min(H - 1, Math.max(0, (1 - v) * H - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const top = data[y0 * W + x0] * (1 - tx) + data[y0 * W + x1] * tx;
  const bottom = data[y1 * W + x0] * (1 - tx) + data[y1 * W + x1] * tx;
  return (top * (1 - ty) + bottom * ty) / 255;
}

/**
 * Summed-area tables of pictures: (W + 1) x (H + 1), entry (x, y) = sum of the pixels above-left
 * (whole numbers; a 2048 x 2048 picture sums to at most 1.07e9, within 32 bits).
 */
const satCache = new WeakMap<Mask, Uint32Array>();
function sat(m: Mask): Uint32Array {
  let t = satCache.get(m);
  if (t) return t;
  const { width: W, height: H, data } = m;
  t = new Uint32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += data[y * W + x];
      t[(y + 1) * (W + 1) + x + 1] = t[y * (W + 1) + x + 1] + row;
    }
  }
  satCache.set(m, t);
  return t;
}

/** The area integral of the picture up to pixel position (x, y), x in 0..W, y in 0..H. */
function integral(t: Uint32Array, W: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(W, x0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const row = (yy: number) => t[yy * (W + 1) + x0] * (1 - tx) + t[yy * (W + 1) + x1] * tx;
  return ty > 0 ? row(y0) * (1 - ty) + row(y0 + 1) * ty : row(y0);
}

/**
 * The picture averaged over a rectangle centred on (u, v) (v up), `du` x `dv` wide in picture
 * units (at least one pixel, which is the same as a bilinear sample): what a path point that
 * covers that much of the picture should get, so details between the points blend in instead
 * of being skipped (jagged edges, stray pixels). 0 outside the picture. Returns 0..1.
 */
export function sampleImageArea(m: Mask, u: number, v: number, du: number, dv: number): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
  const { width: W, height: H } = m;
  const t = sat(m);
  const hw = Math.max(0.5, (du * W) / 2);
  const hh = Math.max(0.5, (dv * H) / 2);
  const cx = u * W;
  const cy = (1 - v) * H;
  const x0 = Math.min(W, Math.max(0, cx - hw));
  const x1 = Math.min(W, Math.max(0, cx + hw));
  const y0 = Math.min(H, Math.max(0, cy - hh));
  const y1 = Math.min(H, Math.max(0, cy + hh));
  const area = (x1 - x0) * (y1 - y0);
  if (area <= 1e-9) return sampleImage(m, u, v);
  const sum =
    integral(t, W, x1, y1) -
    integral(t, W, x0, y1) -
    integral(t, W, x1, y0) +
    integral(t, W, x0, y0);
  return Math.min(1, Math.max(0, sum / area / 255));
}

/** Box blur of one row or column (radius r, edges clamped), from `src` into `dst`. */
function boxLine(
  src: Float32Array,
  dst: Float32Array,
  start: number,
  stride: number,
  n: number,
  r: number,
): void {
  const at = (i: number) => src[start + Math.min(n - 1, Math.max(0, i)) * stride];
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += at(i);
  const w = 2 * r + 1;
  for (let i = 0; i < n; i++) {
    dst[start + i * stride] = sum / w;
    sum += at(i + r + 1) - at(i - r);
  }
}

const blurCache = new WeakMap<Mask, Map<number, Mask>>();

/**
 * The picture blurred by `pct` % of its larger side (three box blurs each way, close to a
 * Gaussian). Kept per picture and amount, so the slicer and the view share it.
 */
export function blurredImage(m: Mask, pct: number | undefined): Mask {
  const r = Math.round((((pct ?? 0) / 100) * Math.max(m.width, m.height)) / 3);
  if (!(r >= 1)) return m;
  let per = blurCache.get(m);
  if (!per) blurCache.set(m, (per = new Map()));
  const hit = per.get(r);
  if (hit) return hit;
  const { width: W, height: H } = m;
  let a = Float32Array.from(m.data);
  let b = new Float32Array(W * H);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < H; y++) boxLine(a, b, y * W, 1, W, r);
    [a, b] = [b, a];
    for (let x = 0; x < W; x++) boxLine(a, b, x, W, H, r);
    [a, b] = [b, a];
  }
  const out: Mask = { width: W, height: H, data: Uint8Array.from(a, (v) => Math.round(v)) };
  if (per.size > 8) per.clear();
  per.set(r, out);
  return out;
}

/** A mask with nothing painted (a texture limited to its painted area, before any painting). */
export const EMPTY_MASK: Mask = { width: 1, height: 1, data: new Uint8Array(1) };

/** Is a texture limited to its painted area? (older saves: when a mask was painted) */
export const paintOnly = (t: { paintOnly?: boolean }, mask: Mask | null | undefined): boolean =>
  t.paintOnly ?? Boolean(mask);

/** The painted mask a texture is limited by: none when it applies everywhere in its range. */
export const paintedMask = (
  t: { paintOnly?: boolean },
  mask: Mask | null | undefined,
): Mask | null => (paintOnly(t, mask) ? (mask ?? EMPTY_MASK) : null);
