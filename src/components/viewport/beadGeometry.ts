import { BufferAttribute, BufferGeometry } from 'three';
import { buildBeadArrays, RING, type BeadArrays } from '../../core/beadArrays';

export { RING };
import type { ToolpathResult } from '../../core/types';

export interface BeadMesh {
  geometry: BufferGeometry;
  /** index count to draw for the first `points` path points (for layer clipping) */
  indexCountForPoints: (points: number) => number;
}

/**
 * The swept bead as a mesh: from the arrays the slicing worker already built when it has them,
 * else built here. Optional colour per path point (3 floats each), for unlit coloured beads.
 */
export function buildBeadMesh(
  res: ToolpathResult,
  layerHeight: number,
  uvPerMm = 0.2,
  colors?: Float32Array,
): BeadMesh {
  const a: BeadArrays = res.bead ?? buildBeadArrays(res, layerHeight, uvPerMm);
  const n = res.count;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(a.pos, 3));
  geometry.setAttribute('normal', new BufferAttribute(a.nor, 3));
  geometry.setAttribute('uv', new BufferAttribute(a.uv, 2));
  if (colors) {
    const col = new Float32Array(n * RING * 3);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < RING; k++) col.set(colors.subarray(3 * i, 3 * i + 3), (i * RING + k) * 3);
    geometry.setAttribute('color', new BufferAttribute(col, 3));
  }
  geometry.setIndex(new BufferAttribute(a.idx, 1));
  geometry.computeBoundingSphere();
  const { cum } = a;
  return {
    geometry,
    indexCountForPoints: (points) => cum[Math.min(n, Math.max(1, points))],
  };
}
