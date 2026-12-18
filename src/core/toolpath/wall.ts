import { curvatureAt } from '../geometry/contour';
import { angleU } from '../textures/mask';
import { programFor } from '../textures/program';
import { newReduceState, type ReduceState, type TexCtx } from '../textures/textures';
import {
  FEATURE_GAP,
  FEATURE_TOP,
  FEATURE_TRAVEL,
  FEATURE_WALL,
  type SliceSettings,
} from '../types';
import { nominalWidth } from './bead';
import type { PathBuilder } from './PathBuilder';
import { arcRuns, hasTop, outsideRoute, pushTravel, TRAVEL_CLEAR, type Pt2 } from './travel';
import { floorBelowLayers, floorInsideLayers, type Ring, type RingSet } from './rings';

/** marks a ring point that was cut out, so the bead above it is known to hang over nothing */
const CUT = Infinity;

const MIN_SPEED = 5;

/** Wall: a continuous spiral (or stacked rings) with textures applied along the normals. */
export function addWall(path: PathBuilder, set: RingSet, s: SliceSettings): void {
  const tex = programFor(s);
  tex.reset();
  const { rings, N, layers: L, zmax } = set;
  const h = s.layerHeight;
  const F = floorInsideLayers(s);
  /** a floor printed below the model lifts the whole wall */
  const zOff = floorBelowLayers(s) * h;
  const H = L * h;
  const zStart = F * h;
  let arc = 0;
  const liftMm = tex.lift;
  const curved = tex.curved;

  const ringSpeed = (len: number) =>
    s.minLayerTime > 0
      ? Math.min(s.printSpeed, Math.max(MIN_SPEED, len / s.minLayerTime))
      : s.printSpeed;

  /** Base point, outward normal and texture context of one wall point (before any texture). */
  const where = (
    A: Ring,
    B: Ring | null,
    f: number,
    k: number,
    z: number,
    t: number,
    arcAt: number,
  ) => {
    const kk = k % N;
    let bx = A.xy[2 * kk];
    let by = A.xy[2 * kk + 1];
    let nx = A.nxy[2 * kk];
    let ny = A.nxy[2 * kk + 1];
    let cx = A.cx;
    let cy = A.cy;
    if (B && f > 0) {
      bx += (B.xy[2 * kk] - bx) * f;
      by += (B.xy[2 * kk + 1] - by) * f;
      nx += (B.nxy[2 * kk] - nx) * f;
      ny += (B.nxy[2 * kk + 1] - ny) * f;
      cx += (B.cx - cx) * f;
      cy += (B.cy - cy) * f;
    }
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;

    const zr = z - zOff; // height within the model
    const ctx: TexCtx = {
      z: zr,
      H,
      t,
      arc: arcAt,
      zStart,
      fadeIn: s.textureFadeIn,
      lh: h,
      u: angleU(bx, by),
      v: zr / zmax,
      // the contour was cut half a layer below the printed height
      px: bx,
      py: by,
      pz: Math.max(0, zr - h / 2),
      frame: set.frame,
      ang: Math.atan2(by - cy, bx - cx),
      rad: Math.hypot(bx - cx, by - cy),
      curv: curved ? curvatureAt(A.nxy, kk, N, A.perimeter) : 0,
      step: A.perimeter / N,
    };
    return { bx, by, nx, ny, cx, cy, ctx };
  };

  // "Reduce overhangs" textures need the whole ring: their offsets are worked out ring by ring
  // (ringOffsets) and handed to point(); without them every point is worked out on its own
  const staged = tex.staged;
  const reduceState: ReduceState = newReduceState();
  /** offsets of every point (index k) of the ring between A and B (spiral: f = k / N), or of A */
  const ringOff = (A: Ring, B: Ring | null, z0: number) => {
    const ctxs: TexCtx[] = [];
    const bx = new Float64Array(N);
    const by = new Float64Array(N);
    const nx = new Float64Array(N);
    const ny = new Float64Array(N);
    const step = A.perimeter / N;
    for (let k = 0; k < N; k++) {
      const f = B ? k / N : 0;
      const w = where(A, B, f, k, z0 + f * h, k / N, arc + k * step);
      bx[k] = w.bx;
      by[k] = w.by;
      nx[k] = w.nx;
      ny[k] = w.ny;
      ctxs.push(w.ctx);
    }
    return tex.ring(ctxs, bx, by, nx, ny, reduceState, step, h);
  };

  /** Add one wall point; writes its final xy into `cur` so the next ring can measure overhang. */
  const point = (
    A: Ring,
    B: Ring | null,
    f: number,
    k: number,
    z: number,
    t: number,
    speed: number,
    prev: Float64Array | null,
    cur: Float64Array,
    feature: number,
    /** arrive here with a travel move (hop, optional outside route) instead of extruding */
    travel = false,
    route?: Pt2[],
    /** this ring's offsets from ringOff (with "Reduce overhangs" layers) */
    offs?: Float64Array,
  ) => {
    const kk = k % N;
    const { bx, by, nx, ny, cx, cy, ctx } = where(A, B, f, k, z, t, arc);
    const zr = ctx.z;
    const off = offs ? offs[kk] : tex.offset(ctx);
    let x = bx + nx * off;
    let y = by + ny * off;
    const tw = tex.twist(zr, H);
    if (tw !== 0) {
      const dx = x - cx;
      const dy = y - cy;
      const c = Math.cos(tw);
      const sn = Math.sin(tw);
      x = cx + dx * c - dy * sn;
      y = cy + dx * sn + dy * c;
    }
    let overhang = 0;
    if (prev && feature === FEATURE_WALL && prev[2 * kk] === CUT) {
      // a cutout below: nothing carries this bead
      overhang = 90;
    } else if (prev && feature === FEATURE_WALL && !Number.isNaN(prev[2 * kk])) {
      const out = (x - prev[2 * kk]) * nx + (y - prev[2 * kk + 1]) * ny;
      // a single bead has open space on both sides: leaning in hangs over the inside
      overhang = (Math.atan2(Math.abs(out), h) * 180) / Math.PI;
    }
    // cutouts: the nozzle keeps following the wall without clay (raised by the Z hop if wanted)
    if (tex.cuts && feature === FEATURE_WALL && path.count > 0 && tex.cut(ctx)) {
      path.push(x, y, z + (s.gapHop ? s.zHop : 0), FEATURE_GAP, speed);
      cur[2 * kk] = CUT;
      arc += A.perimeter / N;
      return;
    }
    cur[2 * kk] = x;
    cur[2 * kk + 1] = y;
    const dwell = tex.dwell(ctx, h, 1 / N);
    // without a floor the path starts here, with a travel to the first point
    const lift = dwell > 0 ? liftMm : 0;
    const flow = tex.flow(ctx);
    if (travel) {
      pushTravel(path, s, x, y, z, route);
      arc += A.perimeter / N;
      return;
    }
    path.push(
      x,
      y,
      z,
      path.count === 0 ? FEATURE_TRAVEL : feature,
      speed,
      overhang,
      dwell,
      lift,
      undefined,
      flow,
    );
    arc += A.perimeter / N;
  };

  let prev: Float64Array | null = null;
  const scratch = () => new Float64Array(2 * N).fill(NaN);

  const open = s.topCurves === 'open';
  const joinDist = 2.5 * nominalWidth(s);
  let lastK = 0;

  /**
   * One layer as open lines: the stretches of the contour that are not top surface. Every line is
   * a separate extrusion; the moves between them rise by the Z hop and run outside the wall.
   */
  const emitArcs = (j: number) => {
    const A = rings[j];
    const z = (j + 1) * h + zOff;
    const speed = ringSpeed(A.perimeter);
    const cur = scratch();
    const offs = staged ? ringOff(A, null, z) : undefined;
    const left = arcRuns(A.cap, N);
    while (left.length) {
      const n = path.count - 1;
      const lx = n >= 0 ? path.xyz[3 * n] : A.xy[0];
      const ly = n >= 0 ? path.xyz[3 * n + 1] : A.xy[1];
      let bi = 0;
      let rev = false;
      let bd = Infinity;
      left.forEach((run, i) => {
        for (const [r, k] of [
          [false, run[0]],
          [true, run[run.length - 1]],
        ] as const) {
          const d = Math.hypot(A.xy[2 * k] - lx, A.xy[2 * k + 1] - ly);
          if (d < bd) {
            bd = d;
            bi = i;
            rev = r;
          }
        }
      });
      const run = left.splice(bi, 1)[0];
      if (rev) run.reverse();
      const needTravel = n < 0 || bd > joinDist;
      const route =
        needTravel && n >= 0 ? outsideRoute(A, N, lastK, run[0], TRAVEL_CLEAR) : undefined;
      run.forEach((k, m) => {
        point(
          A,
          null,
          0,
          k,
          z,
          k / N,
          speed,
          prev,
          cur,
          FEATURE_WALL,
          m === 0 && needTravel,
          route,
          offs,
        );
      });
      lastK = run[run.length - 1] % N;
    }
    prev = cur;
  };

  if (s.mode === 'spiral') {
    const j0 = Math.max(F - 1, 0); // with no floor the spiral starts at the bed
    // with open top curves the spiral runs up to the first layer that has a top surface; from
    // there on each layer is printed as open lines
    let capFrom = -1;
    if (open)
      for (let j = j0; j < L; j++)
        if (hasTop(rings[j])) {
          capFrom = j;
          break;
        }
    const jEnd = capFrom >= 0 ? Math.max(capFrom, j0) : L - 1;
    for (let j = j0; j < jEnd; j++) {
      const A = rings[j];
      const B = rings[j + 1];
      const speed = ringSpeed((A.perimeter + B.perimeter) / 2);
      const cur = scratch();
      const offs = staged ? ringOff(A, B, (j + 1) * h + zOff) : undefined;
      for (let k = 0; k < N; k++) {
        const f = k / N;
        const z = (j + 1 + f) * h + zOff;
        point(A, B, f, k, z, f, speed, prev, cur, FEATURE_WALL, false, undefined, offs);
      }
      prev = cur;
    }
    if (capFrom >= 0) {
      for (let j = jEnd; j < L; j++) emitArcs(j);
      return;
    }
    // closing point on the top contour, then an optional flat finishing ring
    const top = rings[L - 1];
    const speed = ringSpeed(top.perimeter);
    const zTop = L * h + zOff;
    const offs = staged ? ringOff(top, null, zTop) : undefined;
    point(top, null, 0, 0, zTop, 0, speed, prev, scratch(), FEATURE_WALL, false, undefined, offs);
    if (s.topFinish) {
      for (let k = 1; k <= N; k++)
        point(
          top,
          null,
          0,
          k,
          zTop,
          k / N,
          speed,
          null,
          scratch(),
          FEATURE_TOP,
          false,
          undefined,
          offs,
        );
    }
  } else {
    for (let r = 0; r < L - F; r++) {
      const j = F + r;
      if (open) {
        emitArcs(j);
        continue;
      }
      const A = rings[j];
      const speed = ringSpeed(A.perimeter);
      const cur = scratch();
      const z = (j + 1) * h + zOff;
      const offs = staged ? ringOff(A, null, z) : undefined;
      for (let k = 0; k <= N; k++)
        point(A, null, 0, k, z, k / N, speed, prev, cur, FEATURE_WALL, false, undefined, offs);
      prev = cur;
    }
  }
}
