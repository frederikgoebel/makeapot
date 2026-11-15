/**
 * "Reduce overhangs": pulls the points of a ring back towards the ring below where they lean
 * out (or in) further than a maximum angle. The correction is spread along the ring so the wall
 * leans in gently instead of getting a kink, and each ring is compared with the corrected ring
 * below it, so a steep bulge becomes a softer slope over several layers.
 */
export interface ReduceOptions {
  /** steepest allowed lean from the vertical, degrees */
  angle: number;
  /** share of the excess that is removed, 0..1 (1 = the angle is never exceeded) */
  strength: number;
  /** width along the wall over which a correction is spread, mm (0 = only the point itself) */
  smooth: number;
  /** also limit leaning inwards (a single bead hangs over the inside there) */
  inward: boolean;
}

/** Box average over a closed ring, radius r samples. */
function boxBlur(v: Float64Array, r: number): Float64Array {
  const n = v.length;
  const out = new Float64Array(n);
  const w = 2 * r + 1;
  let sum = 0;
  for (let d = -r; d <= r; d++) sum += v[(d + n * w) % n];
  for (let k = 0; k < n; k++) {
    out[k] = sum / w;
    sum += v[(k + r + 1) % n] - v[(k - r + n * w) % n];
  }
  return out;
}

/**
 * Spread a correction along the ring: a soft average around it (two box averages = a tent of
 * the full width), but every point keeps at least its own correction. The neighbours only lean
 * in a little, by the average of what is around them, so they do not start to overhang inwards.
 */
function spread(c: Float64Array, width: number): Float64Array {
  const r = Math.floor(width / 4);
  if (r < 1) return c;
  const b = boxBlur(boxBlur(c, r), r);
  for (let k = 0; k < c.length; k++) b[k] = Math.max(b[k], c[k]);
  return b;
}

/** How far (mm) a point may stand out past the one below at this angle and layer height. */
export const leanLimit = (angle: number, dz: number): number =>
  dz * Math.tan((Math.min(89, Math.max(0, angle)) * Math.PI) / 180);

/**
 * Correction for one ring along the outward normal, mm (negative = pulled in).
 *
 * @param out     how far each point stands out past the point below it, mm (negative = in;
 *                NaN = nothing below, leave it)
 * @param maxOut  how far it may stand out, mm (one value or one per point)
 * @param maxIn   how far it may stand in, mm (only used with `inward`)
 * @param weight  how much the reduction applies at each point 0..1 (height range, masks); null = 1
 * @param step    distance between neighbouring points, mm
 */
export function reduceRing(
  out: Float64Array,
  maxOut: Float64Array | number,
  maxIn: Float64Array | number,
  weight: Float64Array | null,
  step: number,
  o: ReduceOptions,
): Float64Array {
  const n = out.length;
  const corr = new Float64Array(n);
  if (o.strength <= 0) return corr;
  const pullIn = new Float64Array(n);
  const pushOut = new Float64Array(n);
  let any = false;
  for (let k = 0; k < n; k++) {
    const v = out[k];
    if (Number.isNaN(v)) continue;
    const mo = typeof maxOut === 'number' ? maxOut : maxOut[k];
    const mi = typeof maxIn === 'number' ? maxIn : maxIn[k];
    if (v > mo) {
      pullIn[k] = v - mo;
      any = true;
    } else if (o.inward && v < -mi) {
      pushOut[k] = -v - mi;
      any = true;
    }
  }
  if (!any) return corr;
  // spread first, then weight: the masks and the height range decide where it acts, with
  // their own soft edges, and the correction never leaks into where they are 0
  const width = Math.min(o.smooth / Math.max(step, 1e-6), n - 1); // in points
  const a = spread(pullIn, width);
  const b = o.inward ? spread(pushOut, width) : pushOut;
  const st = Math.min(1, o.strength);
  for (let k = 0; k < n; k++) {
    const w = (weight ? Math.min(1, weight[k]) : 1) * st;
    if (w > 0) corr[k] = (b[k] - a[k]) * w;
  }
  return corr;
}
