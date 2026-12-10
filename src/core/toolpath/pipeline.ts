import { programFor } from '../textures/program';
import { FEATURE_WALL, type SliceSettings, type ToolpathResult } from '../types';
import type { Pt } from './infill';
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
    s.ohReduce,
    s.ohAngle,
    s.ohStrength,
    s.ohSmooth,
    s.ohInward,
  ]);

/** Points of the first wall loop (one layer) of a wall built on its own. */
function firstLoop(wall: PathBuilder, h: number): Pt[] | undefined {
  const n = wall.count;
  if (n < 3) return undefined;
  const z0 = wall.xyz[2];
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (wall.xyz[3 * i + 2] > z0 + h * 0.999) break;
    const x = wall.xyz[3 * i];
    const y = wall.xyz[3 * i + 1];
    const last = out[out.length - 1];
    // blobs stand still: one point each
    if (!last || Math.hypot(x - last[0], y - last[1]) > 1e-4) out.push([x, y]);
  }
  return out.length >= 3 ? out : undefined;
}

/** A short fingerprint of the floor outline (it changes only when the bottom texture does). */
function outlineKey(o: Pt[] | undefined): string {
  if (!o) return '';
  let h = 2166136261;
  for (const [x, y] of o) {
    h = Math.imul(h ^ Math.round(x * 1000), 16777619);
    h = Math.imul(h ^ Math.round(y * 1000), 16777619);
  }
  return `|${o.length}:${h >>> 0}`;
}

/** Everything but the textures (the floor never carries them; its outline is keyed apart). */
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
  if (s.mode === 'normal' || s.topCurves === 'follow') {
    const where = s.mode === 'normal' ? 'in Standard layers mode' : 'with “Follow the top”';
    if (programFor(s).staged)
      set.warnings.push(`The “Reduce overhangs” texture has no effect ${where}.`);
    if (s.ohReduce && s.mode === 'normal')
      set.warnings.push('“Reduce overhangs” of the model has no effect in Standard layers mode.');
  }

  // Spiral / layered / follow walls are built first: the floor then fills the first wall layer
  // as it is printed, textures and all (a displaced wall still stands on floor). Solid walls
  // route their own moves from the floor's end, so they come after the floor as before.
  const solid = s.mode === 'normal';
  let wall: PathBuilder | null = null;
  let outline: Pt[] | undefined;
  if (!solid) {
    wall = new PathBuilder(s, Math.ceil(set.N * (set.layers + 2) * 1.3));
    if (s.topCurves === 'follow')
      for (const w of addVariableWall(wall, set, s, pos)) set.warnings.push(w);
    else addWall(wall, set, s);
    // only when a texture moves the wall (blobs and flow leave it where it is)
    const moves = programFor(s).moves;
    if (moves) outline = firstLoop(wall, s.layerHeight);
  }

  let path: PathBuilder;
  const fk = cache ? floorKey(s) + outlineKey(outline) : '';
  const wallWarnings = set.warnings.slice(base.warnings.length);
  if (cache?.floor && cache.floorKey === fk) {
    path = cache.floor.path.clone(s);
    set.warnings = [...cache.floor.warnings, ...wallWarnings];
  } else {
    path = new PathBuilder(s, Math.ceil(set.N * (set.layers + 4) * 1.3));
    set.warnings = [...base.warnings];
    // Standard layers print their floor layers themselves (every curve of the layer, holes open)
    if (!solid) {
      addFloor(path, set, s, outline);
      if (s.pauseAfterFloor && floorLayerCount(s) > 0) path.pauseAt = path.count;
    }
    const floorWarnings = [...set.warnings];
    set.warnings = [...floorWarnings, ...wallWarnings];
    if (cache) {
      cache.floor = { path: path.clone(), warnings: floorWarnings };
      cache.floorKey = fk;
    }
  }

  if (solid) addNormalWall(path, set, s);
  else if (wall) path.append(wall, FEATURE_WALL);

  // solid top layers printed above the model (Standard layers, closed curves)
  const topAbove =
    solid && s.topAbove && s.topCurves !== 'open' ? Math.max(0, Math.round(s.topLayers)) : 0;
  const layers = set.layers + floorBelowLayers(s) + topAbove;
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
