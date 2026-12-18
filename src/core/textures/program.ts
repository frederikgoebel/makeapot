import {
  blobLift,
  dwellSeconds,
  flowFactor,
  hasCutout,
  hasFlow,
  isCut,
  hasReducer,
  needsCurvature,
  radialOffset,
  resetTextureCache,
  ringOffsets,
  twistAngle,
  type ReduceState,
  type TexCtx,
} from './textures';
import type { SliceSettings, TextureLayer } from '../types';
import { activeLayers, isGroup } from './tree';

/**
 * Everything the wall builders ask of the textures (made from the layer stack, the functions in
 * textures.ts).
 */
export interface TextureProgram {
  /** anything at all to do */
  readonly active: boolean;
  /** the wall is moved (not only blobs or flow): the floor follows the first wall loop */
  readonly moves: boolean;
  /** "Reduce overhangs" is in it: the wall is worked out ring by ring (ring) */
  readonly staged: boolean;
  /** the contour's curvature is needed (TexCtx.curv) */
  readonly curved: boolean;
  /** the extrusion rate changes (flow) */
  readonly flows: boolean;
  /** cutouts are in it: ask `cut` for every wall point */
  readonly cuts: boolean;
  /** how far the nozzle rises while standing still for a blob, mm */
  readonly lift: number;
  /** forget what was cached for the last wall (call before each wall) */
  reset(): void;
  /** radial offset at a point, mm (along the outward normal) */
  offset(c: TexCtx): number;
  /** radial offsets of a whole ring (needed for "Reduce overhangs", see ringOffsets) */
  ring(
    ctx: TexCtx[],
    bx: Float64Array,
    by: Float64Array,
    nx: Float64Array,
    ny: Float64Array,
    state: ReduceState,
    step: number,
    dz: number,
  ): Float64Array;
  /** twist at a height, radians */
  twist(z: number, H: number): number;
  /** seconds to stand still at a point (blobs) */
  dwell(c: TexCtx, layerHeight: number, dt: number): number;
  /** extrusion multiplier at a point (1 = unchanged) */
  flow(c: TexCtx): number;
  /** this wall point is cut out (not printed) */
  cut(c: TexCtx): boolean;
}

/** The program of a plain layer stack. */
export function layersProgram(layers: TextureLayer[]): TextureProgram {
  return {
    active: layers.length > 0,
    moves: activeLayers(layers).some(
      (t) => !isGroup(t) && t.type !== 'blobs' && t.type !== 'flow' && t.type !== 'cutout',
    ),
    staged: hasReducer(layers),
    curved: needsCurvature(layers),
    flows: hasFlow(layers),
    cuts: hasCutout(layers),
    lift: blobLift(layers),
    reset: resetTextureCache,
    offset: (c) => (layers.length ? radialOffset(layers, c) : 0),
    ring: (ctx, bx, by, nx, ny, state, step, dz) =>
      ringOffsets(layers, ctx, bx, by, nx, ny, state, step, dz),
    twist: (z, H) => (layers.length ? twistAngle(layers, z, H) : 0),
    dwell: (c, lh, dt) => (layers.length ? dwellSeconds(layers, c, lh, dt) : 0),
    flow: (c) => (layers.length ? flowFactor(layers, c) : 1),
    cut: (c) => isCut(layers, c),
  };
}

/** The textures of these settings. */
export const programFor = (s: Pick<SliceSettings, 'textures'>): TextureProgram =>
  layersProgram(s.textures);
