/** How a picture (decal or image mask) sits on the wall. */
export type RepeatMode = 'once' | 'count' | 'fill';

export interface ImagePlacement {
  /** centre angle around Z (deg, 0 = +X) */
  angle: number;
  /** centre height above the bed, mm */
  zc: number;
  /** size on the surface, mm */
  width: number;
  hgt: number;
  /** rotation on the wall, deg */
  rot: number;
  /** keep width and height in proportion when one of them changes (default on) */
  lockScale?: boolean;
  /** once; `count` copies evenly around; or as many as fit around until they touch */
  repeat?: RepeatMode;
  repeatCount?: number;
  /** mm between copies side by side with Fill around */
  gapU?: number;
  /** up and down: once; `count` copies stacked upwards from the first; or repeated over the whole height */
  repeatV?: RepeatMode;
  repeatVCount?: number;
  /** mm between copies stacked up and down */
  gapV?: number;
  /** blur of the picture before it is used, % of its size */
  blur?: number;
}

export const DEFAULT_PLACEMENT: ImagePlacement = {
  angle: 0,
  zc: 60,
  width: 60,
  hgt: 60,
  rot: 0,
  lockScale: true,
  repeat: 'once',
  repeatCount: 4,
  gapU: 0,
  repeatV: 'once',
  repeatVCount: 3,
  gapV: 0,
  blur: 0,
};

const TAU = Math.PI * 2;

/** Copies around the object at this radius. */
export function copiesAround(p: ImagePlacement, rad: number): number {
  if (p.repeat === 'count')
    return Math.max(1, Math.round(p.repeatCount ?? DEFAULT_PLACEMENT.repeatCount ?? 4));
  if (p.repeat === 'fill')
    return Math.max(1, Math.floor((TAU * rad) / Math.max(1, p.width + Math.max(0, p.gapU ?? 0))));
  return 1;
}

/**
 * Picture coordinates (u, v in 0..1, v up) of a wall point given by its angle (rad) and distance
 * around the layer's centre and its height; null outside every copy of the picture.
 */
export function placedUV(
  p: ImagePlacement,
  ang: number,
  rad: number,
  z: number,
): [number, number] | null {
  if (p.width <= 0 || p.hgt <= 0) return null;
  const period = TAU / copiesAround(p, rad);
  // angle from the nearest copy's centre
  let da = ang - (p.angle * Math.PI) / 180;
  da -= period * Math.round(da / period);
  const s = da * rad;
  let dz = z - p.zc;
  // copies up and down: from the copy whose centre is nearest
  const rv = p.repeatV ?? 'once';
  if (rv !== 'once') {
    const P = p.hgt + Math.max(0, p.gapV ?? 0);
    let k = Math.round(dz / P);
    if (rv === 'count') {
      const n = Math.max(1, Math.round(p.repeatVCount ?? DEFAULT_PLACEMENT.repeatVCount ?? 3));
      k = Math.min(n - 1, Math.max(0, k));
    }
    dz -= k * P;
  }
  const r = (-p.rot * Math.PI) / 180;
  const u = (s * Math.cos(r) - dz * Math.sin(r)) / p.width + 0.5;
  const v = (s * Math.sin(r) + dz * Math.cos(r)) / p.hgt + 0.5;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return [u, v];
}
