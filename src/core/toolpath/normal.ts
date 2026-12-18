import { zigzagBand } from './zigzag';
import {
  centroid,
  curvatureAt,
  findSeam,
  normals,
  resample,
  signedArea,
} from '../geometry/contour';
import { angleU } from '../textures/mask';
import { programFor } from '../textures/program';
import type { TexCtx } from '../textures/textures';
import {
  FEATURE_FLOOR,
  FEATURE_GAP,
  FEATURE_INFILL,
  FEATURE_TOP,
  FEATURE_WALL,
  type SliceSettings,
} from '../types';
import { solidFillRuns } from './floor';
import {
  intersect,
  offsetRegion,
  regionArea,
  regionFrom,
  regionFromPts,
  regionPts,
  subtract,
  withoutSlivers,
  type Region,
} from './regions';
import { infillSegments, linkInside, type Pt } from './infill';
import { nominalWidth } from './bead';
import { overhangAngle, SegmentGrid, type Poly } from './overhang';
import type { PathBuilder } from './PathBuilder';
import { pointsFor, sampleStep } from './sampling';
import { floorBelowLayers, floorInsideLayers, type RingSet } from './rings';
import { arcRuns, blendSeam, outsideRoute, pushTravel, TRAVEL_CLEAR } from './travel';

const MIN_SPEED = 5;

interface Curve {
  xy: Float64Array;
  nxy: Float64Array;
  cap: Uint8Array;
  perimeter: number;
  cx: number;
  cy: number;
  n: number;
  /** signed area of the original loop: > 0 outer wall, < 0 hole */
  area: number;
  /** an extra wall loop inside the first one: no textures, no top handling */
  inner?: boolean;
}

/**
 * "Standard layers": every closed curve of every layer (outer walls, inner walls of holes and
 * separate parts), printed one after the other. Between curves the nozzle travels (rising by the
 * Z hop, with retraction written to the G-code). With open top curves the stretches on a top
 * surface are left out and each remaining line is its own extrusion.
 */
export function addNormalWall(path: PathBuilder, set: RingSet, s: SliceSettings): void {
  const tex = programFor(s);
  tex.reset();
  const { loops, layers: L, zmax } = set;
  const h = s.layerHeight;
  const F = floorInsideLayers(s);
  const zOff = floorBelowLayers(s) * h;
  const H = L * h;
  const zStart = F * h;
  const liftMm = tex.lift;
  const curved = tex.curved;
  const joinDist = 2.5 * nominalWidth(s);
  const seamRad = (s.seamAngle * Math.PI) / 180;
  // open top curves only matter where the model has an open (not flat) top edge: loops with
  // stretches on the top surface. A model closed all round (a sphere, a dome) has none.
  const open =
    s.topCurves === 'open' && set.loops.some((ls) => ls.some((l) => l.cap.some((f) => f)));
  let arc = 0;
  // printed wall lines of the layer below (outer and inner walls apart) and of this layer
  // (cut: the stretches of the outer walls that were cut out, so the beads above them hang free)
  let below: { outer: SegmentGrid; inner: SegmentGrid; cut: SegmentGrid } | null = null;
  let rec: { outer: Poly[]; inner: Poly[]; cut: Poly[] } = { outer: [], inner: [], cut: [] };
  let recC: Curve | null = null;
  let recK = -1;
  let cutC: Curve | null = null;
  let cutK = -1;
  /** the texture offsets the outer walls of this layer were printed with, per curve and point */
  let usedOff = new Map<Curve, Float64Array>();
  /** floor layers: plain walls (the textures start above the floor, as in the other modes) */
  let plain = false;

  /** remember the printed wall line for the next layer (a new line after a jump or a different curve) */
  const record = (c: Curve, kk: number, x: number, y: number, jump: boolean) => {
    const lines = c.inner ? rec.inner : rec.outer;
    if (jump || recC !== c || kk !== (recK + 1) % c.n || lines.length === 0) lines.push([]);
    lines[lines.length - 1].push([x, y]);
    recC = c;
    recK = kk;
  };
  /** remember a cut-out point of the wall the same way, in its own lines */
  const recordCut = (c: Curve, kk: number, x: number, y: number) => {
    if (cutC !== c || kk !== (cutK + 1) % c.n || rec.cut.length === 0) rec.cut.push([]);
    rec.cut[rec.cut.length - 1].push([x, y]);
    cutC = c;
    cutK = kk;
  };

  const curvesOf = (j: number): Curve[] => {
    const out: Curve[] = [];
    for (const loop of loops[j]) {
      if (Math.abs(signedArea(loop.xy)) <= 1) continue;
      const [cx, cy] = centroid(loop.xy);
      let per = 0;
      const m = loop.xy.length / 2;
      for (let i = 0; i < m; i++) {
        const q = (i + 1) % m;
        per += Math.hypot(loop.xy[2 * q] - loop.xy[2 * i], loop.xy[2 * q + 1] - loop.xy[2 * i + 1]);
      }
      const n = pointsFor(per, sampleStep(s, per));
      const r = resample(loop.xy, findSeam(loop.xy, cx, cy, seamRad), n, loop.cap);
      out.push({
        xy: r.xy,
        nxy: normals(r.xy),
        cap: r.flag,
        perimeter: r.perimeter,
        cx,
        cy,
        n,
        area: signedArea(loop.xy),
      });
    }
    return out;
  };

  const speedOf = (len: number) =>
    s.minLayerTime > 0
      ? Math.min(s.printSpeed, Math.max(MIN_SPEED, len / s.minLayerTime))
      : s.printSpeed;

  /** the texture context of point k of a curve at printed height z */
  const ctxAt = (c: Curve, k: number, z: number): TexCtx => {
    const kk = k % c.n;
    const bx = c.xy[2 * kk];
    const by = c.xy[2 * kk + 1];
    const zr = z - zOff;
    return {
      z: zr,
      H,
      t: k / c.n,
      arc,
      zStart,
      fadeIn: s.textureFadeIn,
      lh: h,
      u: angleU(bx, by),
      v: zr / zmax,
      // the curve was cut half a layer below the printed height
      px: bx,
      py: by,
      pz: Math.max(0, zr - h / 2),
      frame: set.frame,
      ang: Math.atan2(by - c.cy, bx - c.cx),
      rad: Math.hypot(bx - c.cx, by - c.cy),
      curv: curved ? curvatureAt(c.nxy, kk, c.n, c.perimeter) : 0,
      step: c.perimeter / c.n,
    };
  };

  const emit = (
    c: Curve,
    k: number,
    z: number,
    speed: number,
    travel: boolean,
    route?: [number, number][],
  ) => {
    const kk = k % c.n;
    const bx = c.xy[2 * kk];
    const by = c.xy[2 * kk + 1];
    const nx = c.nxy[2 * kk];
    const ny = c.nxy[2 * kk + 1];
    const zr = z - zOff;
    const ctx = ctxAt(c, k, z);
    const off = !c.inner && !plain ? tex.offset(ctx) : 0;
    if (off !== 0) {
      let a = usedOff.get(c);
      if (!a) usedOff.set(c, (a = new Float64Array(c.n)));
      a[kk] = off;
    }
    let x = bx + nx * off;
    let y = by + ny * off;
    const tw = plain ? 0 : tex.twist(zr, H);
    if (tw !== 0) {
      const dx = x - c.cx;
      const dy = y - c.cy;
      x = c.cx + dx * Math.cos(tw) - dy * Math.sin(tw);
      y = c.cy + dx * Math.sin(tw) + dy * Math.cos(tw);
    }
    arc += c.perimeter / c.n;
    if (travel) {
      blendSeam(path, s);
      pushTravel(path, s, x, y, z, route);
      record(c, kk, x, y, true);
      return;
    }
    // a cutout: on along the wall without clay (raised by the Z hop if wanted)
    if (cutFlags(c)?.[kk]) {
      path.push(x, y, z + (s.gapHop ? s.zHop : 0), FEATURE_GAP, speed);
      recordCut(c, kk, x, y);
      return;
    }
    const dwell = !c.inner && !plain ? tex.dwell(ctx, h, 1 / c.n) : 0;
    const overhang = overhangAngle(
      below && (c.inner ? below.inner : below.outer),
      x,
      y,
      nx,
      ny,
      h,
      below?.cut,
    );
    path.push(
      x,
      y,
      z,
      FEATURE_WALL,
      speed,
      overhang,
      dwell,
      dwell > 0 ? liftMm : 0,
      undefined,
      !c.inner && !plain ? tex.flow(ctx) : 1,
    );
    record(c, kk, x, y, false);
  };

  const w = nominalWidth(s);
  // without walls the infill is all there is, so it needs to be switched on
  const walls = Math.max(s.infillDensity > 0 && !open ? 0 : 1, Math.round(s.wallCount));
  // solid top layers (closed curves only): the model's last layers, or extra layers above it
  const T = open ? 0 : Math.max(0, Math.round(s.topLayers));
  // infill needs closed regions: not on layers where the wall is open (see printLayer)
  const infillOn = s.infillDensity > 0;

  /**
   * The layer's area shrunk by `d` (all of its curves together, holes included), as loops. Done
   * on the whole area rather than curve by curve: where a part is thinner than two insets, the
   * insets of its outside and of its hole would cross each other and enclose the wrong band.
   */
  const insetLoops = (cs: Curve[], d: number): Pt[][] =>
    regionPts(
      offsetRegion(
        regionFrom(
          cs.map((c) => c.xy),
          0,
        ),
        -d,
      ),
    ).filter((l) => Math.abs(signedArea(Float64Array.from(l.flat()))) > 2 * w * w);

  /** the extra wall loops `d` inside the printed curves (no textures, no top handling) */
  const insetCurves = (cs: Curve[], d: number): Curve[] =>
    insetLoops(cs, d).map((l): Curve => {
      const raw = Float64Array.from(l.flat());
      const [cx, cy] = centroid(raw);
      let per = 0;
      for (let i = 0; i < l.length; i++) {
        const q = l[(i + 1) % l.length];
        per += Math.hypot(q[0] - l[i][0], q[1] - l[i][1]);
      }
      const n = pointsFor(per, sampleStep(s, per));
      const r = resample(raw, findSeam(raw, cx, cy, seamRad), n);
      return {
        xy: r.xy,
        nxy: normals(r.xy),
        cap: new Uint8Array(n),
        perimeter: r.perimeter,
        cx,
        cy,
        n,
        area: signedArea(raw),
        inner: true,
      };
    });

  /**
   * Cutouts of the layer being printed: which points of each outline are cut out, and the area
   * of the holes through the walls (the cut stretches of the outlines, as deep as the walls and a
   * bead more), which cuts the inner walls and the infill too.
   */
  let cutOf = new Map<Curve, Uint8Array>();
  let cutRegion: Region | null = null;
  let cutLoops: Pt[][] = [];

  const findCuts = (base: Curve[], z: number) => {
    cutOf = new Map();
    cutRegion = null;
    cutLoops = [];
    if (!tex.cuts) return;
    const depth = (Math.max(1, walls) + 1) * w;
    const holes: Pt[][] = [];
    for (const c of base) {
      if (c.inner) continue;
      const f = new Uint8Array(c.n);
      let any = false;
      for (let k = 0; k < c.n; k++)
        if (tex.cut(ctxAt(c, k, z))) {
          f[k] = 1;
          any = true;
        }
      if (!any) continue;
      cutOf.set(c, f);
      // each cut stretch (one point more on both ends) and the same moved inward
      for (const run of arcRuns(
        Uint8Array.from(f, (v) => 1 - v),
        c.n,
      )) {
        const ks = [(run[0] - 1 + c.n) % c.n, ...run, (run[run.length - 1] + 1) % c.n];
        const out: Pt[] = ks.map((k) => [c.xy[2 * k], c.xy[2 * k + 1]]);
        const inn: Pt[] = ks.map((k) => [
          c.xy[2 * k] - c.nxy[2 * k] * depth,
          c.xy[2 * k + 1] - c.nxy[2 * k + 1] * depth,
        ]);
        holes.push([...out, ...inn.reverse()]);
      }
    }
    if (!holes.length) return;
    cutRegion = regionFromPts(holes);
    cutLoops = regionPts(cutRegion);
  };

  /** cut points of a curve: from the outline's own cutouts, or (inner walls) inside the holes */
  const noCut = new Uint8Array(0);
  const cutFlags = (c: Curve): Uint8Array | null => {
    const known = cutOf.get(c);
    if (known) return known === noCut ? null : known;
    if (!cutLoops.length || !c.inner) return null;
    const f = new Uint8Array(c.n);
    let any = false;
    for (let k = 0; k < c.n; k++)
      if (insideLoops(cutLoops, c.xy[2 * k], c.xy[2 * k + 1])) {
        f[k] = 1;
        any = true;
      }
    cutOf.set(c, any ? f : noCut);
    return any ? f : null;
  };

  /**
   * the lines of a curve: its whole closed loop, or (open top) the stretches that are not top
   * surface. Cutouts do not split it: the nozzle follows the wall across them without clay.
   */
  const linesOf = (c: Curve): number[][] =>
    open && !c.inner ? arcRuns(c.cap, c.n) : [Array.from({ length: c.n + 1 }, (_, k) => k)];

  /** print a set of curves of one layer, always going to the nearest start next */
  const printCurves = (curves: Curve[], z: number) => {
    const todo: { c: Curve; runs: number[][] }[] = curves.map((c) => ({ c, runs: linesOf(c) }));
    let lastC: Curve | null = null;
    let lastK = 0;
    for (;;) {
      // nearest start of any remaining line (either end for open lines)
      const n = path.count - 1;
      const lx = n >= 0 ? path.xyz[3 * n] : 0;
      const ly = n >= 0 ? path.xyz[3 * n + 1] : 0;
      let best: { t: number; r: number; rev: boolean } | null = null;
      let bd = Infinity;
      todo.forEach((item, t) =>
        item.runs.forEach((run, r) => {
          const ends: [boolean, number][] = [[false, run[0]]];
          if (open) ends.push([true, run[run.length - 1]]);
          for (const [rev, k] of ends) {
            const d = Math.hypot(
              item.c.xy[2 * (k % item.c.n)] - lx,
              item.c.xy[2 * (k % item.c.n) + 1] - ly,
            );
            if (d < bd) {
              bd = d;
              best = { t, r, rev };
            }
          }
        }),
      );
      if (!best) break;
      const { t, r, rev } = best as { t: number; r: number; rev: boolean };
      const { c } = todo[t];
      const run = todo[t].runs.splice(r, 1)[0];
      if (rev) run.reverse();
      if (todo[t].runs.length === 0) todo.splice(t, 1);
      const speed = speedOf(c.perimeter);
      const k0 = run[0] % c.n;
      // a short link is extruded, but never across a cutout
      const needTravel =
        n < 0 ||
        bd > joinDist ||
        (cutLoops.length > 0 &&
          insideLoops(cutLoops, (lx + c.xy[2 * k0]) / 2, (ly + c.xy[2 * k0 + 1]) / 2));
      const route =
        needTravel && n >= 0 && lastC === c
          ? outsideRoute(c, c.n, lastK, run[0], TRAVEL_CLEAR)
          : undefined;
      run.forEach((k, m) => emit(c, k, z, speed, m === 0 && needTravel, route));
      lastC = c;
      lastK = run[run.length - 1] % c.n;
    }
  };

  /**
   * A curve as its outer wall was printed (moved by the textures, before the twist): the extra
   * wall loops, the infill and the solid top areas are made from it, so they follow a textured
   * wall instead of the plain outline.
   */
  const texturedOf = (c: Curve): Curve => {
    const off = usedOff.get(c);
    if (!off) return c;
    const xy = new Float64Array(c.xy.length);
    for (let k = 0; k < c.n; k++) {
      xy[2 * k] = c.xy[2 * k] + c.nxy[2 * k] * off[k];
      xy[2 * k + 1] = c.xy[2 * k + 1] + c.nxy[2 * k + 1] * off[k];
    }
    let per = 0;
    for (let k = 0; k < c.n; k++) {
      const q = (k + 1) % c.n;
      per += Math.hypot(xy[2 * q] - xy[2 * k], xy[2 * q + 1] - xy[2 * k + 1]);
    }
    return { ...c, xy, nxy: normals(xy), perimeter: per, area: signedArea(xy) };
  };

  /** the twist of this height applied to a fill point (the walls turn about their curve's centre) */
  let twistNow = { a: 0, cx: 0, cy: 0 };
  const twisted = (x: number, y: number): [number, number] => {
    const { a, cx, cy } = twistNow;
    if (a === 0) return [x, y];
    const dx = x - cx;
    const dy = y - cy;
    return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
  };
  /** the push of a fill point: twisted like the walls */
  const pushFill = (x: number, y: number, z: number, feature: number, travel: boolean) => {
    const [tx, ty] = twisted(x, y);
    if (travel) {
      blendSeam(path, s);
      pushTravel(path, s, tx, ty, z);
    } else path.push(tx, ty, z, feature, s.printSpeed);
  };

  /** infill lines inside the innermost wall loops, except `skip` (solid top areas); gaps larger than one line spacing are travels */
  const printInfill = (base: Curve[], j: number, z: number, skip: Region | null) => {
    const d = walls === 0 ? 0.5 * w : (walls - 0.1) * w;
    let polys = insetLoops(base, d);
    if (skip?.length) polys = regionPts(subtract(regionFromPts(polys), skip));
    if (cutRegion) polys = regionPts(subtract(regionFromPts(polys), cutRegion));
    if (!polys.length) return;
    const density = s.infillDensity;
    // zigzag: a second wall and one continuous zigzag to it (layers with a solid top area, or
    // too thin for the second wall, get plain lines)
    if (s.infillPattern === 'zigzag' && !skip?.length && !cutRegion) {
      const band = zigzagBand(polys, s.infillZigzagWidth, (2 * w) / Math.max(0.01, density / 100));
      if (band) {
        for (const loop of band.inner) {
          loop.forEach(([x, y], k) => pushFill(x, y, z, FEATURE_WALL, k === 0));
          pushFill(loop[0][0], loop[0][1], z, FEATURE_WALL, false);
        }
        for (const zz of band.zigzags)
          zz.forEach(([x, y], k) => pushFill(x, y, z, FEATURE_INFILL, k === 0));
        return;
      }
    }
    const { segs, spacing } = infillSegments(
      polys,
      s.infillPattern === 'zigzag' ? 'lines' : s.infillPattern,
      density,
      w,
      s.infillAngle,
      j,
      z,
    );
    // gaps are judged before the twist (the fill is computed untwisted)
    let last: Pt | null = null;
    for (const [p, q] of segs) {
      const gap = last ? Math.hypot(p[0] - last[0], p[1] - last[1]) : Infinity;
      if (last && gap < 1e-6) {
        // continues the previous line
      } else if (!last || gap > 1.5 * spacing || !linkInside(last, p, polys))
        pushFill(p[0], p[1], z, FEATURE_INFILL, true);
      else pushFill(p[0], p[1], z, FEATURE_INFILL, false);
      pushFill(q[0], q[1], z, FEATURE_INFILL, false);
      last = q;
    }
  };

  /**
   * Solid top layers wherever the model has a top, at any height (as in a regular slicer): the
   * part of a layer that is not covered by all of the `T` layers above it is a top area. It is
   * filled with the floor patterns (lines, grid, insets, spiral) inside the innermost wall loop,
   * holes kept open; the rest of the layer gets the normal infill. Above the last layer the
   * model counts as open, or (top layers added above the model) as continuing.
   */
  const topSpacing = (w * s.topSpacingPct) / 100;
  const regions: Region[] = [];
  const regionAt = (j: number): Region =>
    (regions[j] ??= regionFrom(
      loops[j].filter((l) => Math.abs(signedArea(l.xy)) > 1).map((l) => l.xy),
    ));
  /** the top areas of layer j (null: none) */
  const topZone = (j: number): Region | null => {
    if (T === 0) return null;
    let covered: Region | null = null;
    for (let k = 1; k <= T; k++) {
      const jj = j + k;
      const r = jj < L ? regionAt(jj) : s.topAbove ? regionAt(L - 1) : [];
      covered = covered === null ? r : intersect(covered, r);
      if (!covered.length) break;
    }
    const diff = subtract(regionAt(j), covered ?? []);
    // most layers: only thin slivers along a sloped wall, less than one bead square in all
    if (regionArea(diff) < w * w) return null;
    const zone = withoutSlivers(diff, w);
    return regionArea(zone) > w * w ? zone : null;
  };
  /** how a solid layer is filled: the top settings, or the floor settings on floor layers */
  interface SolidFill {
    pattern: SliceSettings['floorPattern'];
    spacing: number;
    angle: number;
    feature: number;
  }
  const TOP_FILL: SolidFill = {
    pattern: s.topPattern,
    spacing: topSpacing,
    angle: s.topLineAngle,
    feature: FEATURE_TOP,
  };
  const FLOOR_FILL: SolidFill = {
    pattern: s.floorPattern,
    spacing: (w * s.floorSpacingPct) / 100,
    angle: s.floorAngle,
    feature: FEATURE_FLOOR,
  };
  const printTop = (
    tb: Curve[],
    j: number,
    z: number,
    zone: Region | 'all',
    fill: SolidFill = TOP_FILL,
  ) => {
    // the layer as its walls were printed (textured outlines)
    const own = regionFrom(
      tb.map((c) => c.xy),
      0,
    );
    // fill up to the innermost wall loop (its centre line), within the top areas
    const inner = walls > 1 ? offsetRegion(own, -(walls - 1) * w) : own;
    const outline = zone === 'all' ? inner : intersect(inner, offsetRegion(zone, fill.spacing));
    const pts = regionPts(outline);
    let last: Pt | null = null;
    for (const run of solidFillRuns(pts, fill.pattern, fill.spacing, fill.angle, j, path)) {
      run.forEach(([x, y], i) => {
        const gap = last ? Math.hypot(x - last[0], y - last[1]) : Infinity;
        pushFill(x, y, z, fill.feature, i === 0 && gap > 2.5 * fill.spacing);
        last = [x, y];
      });
    }
  };

  /**
   * Walls (and infill / solid top areas) of one layer of curves. `solid`: the whole layer is
   * filled, as a top layer above the model or as a floor layer (every curve of the layer gets its
   * walls and the fill stays inside them, so holes and separate parts stay as they are).
   */
  const printLayer = (base: Curve[], j: number, z: number, solid?: 'top' | 'floor') => {
    plain = solid === 'floor';
    if (solid) findCuts([], z);
    else findCuts(base, z);
    rec = { outer: [], inner: [], cut: [] };
    recC = null;
    cutC = null;
    usedOff = new Map();
    if (walls > 0) printCurves(base, z);
    // the extra walls, infill and top follow the outer wall as printed (textures moved it)
    const tb = base.map(texturedOf);
    const zr = z - zOff;
    const tw = tex.twist(zr, H);
    const main = base.reduce((a, c) => (Math.abs(c.area) > Math.abs(a.area) ? c : a), base[0]);
    twistNow = { a: tw, cx: main?.cx ?? 0, cy: main?.cy ?? 0 };
    // this layer's wall has open stretches (on the top surface): no insets or infill inside it
    const layerOpen = open && base.some((c) => !c.inner && c.cap.some((f) => f));
    if (!layerOpen)
      for (let i = 1; i < walls; i++) {
        const wave = insetCurves(tb, i * w);
        if (!wave.length) break;
        printCurves(wave, z);
      }
    const zone = solid ? null : topZone(j);
    if (solid) printTop(tb, j, z, 'all', solid === 'floor' ? FLOOR_FILL : TOP_FILL);
    else {
      if (infillOn && !layerOpen) printInfill(tb, j, z, zone);
      if (zone) printTop(tb, j, z, zone);
    }
    below = {
      outer: new SegmentGrid(rec.outer),
      inner: new SegmentGrid(rec.inner),
      cut: new SegmentGrid(rec.cut),
    };
  };

  // floor: below the model (the outline of its first layer), or its first layers
  const below0 = floorBelowLayers(s);
  for (let t = 0; t < below0; t++) printLayer(curvesOf(0), t, (t + 1) * h, 'floor');
  for (let j = 0; j < F; j++) printLayer(curvesOf(j), j, (j + 1) * h + zOff, 'floor');
  plain = false;
  if (s.pauseAfterFloor && below0 + F > 0) {
    blendSeam(path, s); // before the pause, while the nozzle is still at the loop
    path.pauseAt = path.count;
  }
  for (let j = F; j < L; j++) printLayer(curvesOf(j), j, (j + 1) * h + zOff);
  // top layers above the model: the outline of its last layer, raised
  if (s.topAbove)
    for (let t = 0; t < T; t++) printLayer(curvesOf(L - 1), L + t, (L + t + 1) * h + zOff, 'top');
  blendSeam(path, s); // the last loop too
}

/** even-odd: is (x, y) inside these loops */
function insideLoops(loops: Pt[][], x: number, y: number): boolean {
  let inside = false;
  for (const l of loops)
    for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
      const [xi, yi] = l[i];
      const [xj, yj] = l[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}
