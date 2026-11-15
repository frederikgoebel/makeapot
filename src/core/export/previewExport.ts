import { RING, type BeadArrays } from '../beadArrays';
import { writeGlb, type GlbNode } from './glb';
import { FEATURE_TRAVEL, type ToolpathResult } from '../types';

/** The printed-bead model (what the print preview shows) for download. */
export type ExportFormat = 'stl' | 'obj' | 'glb';

export interface ExportOptions {
  /** 1 (light) .. 5 (full detail): sides of the bead section and how many path points are kept */
  detail: number;
  blobs: boolean;
  /** blobs as small spheres, or as single points (not in STL) */
  blobsAs: 'spheres' | 'points';
  format: ExportFormat;
}

/** detail level -> [use every n-th section point (of 12), keep every n-th path point] */
const LEVELS: Record<number, [number, number]> = {
  1: [3, 4],
  2: [3, 2],
  3: [2, 2],
  4: [2, 1],
  5: [1, 1],
};
export const levelInfo = (detail: number) => {
  const [every, step] = LEVELS[detail] ?? LEVELS[4];
  return { sides: RING / every, step };
};

export interface ExportGeometry {
  beads: { pos: Float32Array; nor: Float32Array; idx: Uint32Array };
  /** blob centres (x, y, z) and radii, mm */
  blobs: { centre: Float32Array; radius: Float32Array };
}

/**
 * The bead mesh thinned to the chosen detail: every n-th point of the bead's cross-section and
 * every n-th path point (travel ends, blobs and the last point of a run are always kept), joined
 * with quads along each extruding run. Blobs are spheres of the extruded volume, as in the
 * preview.
 */
export function exportGeometry(
  res: Pick<ToolpathResult, 'count' | 'xyz' | 'feature' | 'dwell'>,
  bead: Pick<BeadArrays, 'pos' | 'nor'>,
  opts: Pick<ExportOptions, 'detail' | 'blobs'>,
  extrusionRate: number,
  layerHeight: number,
): ExportGeometry {
  const [every, step] = LEVELS[opts.detail] ?? LEVELS[4];
  const ks: number[] = [];
  for (let k = 0; k < RING; k += every) ks.push(k);
  const m = ks.length;
  const n = res.count;
  const travel = (i: number) => res.feature[i] === FEATURE_TRAVEL;

  // which points to keep
  const keep: number[] = [];
  for (let i = 0; i < n; i++) {
    const runEnd = i === n - 1 || travel(i + 1);
    if (travel(i) || runEnd || res.dwell[i] > 0 || i % step === 0) keep.push(i);
  }
  const pos = new Float32Array(keep.length * m * 3);
  const nor = new Float32Array(keep.length * m * 3);
  const quads: number[] = [];
  keep.forEach((i, r) => {
    for (let j = 0; j < m; j++) {
      const src = (i * RING + ks[j]) * 3;
      const dst = (r * m + j) * 3;
      pos[dst] = bead.pos[src];
      pos[dst + 1] = bead.pos[src + 1];
      pos[dst + 2] = bead.pos[src + 2];
      nor[dst] = bead.nor[src];
      nor[dst + 1] = bead.nor[src + 1];
      nor[dst + 2] = bead.nor[src + 2];
    }
    // joined to the previous kept point when no travel lies between them
    if (r > 0 && !travel(i)) {
      let joined = true;
      for (let t = keep[r - 1] + 1; t < i; t++)
        if (travel(t)) {
          joined = false;
          break;
        }
      if (joined) quads.push(r);
    }
  });
  const idx = new Uint32Array(quads.length * m * 6);
  let w = 0;
  for (const r of quads) {
    const p = (r - 1) * m;
    const q = r * m;
    for (let j = 0; j < m; j++) {
      const j2 = (j + 1) % m;
      idx[w++] = p + j;
      idx[w++] = q + j;
      idx[w++] = q + j2;
      idx[w++] = p + j;
      idx[w++] = q + j2;
      idx[w++] = p + j2;
    }
  }

  const centre: number[] = [];
  const radius: number[] = [];
  if (opts.blobs)
    for (let i = 0; i < n; i++) {
      if (!(res.dwell[i] > 0)) continue;
      const vol = extrusionRate * res.dwell[i];
      const rad = Math.max(layerHeight / 2, Math.cbrt((3 * vol) / (4 * Math.PI)));
      centre.push(
        res.xyz[3 * i],
        res.xyz[3 * i + 1],
        res.xyz[3 * i + 2] - layerHeight / 2 + 0.3 * (rad - layerHeight / 2),
      );
      radius.push(rad);
    }
  return {
    beads: { pos, nor, idx },
    blobs: { centre: Float32Array.from(centre), radius: Float32Array.from(radius) },
  };
}

/** A unit icosphere (one subdivision: 42 points, 80 triangles), outward winding. */
function icosphere(): { pos: number[]; idx: number[] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const pos: number[] = [];
  const add = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z);
    pos.push(x / l, y / l, z / l);
    return pos.length / 3 - 1;
  };
  for (const [x, y, z] of [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ])
    add(x, y, z);
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ]; // prettier-ignore
  const mid = new Map<string, number>();
  const half = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let v = mid.get(key);
    if (v === undefined) {
      v = add(
        pos[3 * a] + pos[3 * b],
        pos[3 * a + 1] + pos[3 * b + 1],
        pos[3 * a + 2] + pos[3 * b + 2],
      );
      mid.set(key, v);
    }
    return v;
  };
  const idx: number[] = [];
  for (const [a, b, c] of faces) {
    const ab = half(a, b);
    const bc = half(b, c);
    const ca = half(c, a);
    idx.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { pos, idx };
}
const SPHERE = icosphere();

/** Blob spheres as one mesh (positions, normals, indices). */
export function blobMesh(g: ExportGeometry) {
  const nb = g.blobs.radius.length;
  const sv = SPHERE.pos.length / 3;
  const pos = new Float32Array(nb * sv * 3);
  const nor = new Float32Array(nb * sv * 3);
  const idx = new Uint32Array(nb * SPHERE.idx.length);
  for (let b = 0; b < nb; b++) {
    const r = g.blobs.radius[b];
    for (let v = 0; v < sv; v++)
      for (let a = 0; a < 3; a++) {
        const u = SPHERE.pos[3 * v + a];
        pos[(b * sv + v) * 3 + a] = g.blobs.centre[3 * b + a] + u * r;
        nor[(b * sv + v) * 3 + a] = u;
      }
    for (let k = 0; k < SPHERE.idx.length; k++)
      idx[b * SPHERE.idx.length + k] = b * sv + SPHERE.idx[k];
  }
  return { pos, nor, idx };
}

/** Triangle count of the export (beads, plus blob spheres when included as spheres). */
export function exportTriangles(g: ExportGeometry, opts: ExportOptions): number {
  const spheres = opts.blobs && (opts.blobsAs === 'spheres' || opts.format === 'stl');
  return g.beads.idx.length / 3 + (spheres ? g.blobs.radius.length * (SPHERE.idx.length / 3) : 0);
}

/** Size of the file in bytes (exact for STL and GLB, close for OBJ). */
export function exportSize(g: ExportGeometry, opts: ExportOptions): number {
  const tris = exportTriangles(g, opts);
  const nb = opts.blobs ? g.blobs.radius.length : 0;
  const spheres = opts.blobsAs === 'spheres' || opts.format === 'stl';
  const sv = SPHERE.pos.length / 3;
  const verts = g.beads.pos.length / 3 + (spheres ? nb * sv : nb);
  if (opts.format === 'stl') return 84 + 50 * tris;
  if (opts.format === 'glb') return 2048 + verts * 24 + tris * 12;
  // OBJ text: "v x.xxx y.yyy z.zzz" and "f a b c" lines
  return verts * 30 + tris * 3 * (String(verts).length + 1) + tris * 3 + (spheres ? 0 : nb * 10);
}

/** Build the file. */
export function exportFile(g: ExportGeometry, opts: ExportOptions): Uint8Array {
  if (opts.format === 'stl') return toStl(g, opts);
  if (opts.format === 'obj') return new TextEncoder().encode(toObj(g, opts));
  return toGlb(g, opts);
}

function toStl(g: ExportGeometry, opts: ExportOptions): Uint8Array {
  const meshes = [g.beads];
  if (opts.blobs && g.blobs.radius.length) meshes.push(blobMesh(g));
  const tris = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const head = 'clay slicer: printed bead preview';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, tris, true);
  let o = 84;
  for (const { pos: P, idx } of meshes)
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
      const ux = P[3 * b] - P[3 * a];
      const uy = P[3 * b + 1] - P[3 * a + 1];
      const uz = P[3 * b + 2] - P[3 * a + 2];
      const vx = P[3 * c] - P[3 * a];
      const vy = P[3 * c + 1] - P[3 * a + 1];
      const vz = P[3 * c + 2] - P[3 * a + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      dv.setFloat32(o, nx, true);
      dv.setFloat32(o + 4, ny, true);
      dv.setFloat32(o + 8, nz, true);
      o += 12;
      for (const v of [a, b, c]) {
        dv.setFloat32(o, P[3 * v], true);
        dv.setFloat32(o + 4, P[3 * v + 1], true);
        dv.setFloat32(o + 8, P[3 * v + 2], true);
        o += 12;
      }
      o += 2;
    }
  return new Uint8Array(buf);
}

function toObj(g: ExportGeometry, opts: ExportOptions): string {
  const out: string[] = ['# clay slicer: printed bead preview (mm, Z up)'];
  const f = (v: number) => (Math.round(v * 1000) / 1000).toString();
  let base = 1;
  const mesh = (name: string, pos: Float32Array, idx: Uint32Array) => {
    out.push(`o ${name}`);
    for (let i = 0; i < pos.length; i += 3)
      out.push(`v ${f(pos[i])} ${f(pos[i + 1])} ${f(pos[i + 2])}`);
    for (let t = 0; t < idx.length; t += 3)
      out.push(`f ${idx[t] + base} ${idx[t + 1] + base} ${idx[t + 2] + base}`);
    base += pos.length / 3;
  };
  mesh('beads', g.beads.pos, g.beads.idx);
  const nb = g.blobs.radius.length;
  if (opts.blobs && nb) {
    if (opts.blobsAs === 'spheres') {
      const b = blobMesh(g);
      mesh('blobs', b.pos, b.idx);
    } else {
      out.push('o blobs');
      const c = g.blobs.centre;
      for (let i = 0; i < nb; i++)
        out.push(`v ${f(c[3 * i])} ${f(c[3 * i + 1])} ${f(c[3 * i + 2])}`);
      for (let i = 0; i < nb; i++) out.push(`p ${base + i}`);
    }
  }
  return out.join('\n') + '\n';
}

/** Binary glTF: a "beads" node and a "blobs" node (spheres, or a point cloud). */
function toGlb(g: ExportGeometry, opts: ExportOptions): Uint8Array {
  const nodes: GlbNode[] = [
    {
      name: 'beads',
      primitives: [{ pos: g.beads.pos, nor: g.beads.nor, idx: g.beads.idx, mode: 4 }],
    },
  ];
  if (opts.blobs && g.blobs.radius.length) {
    if (opts.blobsAs === 'spheres') {
      const b = blobMesh(g);
      nodes.push({ name: 'blobs', primitives: [{ pos: b.pos, nor: b.nor, idx: b.idx, mode: 4 }] });
    } else nodes.push({ name: 'blobs', primitives: [{ pos: g.blobs.centre, mode: 0 }] });
  }
  return writeGlb(nodes);
}
