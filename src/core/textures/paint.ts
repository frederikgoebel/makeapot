import { deflateSync, inflateSync } from 'fflate';
import type { Mask } from '../types';
import { gridBox, type GridParams } from './grid';
import { angleU, sampleMask } from './mask';

/**
 * Painted masks on the model's surface ("proper texture mapping"): the paint is kept in a box of
 * voxels around the model (a 3D texture), but a brush only reaches the voxels next to the part
 * of the surface it touches that faces the same way. So painting the outside of a cap does not
 * colour its inside, nor the wall of a hole behind it, as the old unwrapped masks (angle around
 * the Z axis x height) did.
 *
 * The box is relative to the model (x and y from -ext to +ext, z from 0 to its height), so the
 * paint stays on the model when it is scaled. Voxel (i, j, k) is data[i + nx * (j + ny * k)],
 * the layout of a WebGL 3D texture.
 */

/** The model's box: largest distance from the Z axis in x or y, and its height (mm). */
export interface PaintFrame {
  ext: number;
  H: number;
}

export interface PaintDims {
  nx: number;
  ny: number;
  nz: number;
}

/** Voxels of a painted mask at most (about 4 MB). */
const BUDGET = 4_000_000;
const MAX_SIDE = 400;

const frames = new WeakMap<Float32Array, PaintFrame>();

/** The paint box of a mesh (bed centre at 0, 0, bottom at z = 0). */
export function paintFrame(mesh: Float32Array): PaintFrame {
  const hit = frames.get(mesh);
  if (hit) return hit;
  let ext = 0;
  let H = 0;
  for (let i = 0; i + 2 < mesh.length; i += 3) {
    ext = Math.max(ext, Math.abs(mesh[i]), Math.abs(mesh[i + 1]));
    H = Math.max(H, mesh[i + 2]);
  }
  const f = { ext: Math.max(ext, 1e-3), H: Math.max(H, 1e-3) };
  frames.set(mesh, f);
  return f;
}

/** Voxel counts for a model: about cubic voxels, within the budget. */
export function paintDims(f: PaintFrame): PaintDims {
  const w = 2 * f.ext;
  const s = Math.max(Math.cbrt((w * w * f.H) / BUDGET), w / MAX_SIDE, f.H / MAX_SIDE);
  const side = (len: number) => Math.min(MAX_SIDE, Math.max(2, Math.ceil(len / s)));
  return { nx: side(w), ny: side(w), nz: side(f.H) };
}

export const isVolume = (m: Mask): boolean => (m.depth ?? 0) > 0;

export function createPaint(d: PaintDims, fill: number): Mask {
  return {
    width: d.nx,
    height: d.ny,
    depth: d.nz,
    data: new Uint8Array(d.nx * d.ny * d.nz).fill(fill),
  };
}

/** Point (mm) -> 0..1 in the box. */
export function paintCoords(
  f: PaintFrame,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  return [(x / f.ext + 1) / 2, (y / f.ext + 1) / 2, z / f.H];
}

/** Trilinear sample of a painted volume at box coordinates (0..1, clamped). Returns 0..1. */
export function samplePaint(m: Mask, X: number, Y: number, Z: number): number {
  const nx = m.width;
  const ny = m.height;
  const nz = m.depth ?? 1;
  const d = m.data;
  const fx = Math.min(nx - 1, Math.max(0, X * nx - 0.5));
  const fy = Math.min(ny - 1, Math.max(0, Y * ny - 0.5));
  const fz = Math.min(nz - 1, Math.max(0, Z * nz - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const z0 = Math.floor(fz);
  const x1 = Math.min(nx - 1, x0 + 1);
  const y1 = Math.min(ny - 1, y0 + 1);
  const z1 = Math.min(nz - 1, z0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const tz = fz - z0;
  const at = (x: number, y: number, z: number) => d[x + nx * (y + ny * z)];
  const plane = (z: number) => {
    const a = at(x0, y0, z) * (1 - tx) + at(x1, y0, z) * tx;
    const b = at(x0, y1, z) * (1 - tx) + at(x1, y1, z) * tx;
    return a * (1 - ty) + b * ty;
  };
  return (plane(z0) * (1 - tz) + plane(z1) * tz) / 255;
}

/**
 * A painted mask at a point of the model (mm): a painted volume, or an older unwrapped mask
 * (angle around Z x height), which is still read the way it was painted.
 */
export function paintAt(m: Mask, f: PaintFrame, x: number, y: number, z: number): number {
  if (!isVolume(m)) return sampleMask(m, angleU(x, y), z / f.H);
  const [X, Y, Z] = paintCoords(f, x, y, z);
  return samplePaint(m, X, Y, Z);
}

/**
 * A painted mask as a volume of `d` voxels: an older unwrapped mask (it then colours every
 * surface as before), or a volume of another size (made for another model).
 */
export function toSurfacePaint(m: Mask, f: PaintFrame, d: PaintDims): Mask {
  const out = createPaint(d, 0);
  for (let k = 0; k < d.nz; k++) {
    const Z = (k + 0.5) / d.nz;
    for (let j = 0; j < d.ny; j++) {
      const Y = (j + 0.5) / d.ny;
      for (let i = 0; i < d.nx; i++) {
        const X = (i + 0.5) / d.nx;
        const v = isVolume(m)
          ? samplePaint(m, X, Y, Z)
          : sampleMask(m, angleU((2 * X - 1) * f.ext, (2 * Y - 1) * f.ext), Z);
        out.data[i + d.nx * (j + d.ny * k)] = Math.round(v * 255);
      }
    }
  }
  return out;
}

/**
 * The voxels next to the surface (all those a sample on the surface reads from), each with the
 * direction of the nearest surface (the normal of the nearest triangle, x 127).
 */
export interface Shell {
  dims: PaintDims;
  frame: PaintFrame;
  /** voxel indices next to the surface */
  list: Int32Array;
  /** per voxel: outward normal of the nearest surface (0, 0, 0 away from the surface) */
  normal: Int8Array;
}

const shells = new WeakMap<Float32Array, Shell>();
const shellListeners = new Set<() => void>();

/** The shell of a mesh if it is already worked out (else null). */
export const readyShell = (mesh: Float32Array): Shell | null => shells.get(mesh) ?? null;

/** Use a shell worked out elsewhere (the shell worker) for this mesh. */
export function adoptShell(mesh: Float32Array, shell: Shell): void {
  if (shells.has(mesh)) return;
  shells.set(mesh, shell);
  frames.set(mesh, shell.frame);
  for (const f of shellListeners) f();
}

/** Be told when a shell arrives; returns the unsubscribe. */
export function onShell(f: () => void): () => void {
  shellListeners.add(f);
  return () => shellListeners.delete(f);
}

/** The shell of a mesh (worked out once per mesh; about half a second for a million triangles). */
export function shellFor(mesh: Float32Array): Shell {
  const hit = shells.get(mesh);
  if (hit) return hit;
  const frame = paintFrame(mesh);
  const dims = paintDims(frame);
  const { nx, ny, nz } = dims;
  const sx = (2 * frame.ext) / nx;
  const sy = (2 * frame.ext) / ny;
  const sz = frame.H / nz;
  const s = Math.max(sx, sy, sz);
  // a sample reads the 8 voxels around it (at most 1.73 voxels away); the surface is marked
  // from one point per voxel and facing (below), which can lie up to about a voxel further
  const band = 2.6;
  const offs: number[] = [];
  const R = Math.ceil(band);
  for (let k = -R; k <= R; k++)
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) if (i * i + j * j + k * k <= band * band) offs.push(i, j, k);
  const n = nx * ny * nz;
  const best = new Float32Array(n).fill(Infinity);
  const normal = new Int8Array(3 * n);
  const limit = (band * s) ** 2;

  const mark = (px: number, py: number, pz: number, ux: number, uy: number, uz: number) => {
    const ci = Math.floor((px + frame.ext) / sx);
    const cj = Math.floor((py + frame.ext) / sy);
    const ck = Math.floor(pz / sz);
    for (let o = 0; o < offs.length; o += 3) {
      const i = ci + offs[o];
      const j = cj + offs[o + 1];
      const k = ck + offs[o + 2];
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
      const dx = (i + 0.5) * sx - frame.ext - px;
      const dy = (j + 0.5) * sy - frame.ext - py;
      const dz = (k + 0.5) * sz - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      const idx = i + nx * (j + ny * k);
      if (d2 > limit || d2 >= best[idx]) continue;
      best[idx] = d2;
      normal[3 * idx] = Math.round(ux * 127);
      normal[3 * idx + 1] = Math.round(uy * 127);
      normal[3 * idx + 2] = Math.round(uz * 127);
    }
  };

  // The surface (its triangles, sampled every half voxel) is gathered per voxel and facing
  // (octant of the normal) first, and each group is marked once at its centre: a detailed mesh
  // has many triangles per voxel
  const groupOf = new Map<number, number>();
  let gSum = new Float64Array(7 * 4096); // area-weighted centre (3), normal (3), area
  let groups = 0;
  const group = (
    px: number,
    py: number,
    pz: number,
    ux: number,
    uy: number,
    uz: number,
    a: number,
  ) => {
    const ci = Math.min(nx - 1, Math.max(0, Math.floor((px + frame.ext) / sx)));
    const cj = Math.min(ny - 1, Math.max(0, Math.floor((py + frame.ext) / sy)));
    const ck = Math.min(nz - 1, Math.max(0, Math.floor(pz / sz)));
    const key =
      (ci + nx * (cj + ny * ck)) * 8 + (ux > 0 ? 1 : 0) + (uy > 0 ? 2 : 0) + (uz > 0 ? 4 : 0);
    let g = groupOf.get(key);
    if (g === undefined) {
      g = groups++;
      groupOf.set(key, g);
      if (7 * groups > gSum.length) {
        const grown = new Float64Array(gSum.length * 2);
        grown.set(gSum);
        gSum = grown;
      }
    }
    const o = 7 * g;
    gSum[o] += px * a;
    gSum[o + 1] += py * a;
    gSum[o + 2] += pz * a;
    gSum[o + 3] += ux * a;
    gSum[o + 4] += uy * a;
    gSum[o + 5] += uz * a;
    gSum[o + 6] += a;
  };

  const step = 0.5 * s;
  for (let t = 0; t + 8 < mesh.length; t += 9) {
    const ax = mesh[t];
    const ay = mesh[t + 1];
    const az = mesh[t + 2];
    const e1x = mesh[t + 3] - ax;
    const e1y = mesh[t + 4] - ay;
    const e1z = mesh[t + 5] - az;
    const e2x = mesh[t + 6] - ax;
    const e2y = mesh[t + 7] - ay;
    const e2z = mesh[t + 8] - az;
    let ux = e1y * e2z - e1z * e2y;
    let uy = e1z * e2x - e1x * e2z;
    let uz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(ux, uy, uz);
    if (!(len > 0)) continue;
    ux /= len;
    uy /= len;
    uz /= len;
    const edge = Math.max(
      Math.hypot(e1x, e1y, e1z),
      Math.hypot(e2x, e2y, e2z),
      Math.hypot(e2x - e1x, e2y - e1y, e2z - e1z),
    );
    const m = Math.ceil(edge / step);
    if (m <= 1) {
      group(ax + (e1x + e2x) / 3, ay + (e1y + e2y) / 3, az + (e1z + e2z) / 3, ux, uy, uz, len);
      continue;
    }
    const w = len / (((m + 1) * (m + 2)) / 2);
    for (let a = 0; a <= m; a++)
      for (let b = 0; a + b <= m; b++) {
        const u = a / m;
        const v = b / m;
        group(
          ax + e1x * u + e2x * v,
          ay + e1y * u + e2y * v,
          az + e1z * u + e2z * v,
          ux,
          uy,
          uz,
          w,
        );
      }
  }
  for (let g = 0; g < groups; g++) {
    const o = 7 * g;
    const a = gSum[o + 6];
    const ul = Math.hypot(gSum[o + 3], gSum[o + 4], gSum[o + 5]);
    if (!(a > 0) || !(ul > 0)) continue;
    mark(
      gSum[o] / a,
      gSum[o + 1] / a,
      gSum[o + 2] / a,
      gSum[o + 3] / ul,
      gSum[o + 4] / ul,
      gSum[o + 5] / ul,
    );
  }
  let count = 0;
  for (let i = 0; i < n; i++) if (best[i] !== Infinity) count++;
  const list = new Int32Array(count);
  for (let i = 0, c = 0; i < n; i++) if (best[i] !== Infinity) list[c++] = i;
  const shell = { dims, frame, list, normal };
  shells.set(mesh, shell);
  return shell;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface PaintBrush {
  /** radius, mm */
  radius: number;
  /** 0 = very soft, 1 = hard edge */
  hardness: number;
  /** 0..1: how far a stroke pushes the mask toward painted / erased */
  opacity: number;
  erase: boolean;
}

/** Surfaces turned further than this from the one under the brush are not painted (about 70°). */
const FACING = 0.34;

/**
 * One brush stroke on a painted volume. As with a picture: within a stroke each voxel keeps the
 * strongest coverage it got (overlapping stamps do not add up), and the mask as it was before
 * the stroke is pushed toward painted (or erased) by that coverage; strokes add up.
 */
export class PaintStroke {
  private readonly base = new Map<number, number>();
  private readonly cover = new Map<number, number>();

  constructor(
    private readonly mask: Mask,
    private readonly shell: Shell,
  ) {}

  /**
   * Stamp at a point on the surface (mm) whose outward normal is (nx, ny, nz). Returns the range
   * of voxel layers (z) it changed, or null.
   */
  stamp(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    brush: PaintBrush,
  ): [number, number] | null {
    const { dims, frame, normal } = this.shell;
    const { data } = this.mask;
    if (this.mask.width !== dims.nx || this.mask.height !== dims.ny || this.mask.depth !== dims.nz)
      return null;
    const sx = (2 * frame.ext) / dims.nx;
    const sy = (2 * frame.ext) / dims.ny;
    const sz = frame.H / dims.nz;
    const r = brush.radius;
    const edge = Math.min(0.98, Math.max(0, brush.hardness));
    const nl = Math.hypot(nx, ny, nz) || 1;
    const fx = (127 * nx) / nl;
    const fy = (127 * ny) / nl;
    const fz = (127 * nz) / nl;
    const need = FACING * 127 * 127;
    const i0 = Math.max(0, Math.floor((x - r + frame.ext) / sx));
    const i1 = Math.min(dims.nx - 1, Math.floor((x + r + frame.ext) / sx));
    const j0 = Math.max(0, Math.floor((y - r + frame.ext) / sy));
    const j1 = Math.min(dims.ny - 1, Math.floor((y + r + frame.ext) / sy));
    const k0 = Math.max(0, Math.floor((z - r) / sz));
    const k1 = Math.min(dims.nz - 1, Math.floor((z + r) / sz));
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = k0; k <= k1; k++) {
      const dz = (k + 0.5) * sz - z;
      for (let j = j0; j <= j1; j++) {
        const dy = (j + 0.5) * sy - frame.ext - y;
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * sx - frame.ext - x;
          const dist = Math.hypot(dx, dy, dz);
          if (dist >= r) continue;
          const idx = i + dims.nx * (j + dims.ny * k);
          const dot = normal[3 * idx] * fx + normal[3 * idx + 1] * fy + normal[3 * idx + 2] * fz;
          if (dot < need) continue; // away from the surface, or a surface facing elsewhere
          const strength = (1 - smoothstep(edge, 1, dist / r)) * brush.opacity;
          if (strength <= (this.cover.get(idx) ?? 0)) continue;
          this.cover.set(idx, strength);
          let b = this.base.get(idx);
          if (b === undefined) this.base.set(idx, (b = data[idx]));
          data[idx] = Math.min(
            255,
            Math.max(0, Math.round(b + (brush.erase ? -255 : 255) * strength)),
          );
          lo = Math.min(lo, k);
          hi = Math.max(hi, k);
        }
      }
    }
    return lo <= hi ? [lo, hi] : null;
  }
}

/** Painted masks in files and the undo history: legacy unwrapped masks are 256 x 256 bytes. */
export function encodeMask(m: Mask): Uint8Array {
  if (m.tiles) {
    const out = new Uint8Array(12 + m.data.length);
    const dv = new DataView(out.buffer);
    out.set([0x50, 0x54]); // "PT"
    dv.setUint16(2, m.width, true);
    dv.setUint16(4, m.height, true);
    dv.setUint16(6, m.tiles[0], true);
    dv.setUint16(8, m.tiles[1], true);
    out.set(m.data, 12);
    return out;
  }
  if (!isVolume(m)) return m.data;
  const out = new Uint8Array(8 + m.data.length);
  const dv = new DataView(out.buffer);
  out.set([0x50, 0x56]); // "PV"
  dv.setUint16(2, m.width, true);
  dv.setUint16(4, m.height, true);
  dv.setUint16(6, m.depth ?? 1, true);
  out.set(m.data, 8);
  return out;
}

export function decodeMask(b: Uint8Array): Mask | null {
  if (b.length === 256 * 256) return { width: 256, height: 256, data: Uint8Array.from(b) };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 12 && b[0] === 0x50 && b[1] === 0x54) {
    const width = dv.getUint16(2, true);
    const height = dv.getUint16(4, true);
    const tiles: [number, number] = [dv.getUint16(6, true), dv.getUint16(8, true)];
    if (b.length !== 12 + width * height) return null;
    return { width, height, tiles, data: b.slice(12) };
  }
  if (b.length < 8 || b[0] !== 0x50 || b[1] !== 0x56) return null;
  const width = dv.getUint16(2, true);
  const height = dv.getUint16(4, true);
  const depth = dv.getUint16(6, true);
  if (b.length !== 8 + width * height * depth) return null;
  return { width, height, depth, data: b.slice(8) };
}

/** A painted mask as kept in the undo history: packed (a volume is mostly empty). */
export const packMask = (m: Mask): Uint8Array => deflateSync(encodeMask(m), { level: 1 });

/** Back from the undo history (older histories kept the 256 x 256 bytes as they were). */
export function unpackMask(b: Uint8Array): Mask | null {
  if (b.length === 256 * 256) return decodeMask(b);
  try {
    return decodeMask(inflateSync(b));
  } catch {
    return null;
  }
}

// ---- painting a grid's shape ----

/**
 * A brush stroke on a Grid pattern's painted shape: one shape, so what is painted in any tile
 * shows in all of them. The brush is round on the surface (its size in the shape follows the
 * shape's size there); strokes work as on the surface (strongest coverage within a stroke,
 * strokes add up).
 */
export class ShapeStroke {
  private readonly base = new Map<number, number>();
  private readonly cover = new Map<number, number>();

  constructor(
    private readonly mask: Mask,
    private readonly grid: GridParams,
  ) {}

  stamp(x: number, y: number, z: number, brush: PaintBrush): void {
    const m = this.mask;
    const g = this.grid;
    const W = m.width;
    const H = m.height;
    const [bx, by] = gridBox(g, angleU(x, y), z);
    // the shape's size here, mm
    const sw = (g.fillU * 2 * Math.PI * Math.max(1e-3, Math.hypot(x, y))) / g.around;
    const sh = g.fillV * g.pitch;
    const cx = (bx + 0.5) * W;
    const cy = (by + 0.5) * H;
    const rx = (brush.radius / sw) * W;
    const ry = (brush.radius / sh) * H;
    const edge = Math.min(0.98, Math.max(0, brush.hardness));
    for (let py = Math.max(0, Math.floor(cy - ry)); py <= Math.min(H - 1, Math.ceil(cy + ry)); py++)
      for (
        let px = Math.max(0, Math.floor(cx - rx));
        px <= Math.min(W - 1, Math.ceil(cx + rx));
        px++
      ) {
        const dx = (px + 0.5 - cx) / Math.max(rx, 1e-6);
        const dy = (py + 0.5 - cy) / Math.max(ry, 1e-6);
        const dist = Math.hypot(dx, dy);
        if (dist >= 1) continue;
        const idx = py * W + px;
        const strength = (1 - smoothstep(edge, 1, dist)) * brush.opacity;
        if (strength <= (this.cover.get(idx) ?? 0)) continue;
        this.cover.set(idx, strength);
        let b = this.base.get(idx);
        if (b === undefined) this.base.set(idx, (b = m.data[idx]));
        m.data[idx] = Math.min(
          255,
          Math.max(0, Math.round(b + (brush.erase ? -255 : 255) * strength)),
        );
      }
  }
}
