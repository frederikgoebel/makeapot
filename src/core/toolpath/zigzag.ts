import type { Pt } from './infill';
import { offsetRegion, regionFromPts, regionPts } from './regions';

/**
 * Zigzag infill: a second wall `width` inside the area, and one continuous zigzag between the
 * area's edge (inside the walls) and that second wall, all the way round without stopping. The
 * zigzag touches each side every `pitch` mm (measured along the edge). Where the area is too
 * thin for a second wall but has a hole (a ring, a double wall), the zigzag runs between its
 * outside and the hole's wall instead. Null when there is neither.
 */
export function zigzagBand(
  polys: Pt[][],
  width: number,
  pitch: number,
): { inner: Pt[][]; zigzags: Pt[][] } | null {
  if (!(pitch > 0)) return null;
  const inner = regionPts(offsetRegion(regionFromPts(polys), -width)).filter((l) => l.length >= 3);
  // too thin for a second wall: from the outsides to the holes' walls, if there are holes
  const holes = polys.filter((l) => area(l) < 0);
  const ring = !inner.length;
  if (ring && !holes.length) return null;
  const to = ring ? holes : inner;
  const zigzags: Pt[][] = [];
  for (const edge of ring ? polys.filter((l) => area(l) > 0) : polys) {
    const per = perimeter(edge);
    // an even number of touches, so the zigzag closes on the side it started
    let n = Math.max(4, Math.round(per / (pitch / 2)));
    if (n % 2) n++;
    const at = resampleClosed(edge, n);
    const z: Pt[] = at.map((p, k) => (k % 2 === 0 ? p : nearestOn(to, p)));
    z.push(z[0]);
    zigzags.push(z);
  }
  return { inner: ring ? [] : inner, zigzags };
}

function area(l: Pt[]): number {
  let a = 0;
  for (let i = 0; i < l.length; i++) {
    const q = l[(i + 1) % l.length];
    a += l[i][0] * q[1] - q[0] * l[i][1];
  }
  return a / 2;
}

function perimeter(l: Pt[]): number {
  let p = 0;
  for (let i = 0; i < l.length; i++) {
    const q = l[(i + 1) % l.length];
    p += Math.hypot(q[0] - l[i][0], q[1] - l[i][1]);
  }
  return p;
}

/** n points evenly along a closed loop */
function resampleClosed(l: Pt[], n: number): Pt[] {
  const per = perimeter(l);
  const out: Pt[] = [];
  let i = 0;
  let acc = 0; // length up to l[i]
  for (let k = 0; k < n; k++) {
    const t = (k / n) * per;
    for (;;) {
      const a = l[i % l.length];
      const b = l[(i + 1) % l.length];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + seg >= t || i >= 2 * l.length) {
        const u = seg > 0 ? (t - acc) / seg : 0;
        out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
        break;
      }
      acc += seg;
      i++;
    }
  }
  return out;
}

/** the nearest point on any of the loops */
function nearestOn(loops: Pt[][], p: Pt): Pt {
  let best: Pt = loops[0][0];
  let bd = Infinity;
  for (const l of loops)
    for (let i = 0; i < l.length; i++) {
      const a = l[i];
      const b = l[(i + 1) % l.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t =
        len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
      const x = a[0] + dx * t;
      const y = a[1] + dy * t;
      const d = (x - p[0]) ** 2 + (y - p[1]) ** 2;
      if (d < bd) {
        bd = d;
        best = [x, y];
      }
    }
  return best;
}
