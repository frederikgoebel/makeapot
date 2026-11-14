import { actualArea, estimateWidth, widthFromArea } from './bead';
import type { SliceSettings } from '../types';

/**
 * Collects toolpath points in growable typed arrays (no per-point allocations).
 * Read the arrays only up to `count`; they are replaced when they grow.
 */
export class PathBuilder {
  xyz: Float64Array;
  feature: Uint8Array;
  speed: Float64Array;
  width: Float64Array;
  overhang: Float64Array;
  dwell: Float64Array;
  lift: Float64Array;
  thick: Float64Array;
  flow: Float64Array;

  /** index of the first point after the floor, where an optional pause goes; -1 = none */
  pauseAt = -1;

  private n = 0;
  private cap: number;
  private lastSpeed = NaN;
  private lastWidth = 0;

  constructor(
    private readonly s: SliceSettings,
    capacity = 4096,
  ) {
    this.cap = Math.max(16, capacity);
    this.xyz = new Float64Array(3 * this.cap);
    this.feature = new Uint8Array(this.cap);
    this.speed = new Float64Array(this.cap);
    this.width = new Float64Array(this.cap);
    this.overhang = new Float64Array(this.cap);
    this.dwell = new Float64Array(this.cap);
    this.lift = new Float64Array(this.cap);
    this.thick = new Float64Array(this.cap);
    this.flow = new Float64Array(this.cap);
  }

  get count(): number {
    return this.n;
  }

  /** A copy that can be extended without touching this one (used to reuse a cached floor). */
  clone(s: SliceSettings = this.s): PathBuilder {
    const c = new PathBuilder(s, Math.max(this.cap, this.n * 4));
    c.xyz.set(this.xyz.subarray(0, 3 * this.n));
    c.feature.set(this.feature.subarray(0, this.n));
    c.speed.set(this.speed.subarray(0, this.n));
    c.width.set(this.width.subarray(0, this.n));
    c.overhang.set(this.overhang.subarray(0, this.n));
    c.dwell.set(this.dwell.subarray(0, this.n));
    c.lift.set(this.lift.subarray(0, this.n));
    c.thick.set(this.thick.subarray(0, this.n));
    c.flow.set(this.flow.subarray(0, this.n));
    c.n = this.n;
    c.pauseAt = this.pauseAt;
    return c;
  }

  /**
   * Append another builder's points (a wall built on its own). Its first point was made a travel
   * because that builder started empty; after points of this one it is drawn as `firstFeature`.
   */
  append(o: PathBuilder, firstFeature: number): void {
    const had = this.n;
    while (this.cap < this.n + o.n) this.grow();
    const n = o.n;
    this.xyz.set(o.xyz.subarray(0, 3 * n), 3 * had);
    this.feature.set(o.feature.subarray(0, n), had);
    this.speed.set(o.speed.subarray(0, n), had);
    this.width.set(o.width.subarray(0, n), had);
    this.overhang.set(o.overhang.subarray(0, n), had);
    this.dwell.set(o.dwell.subarray(0, n), had);
    this.lift.set(o.lift.subarray(0, n), had);
    this.thick.set(o.thick.subarray(0, n), had);
    this.flow.set(o.flow.subarray(0, n), had);
    this.n += n;
    if (had > 0 && n > 0) this.feature[had] = firstFeature;
  }

  private grow(): void {
    const cap = this.cap * 2;
    const g64 = (a: Float64Array, k = 1) => {
      const b = new Float64Array(cap * k);
      b.set(a);
      return b;
    };
    this.xyz = g64(this.xyz, 3);
    const f = new Uint8Array(cap);
    f.set(this.feature);
    this.feature = f;
    this.speed = g64(this.speed);
    this.width = g64(this.width);
    this.overhang = g64(this.overhang);
    this.dwell = g64(this.dwell);
    this.lift = g64(this.lift);
    this.thick = g64(this.thick);
    this.flow = g64(this.flow);
    this.cap = cap;
  }

  /** Estimated bead width at a speed (cached: speed is constant over a whole ring). */
  widthAt(speed: number): number {
    if (speed !== this.lastSpeed) {
      this.lastSpeed = speed;
      this.lastWidth = estimateWidth(this.s, speed);
    }
    return this.lastWidth;
  }

  push(
    x: number,
    y: number,
    z: number,
    feature: number,
    speed: number,
    overhang = 0,
    dwell = 0,
    lift = 0,
    thick = this.s.layerHeight,
    flow = 1,
  ): void {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.xyz[3 * i] = x;
    this.xyz[3 * i + 1] = y;
    this.xyz[3 * i + 2] = z;
    this.feature[i] = feature;
    this.speed[i] = speed;
    this.width[i] =
      flow === 1
        ? this.widthAt(speed)
        : widthFromArea(actualArea(this.s, speed) * flow, this.s.layerHeight);
    this.overhang[i] = overhang;
    this.dwell[i] = dwell;
    this.lift[i] = lift;
    this.thick[i] = thick;
    this.flow[i] = flow;
  }
}
