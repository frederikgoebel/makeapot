import ClipperLib from 'clipper-lib';

/** Areas of one layer as polygons with holes (clipper, micrometres; outer and hole loops). */
export type Region = { X: number; Y: number }[][];
type Pt = [number, number];

const SCALE = 1000;

/** Douglas-Peucker on an open run of points (keeps the ends). */
function simplifyRun(p: { X: number; Y: number }[], tol: number): { X: number; Y: number }[] {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a].X;
    const ay = p[a].Y;
    const dx = p[b].X - ax;
    const dy = p[b].Y - ay;
    const len2 = dx * dx + dy * dy || 1;
    let best = -1;
    let bd = t2;
    for (let i = a + 1; i < b; i++) {
      const cross = (p[i].X - ax) * dy - (p[i].Y - ay) * dx;
      const d2 = (cross * cross) / len2;
      if (d2 > bd) {
        bd = d2;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

/**
 * Layer loops (x0, y0, x1, y1 ... in mm) as a region, simplified to `tol` mm: finding where
 * a layer has a top needs no more detail than that, and clipper's time grows with the points.
 */
export const regionFrom = (loops: ArrayLike<number>[], tol = 0.2): Region =>
  loops.map((xy) => {
    const out: { X: number; Y: number }[] = [];
    for (let k = 0; k + 1 < xy.length; k += 2)
      out.push({ X: Math.round(xy[k] * SCALE), Y: Math.round(xy[k + 1] * SCALE) });
    if (tol <= 0 || out.length < 8) return out;
    // split the closed loop in two runs so both ends of each are kept
    const h = out.length >> 1;
    const a = simplifyRun(out.slice(0, h + 1), tol * SCALE);
    const b = simplifyRun(out.slice(h).concat([out[0]]), tol * SCALE);
    return a.slice(0, -1).concat(b.slice(0, -1));
  });

export const regionFromPts = (loops: Pt[][]): Region =>
  loops.map((l) => l.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })));

/** Loops in mm (outer and hole loops; orientation kept, so even-odd fills work). */
export const regionPts = (r: Region): Pt[][] =>
  r.filter((p) => p.length > 2).map((p) => p.map((q): Pt => [q.X / SCALE, q.Y / SCALE]));

function clip(a: Region, b: Region, type: number): Region {
  if (!a.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const out: Region = [];
  c.Execute(type, out, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
  return out;
}

export const intersect = (a: Region, b: Region): Region =>
  b.length ? clip(a, b, ClipperLib.ClipType.ctIntersection) : [];
export const subtract = (a: Region, b: Region): Region =>
  clip(a, b, ClipperLib.ClipType.ctDifference);

/** Grow (d > 0) or shrink (d < 0) a region by `d` mm, round corners. */
export function offsetRegion(r: Region, d: number): Region {
  if (!r.length || d === 0) return r;
  // clean union first so holes are oriented for the offset
  const u = clip(r, [], ClipperLib.ClipType.ctUnion);
  const co = new ClipperLib.ClipperOffset(2, 0.02 * SCALE);
  co.AddPaths(u, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: Region = [];
  co.Execute(out, d * SCALE);
  return out;
}

/** Area in mm² (holes count negative). */
export const regionArea = (r: Region): number =>
  r.reduce((a, p) => a + ClipperLib.Clipper.Area(p), 0) / (SCALE * SCALE);

/** Without the parts narrower than `w` mm (opened: shrunk and grown back). */
export const withoutSlivers = (r: Region, w: number): Region =>
  offsetRegion(offsetRegion(r, -w / 2), w / 2);
