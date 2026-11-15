import {
  FEATURE_FLOOR,
  FEATURE_INFILL,
  FEATURE_TOP,
  FEATURE_TRAVEL,
  FEATURE_WALL,
  type ToolpathResult,
} from '../types';
import { writeGlb, type GlbNode, type GlbPrimitive } from './glb';

/** One polyline of the toolpath: a part of one print layer, without travel moves. */
export interface PathCurve {
  feature: number;
  /** print layer (1 = first), from the height */
  layer: number;
  /** x, y, z per point, mm */
  pts: Float32Array;
}

export interface PathBlob {
  x: number;
  y: number;
  z: number;
  /** seconds the nozzle stands still */
  dwell: number;
  /** clay extruded there, mm³ */
  volume: number;
}

export const FEATURE_LAYERS: Record<number, string> = {
  [FEATURE_FLOOR]: 'Floor',
  [FEATURE_WALL]: 'Wall',
  [FEATURE_TOP]: 'Top',
  [FEATURE_INFILL]: 'Infill',
};

/**
 * The toolpath as curves for CAD (Rhino / Grasshopper): split at travel moves, where the
 * part changes (floor, wall ...) and at every print layer (a spiral at every turn). Neighbouring
 * curves share their end point. Blobs (dwell points) separately.
 */
export function toolpathCurves(
  res: Pick<ToolpathResult, 'count' | 'xyz' | 'feature' | 'dwell'>,
  layerHeight: number,
  extrusionRate: number,
): { curves: PathCurve[]; blobs: PathBlob[] } {
  const curves: PathCurve[] = [];
  const layerOf = (z: number) => Math.max(1, Math.ceil(z / layerHeight - 1e-6));
  let run: number[] = [];
  let feature = -1;
  let layer = -1;
  const flush = () => {
    if (run.length >= 6) curves.push({ feature, layer, pts: Float32Array.from(run) });
    run = [];
  };
  for (let i = 0; i < res.count; i++) {
    const f = res.feature[i];
    const x = res.xyz[3 * i];
    const y = res.xyz[3 * i + 1];
    const z = res.xyz[3 * i + 2];
    if (f === FEATURE_TRAVEL) {
      // a move without clay: this point starts the next curve
      flush();
      feature = -1;
      run = [x, y, z];
      continue;
    }
    const l = layerOf(z);
    if (run.length && feature !== -1 && (f !== feature || l !== layer)) {
      // a new part or layer: continue from the shared point
      const last = run.slice(-3);
      flush();
      run = last;
    }
    feature = f;
    layer = l;
    run.push(x, y, z);
  }
  flush();

  const blobs: PathBlob[] = [];
  for (let i = 0; i < res.count; i++)
    if (res.dwell[i] > 0)
      blobs.push({
        x: res.xyz[3 * i],
        y: res.xyz[3 * i + 1],
        z: res.xyz[3 * i + 2],
        dwell: res.dwell[i],
        volume: extrusionRate * res.dwell[i],
      });
  return { curves, blobs };
}

/**
 * Curves as OBJ polylines (mm, Z up): every curve its own object named after its part and print
 * layer ("Wall 12"), grouped by part; blobs as points in the object "Blobs".
 */
export function curvesObj(c: { curves: PathCurve[]; blobs: PathBlob[] }, blobs: boolean): string {
  const f = (v: number) => (Math.round(v * 1000) / 1000).toString();
  const out: string[] = ['# clay slicer: toolpath as polylines (mm, Z up)'];
  let base = 1;
  for (const k of c.curves) {
    const part = FEATURE_LAYERS[k.feature] ?? 'Other';
    out.push(`o ${part} ${k.layer}`, `g ${part}`);
    const n = k.pts.length / 3;
    for (let i = 0; i < k.pts.length; i += 3)
      out.push(`v ${f(k.pts[i])} ${f(k.pts[i + 1])} ${f(k.pts[i + 2])}`);
    const ids: number[] = [];
    for (let i = 0; i < n; i++) ids.push(base + i);
    out.push(`l ${ids.join(' ')}`);
    base += n;
  }
  if (blobs && c.blobs.length) {
    out.push('o Blobs', 'g Blobs');
    for (const b of c.blobs) out.push(`v ${f(b.x)} ${f(b.y)} ${f(b.z)}`);
    out.push(`p ${c.blobs.map((_, i) => base + i).join(' ')}`);
  }
  return out.join('\n') + '\n';
}

/** Curves as glTF line strips: one node per part (Floor, Wall ...), blobs as a point cloud. */
export function curvesGlb(
  c: { curves: PathCurve[]; blobs: PathBlob[] },
  blobs: boolean,
): Uint8Array {
  const byPart = new Map<string, GlbPrimitive[]>();
  for (const k of c.curves) {
    const part = FEATURE_LAYERS[k.feature] ?? 'Other';
    if (!byPart.has(part)) byPart.set(part, []);
    byPart.get(part)!.push({ pos: k.pts, mode: 3 });
  }
  const nodes: GlbNode[] = [...byPart].map(([name, primitives]) => ({ name, primitives }));
  if (blobs && c.blobs.length) {
    const pos = new Float32Array(c.blobs.length * 3);
    c.blobs.forEach((b, i) => pos.set([b.x, b.y, b.z], 3 * i));
    nodes.push({ name: 'Blobs', primitives: [{ pos, mode: 0 }] });
  }
  return writeGlb(nodes);
}

/** Size estimate of the curves file in each format. */
export function curvesFileSize(
  c: { curves: PathCurve[]; blobs: PathBlob[] },
  blobs: boolean,
  format: 'obj' | 'glb' | '3dm',
): number {
  const pts = c.curves.reduce((s, k) => s + k.pts.length / 3, 0);
  const nb = blobs ? c.blobs.length : 0;
  if (format === '3dm') return 20000 + pts * 36 + c.curves.length * 500 + nb * 250;
  if (format === 'glb') return 2048 + (pts + nb) * 12 + c.curves.length * 160;
  // measured: ~21 bytes per vertex line plus its index in the l / p line
  return (pts + nb) * (21 + String(pts + nb).length + 1) + c.curves.length * 24;
}
