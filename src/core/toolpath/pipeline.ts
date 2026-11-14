import type { SliceSettings, ToolpathResult } from '../types';
import { addFloor } from './floor';
import { PathBuilder } from './PathBuilder';
import { buildRings, floorBelowLayers, floorLayerCount, type RingSet } from './rings';
import { computeStats } from './stats';
import { verifyToolpath } from './verify';
import { addNormalWall } from './normal';
import { addVariableWall } from './variable';
import { addWall } from './wall';

/**
 * Work that does not depend on the textures, kept between slices of the same mesh: moving a
 * texture slider or painting a mask then only redoes the wall.
 */
export interface PipelineCache {
  mesh?: Float32Array;
  ringKey?: string;
  rings?: RingSet;
  floorKey?: string;
  floor?: { path: PathBuilder; warnings: string[] };
}

/** The settings the contours depend on. */
const ringKey = (s: SliceSettings) =>
  JSON.stringify([
    s.layerHeight,
    s.floorLayers,
    s.floorBelow,
    s.topCurves,
    s.topAngle,
    s.mode,
    s.seamAngle,
    s.segLen,
    s.sampleMm,
  ]);

/** Everything but the textures (the floor never carries them). */
const floorKey = (s: SliceSettings) => JSON.stringify({ ...s, textures: undefined });

/**
 * Mesh (print-size triangle soup, z up, bed centre at 0,0, bottom at z=0) -> toolpath.
 *
 *   slice -> outer contour per layer -> floor spiral -> wall spiral (+ textures)
 *   -> speeds / estimated bead widths -> statistics and sanity checks
 */
export function runPipeline(
  pos: Float32Array,
  s: SliceSettings,
  cache?: PipelineCache,
): ToolpathResult {
  const t0 = performance.now();
  if (cache && cache.mesh !== pos) {
    cache.mesh = pos;
    cache.rings = cache.floor = cache.ringKey = cache.floorKey = undefined;
  }

  let base: RingSet;
  const rk = cache ? ringKey(s) : '';
  if (cache?.rings && cache.ringKey === rk) base = cache.rings;
  else {
    base = buildRings(pos, s);
    if (cache) {
      cache.rings = base;
      cache.ringKey = rk;
      cache.floor = cache.floorKey = undefined;
    }
  }
  // the stages add warnings to the set: never into the cached one
  const set: RingSet = { ...base, warnings: [...base.warnings] };

  let path: PathBuilder;
  const fk = cache ? floorKey(s) : '';
  if (cache?.floor && cache.floorKey === fk) {
    path = cache.floor.path.clone(s);
    set.warnings = [...cache.floor.warnings];
  } else {
    path = new PathBuilder(s, Math.ceil(set.N * (set.layers + 4) * 1.3));
    addFloor(path, set, s);
    if (s.pauseAfterFloor && floorLayerCount(s) > 0) path.pauseAt = path.count;
    if (cache) {
      cache.floor = { path: path.clone(), warnings: [...set.warnings] };
      cache.floorKey = fk;
    }
  }

  if (s.mode === 'normal') addNormalWall(path, set, s);
  else if (s.topCurves === 'follow') set.warnings.push(...addVariableWall(path, set, s));
  else addWall(path, set, s);

  const layers = set.layers + floorBelowLayers(s);
  const pauseS = path.pauseAt > 0 ? s.pauseSeconds : 0;
  const { stats, warnings } = computeStats(path, s, layers, performance.now() - t0, pauseS);
  const n = path.count;
  const xyz = new Float32Array(path.xyz.subarray(0, 3 * n));
  const feature = path.feature.slice(0, n);
  return {
    count: n,
    xyz,
    feature,
    speed: new Float32Array(path.speed.subarray(0, n)),
    width: new Float32Array(path.width.subarray(0, n)),
    overhang: new Float32Array(path.overhang.subarray(0, n)),
    dwell: new Float32Array(path.dwell.subarray(0, n)),
    lift: new Float32Array(path.lift.subarray(0, n)),
    thick: new Float32Array(path.thick.subarray(0, n)),
    flow: new Float32Array(path.flow.subarray(0, n)),
    pauseAt: path.pauseAt,
    stats,
    warnings: [...set.warnings, ...warnings, ...verifyToolpath(xyz, s, feature)],
  };
}
