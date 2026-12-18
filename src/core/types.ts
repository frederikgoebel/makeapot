import type { ImagePlacement } from './textures/placement';
import type { BeadArrays } from './beadArrays';
/**
 * Framework-free types shared by the slicing core, the worker and the UI.
 * Nothing in `src/core` may import from React, three.js or the stores.
 */

import type { CurvePoint } from './textures/curve';

export type TextureType =
  | 'fuzzy'
  | 'wave'
  | 'zigzag'
  | 'ribs'
  | 'twist'
  | 'blobs'
  | 'ledge'
  | 'sling'
  | 'flow'
  | 'offset'
  | 'reduce'
  /** cuts holes through the wall where its masks apply */
  | 'cutout'
  /** a group of textures: its contents combine as a stack, then blend in with its own masks */
  | 'group';

/** How a texture layer combines with the layers before it. */
/**
 * clip: only where the layer above applies (like a clipping mask), added;
 * clipOut: only where the layer above does not apply
 */
export type BlendMode = 'add' | 'max' | 'replace' | 'clip' | 'clipOut';

/**
 * Painted texture influence in "unwrapped" model space:
 * x = angle around the vertical axis (0..width), y = height (0..height), values 0..255.
 */
export interface Mask {
  width: number;
  height: number;
  /** painted masks on the surface: voxel layers (a 3D box around the model, see paint.ts) */
  depth?: number;
  /** a Grid mask pattern's painted shape (read through the grid, see grid.ts) */
  tiles?: [number, number];
  data: Uint8Array;
}

export interface TextureLayer {
  id: string;
  type: TextureType;
  enabled: boolean;
  /** the group this texture (or group) is in; none = the top of the stack (see tree.ts) */
  parent?: string;
  /** a group's name */
  name?: string;
  /** mm of radial offset (twist: total degrees; blobs: seconds of standing still per blob; flow: % more or less clay) */
  amplitude: number;
  /** repeats around the circumference (wave, zigzag, ribs, blobs) */
  count: number;
  /** vertical wavelength in mm (wave, zigzag; 0 = none). Fuzzy: feature size. Blobs: row spacing */
  wavelength: number;
  seed: number;
  /** height range the texture applies to, % of model height */
  from: number;
  to: number;
  /** height (% of model) where the texture reaches full strength (it fades in from `from`) */
  solidFrom: number;
  /** height (% of model) up to which the texture is at full strength; it fades out from here to `to` */
  solid: number;
  /** add: sum with earlier layers; max: the higher of the two wins; replace: overrides them */
  blend: BlendMode;
  /** sling: width of a droop along the wall, mm */
  width: number;
  /** noise / stripes / image limiting where the texture applies (together with the painted mask) */
  maskPattern?: MaskPattern | null;
  /** the picture for a maskPattern of kind image (attached from the image store) */
  maskImage?: Mask | null;
  /** offset: the pattern (as for masks) that pushes the wall out (or in, negative strength) */
  pattern?: MaskPattern | null;
  /** runtime only: the offset pattern's picture (image store `<id>~pat`) */
  patternImage?: Mask | null;
  /** outdent: how far out it goes over the texture's height range (x = height, y = outdent) */
  curveV?: CurvePoint[];
  /** outdent: strength around the object (x = angle 0..1 from +X, y = outdent) */
  curveA?: CurvePoint[];
  /** outdent / sling: degrees each repeat (outdent) or row (sling) is rotated further around */
  rotStep?: number;
  /** sling: how many consecutive layers droop */
  layersDown?: number;
  /** blobs: mm the nozzle rises while it extrudes a blob (0 = stands still) */
  lift?: number;
  /** reduce overhangs: steepest allowed lean, degrees (strength in `amplitude`, %) */
  ohAngle?: number;
  /** reduce overhangs: width along the wall a correction is spread over, mm */
  ohSmooth?: number;
  /** reduce overhangs: also limit leaning inwards */
  ohInward?: boolean;
  /**
   * only where the mask is painted (true) or everywhere in the height range (false); left out
   * (older saves) = painted only when a mask was painted
   */
  paintOnly?: boolean;
  /** painted influence; null/undefined = everywhere. Lives in the mask store, not persisted. */
  mask?: Mask | null;
  /** a Grid mask pattern's painted shape (resolved from the mask store, like the pictures) */
  maskShape?: Mask | null;
  patternShape?: Mask | null;
}

export type GridShape = 'circles' | 'squares' | 'triangles' | 'painted';

/** spiral: one continuous vase spiral; layered: closed rings; normal: every curve of every layer, with travel moves and retraction */
export type PrintMode = 'spiral' | 'layered' | 'normal';

/** Where the top surface is not flat: close each layer's curve across the cut, or keep open lines */
export type PatternKind =
  /** 1 everywhere: an Offset texture's base, limited by painting (as a mask it is the same as none) */
  | 'everywhere'
  | 'simplex'
  | 'billow'
  | 'ridged'
  | 'cells'
  | 'cracks'
  | 'stripes'
  | 'checker'
  | 'gradient'
  | 'curvature'
  | 'image'
  /** shapes (or a painted shape) in rows and columns, see grid.ts */
  | 'grid'
  /** 1.3.0 shape grids (tilesU, tilesV): replaced by 'grid' */
  | 'squares'
  | 'circles'
  | 'triangles';

/** A procedural or image pattern that limits where a texture applies (multiplied with the painted mask). */
/** A stop of a gradient: position along it and the mask strength there, both 0..1. */
export interface GradientStop {
  at: number;
  value: number;
}

export interface MaskPattern {
  kind: PatternKind;
  /** feature size on the surface, mm */
  scale: number;
  /** noise: layers of detail (1..6) */
  detail: number;
  /** stretch of the pattern in height (1 = same as around) */
  stretch: number;
  /** how much the pattern is bent by a second noise, % */
  warp: number;
  /** stripes / checkerboard: direction, degrees */
  rotate: number;
  /** how much of the surface the pattern covers, % */
  coverage: number;
  /** soft edge, % */
  softness: number;
  seed: number;
  invert: boolean;
  /** curvature: where it applies (convex = outward corners, concave = inward corners) */
  curvature?: 'convex' | 'concave' | 'either';
  /** 1.3.0 shape grids: tiles around and up (image, old saves: repeats, replaced by `place`) */
  tilesU: number;
  tilesV: number;
  /** grid: shape, its size and the space around it (mm), every other row / column shifted (%) */
  gridShape?: GridShape;
  gridW?: number;
  gridH?: number;
  gridSpaceU?: number;
  gridSpaceV?: number;
  gridShiftRow?: number;
  gridShiftCol?: number;
  /** grid: the whole grid moved around (mm at the model's widest) and up (mm) */
  gridOffsetU?: number;
  gridOffsetV?: number;
  /** image: where the picture sits on the wall */
  place?: ImagePlacement;
  /**
   * gradient: the strength along it, straight between the stops (2..MAX_STOPS); without them
   * (older saves) coverage and soft edge set it
   */
  stops?: GradientStop[];
}

export type InfillPattern = 'lines' | 'grid' | 'triangles' | 'gyroid' | 'zigzag';

export type TopCurves = 'closed' | 'open' | 'follow';

/** Everything the pipeline needs, flattened from printer + nozzle + clay profiles + print settings. */
export interface SliceSettings {
  // printer
  bedShape: 'round' | 'rect';
  /** round bed */
  buildDiameter: number;
  /** rectangular bed: X and Y size */
  buildWidth: number;
  buildDepth: number;
  /** G-code X0 Y0 is the front-left corner (rectangular bed): coordinates are shifted by half the bed */
  originCorner: boolean;
  buildHeight: number;
  travelSpeed: number; // mm/s
  /** 0..1: how strongly bead width follows 1/speed (0 = ideal E-driven, 1 = pressure-fed) */
  flowFollowsSpeed: number;
  eDia: number; // mm, "filament" diameter that converts volume to E units
  primeE: number;
  startDwell: number; // ms
  tankCm3: number;
  startGcode: string;
  endGcode: string;
  // nozzle
  nozzle: number;
  layerHeight: number;
  /**
   * Volume of clay leaving the nozzle at the print speed, mm³/s (nozzle profile rate x clay flow
   * factor). The bead width is not an input: it follows from this, the speed and the layer height.
   */
  extrusionRate: number;
  // clay
  printSpeed: number; // mm/s
  minLayerTime: number; // s
  density: number; // g/cm3
  waterPct: number;
  overhangMax: number; // deg from vertical
  // print
  mode: PrintMode;
  /** internal: fixed sampling distance in mm for small previews; normally derived from the textures */
  sampleMm?: number;
  seamAngle: number;
  topFinish: boolean;
  /** across a cutout the nozzle follows the wall without clay: raised by the Z hop when on */
  gapHop: boolean;
  /** objects whose top is not flat: closed curves (as sliced) or open lines on the outside */
  topCurves: TopCurves;
  /** faces whose normal is within this many degrees of vertical count as top surface (open lines) */
  topAngle: number;
  /** mm of extruder (E) pulled back before a travel move; 0 = no retraction */
  /** Standard layers: number of wall loops, infill share (0 = none), pattern, angle, solid top layers */
  wallCount: number;
  infillDensity: number;
  infillPattern: InfillPattern;
  /** zigzag infill: distance from the walls to the second wall the zigzag runs to (mm) */
  infillZigzagWidth: number;
  infillAngle: number;
  /** Standard layers: solid top layers (count, fill pattern, line angle, spacing % of the width, printed above the model instead of in its last layers) */
  topLayers: number;
  topPattern: FloorPattern;
  topLineAngle: number;
  topSpacingPct: number;
  topAbove: boolean;
  /** Standard layers: after a closed loop, go over its start again without clay while rising (mm along the loop, 0 = off; mm up), before retracting */
  seamBlend: number;
  seamBlendLift: number;
  retractDistance: number;
  /** mm/s */
  retractSpeed: number;
  /** mm the nozzle rises during a travel move */
  zHop: number;
  floorLayers: number;
  floorSpacingPct: number;
  floorPattern: FloorPattern;
  /** print the floor underneath the model instead of replacing its first layers */
  floorBelow: boolean;
  /** stop after the floor: lift the nozzle, wait, come back */
  pauseAfterFloor: boolean;
  pauseSeconds: number;
  /** how far the nozzle lifts during the pause, mm */
  pauseLift: number;
  /** mm/s for the lift and the way back (the last 5 mm down are slow) */
  pauseLiftSpeed: number;
  /** direction of the first line layer for the line / grid patterns, degrees */
  floorAngle: number;
  textureFadeIn: number;
  /** distance between the points of the path, mm */
  segLen: number;
  /** reduce the model's own overhangs (before the textures): on/off, angle, strength 0..100 %, spread width mm, also inwards */
  ohReduce: boolean;
  ohAngle: number;
  ohStrength: number;
  ohSmooth: number;
  ohInward: boolean;
  textures: TextureLayer[];
}

export interface MeshTransform {
  scalePct: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  shrinkagePct: number;
}

export type FloorPattern = 'spiral' | 'insets' | 'lines' | 'grid';

export const FEATURE_TRAVEL = 0;
export const FEATURE_FLOOR = 1;
export const FEATURE_WALL = 2;
export const FEATURE_TOP = 3;
export const FEATURE_INFILL = 4;
/** going over the start of a closed loop again without clay, rising (seam blend) */
export const FEATURE_WIPE = 5;
/** following the wall across a cutout without clay */
export const FEATURE_GAP = 6;
/** moves that put down no clay: travel, the seam blend and cutouts */
export const isMove = (f: number): boolean =>
  f === FEATURE_TRAVEL || f === FEATURE_WIPE || f === FEATURE_GAP;

export interface ToolpathStats {
  lengthMm: number;
  timeS: number;
  volumeCm3: number;
  wetG: number;
  firedG: number;
  layers: number;
  heightMm: number;
  maxRadiusMm: number;
  maxOverhangDeg: number;
  maxOverhangZ: number;
  overhangPct: number;
  refillZ: number[];
  /** estimated bead width over all printed points, mm */
  widthMin: number;
  widthMax: number;
  widthAvg: number;
  sliceMs: number;
}

export interface ToolpathResult {
  count: number;
  /** x,y,z per point, bed coordinates, origin at the bed centre */
  xyz: Float32Array;
  feature: Uint8Array;
  /** mm/s of the move arriving at each point */
  speed: Float32Array;
  /** estimated bead width in mm of the move arriving at each point */
  width: Float32Array;
  /** overhang angle in degrees from vertical (single-bead walls: leaning out or in) */
  overhang: Float32Array;
  /** seconds the nozzle stands still extruding at each point (blobs), 0 = moving */
  dwell: Float32Array;
  /** mm the nozzle rises while standing still at a dwell point */
  lift: Float32Array;
  /** layer thickness in mm at each point (varies around the object with 'follow the top') */
  thick: Float32Array;
  /** extrusion multiplier at each point (1 = normal; the 'flow' texture changes it) */
  flow: Float32Array;
  /** index of the point the pause after the floor comes before, -1 = no pause */
  pauseAt: number;
  /** the swept bead for the clay preview, when the worker was asked to build it */
  bead?: BeadArrays;
  stats: ToolpathStats;
  warnings: string[];
}
