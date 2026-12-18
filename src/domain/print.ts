import { GRID_DEFAULTS } from '../core/textures/grid';
import { DEFAULT_PATTERN } from '../core/textures/noise';
import type { CurvePoint } from '../core/textures/curve';
import type {
  FloorPattern,
  InfillPattern,
  PrintMode,
  TopCurves,
  TextureLayer,
  TextureType,
  GridShape,
} from '../core/types';

/** Settings that belong to one print rather than to a machine, nozzle or clay. */
export interface PrintSettings {
  scalePct: number;
  /** changing the scale scales the textures' sizes with it (depth, wavelength, picture size ...) */
  scaleTextures: boolean;
  rotX: number;
  rotY: number;
  rotZ: number;
  mode: PrintMode;
  seamAngle: number;
  topFinish: boolean;
  /** across a cutout the nozzle follows the wall without clay: raised by the Z hop when on */
  gapHop: boolean;
  topCurves: TopCurves;
  /** degrees from vertical below which a face counts as top surface */
  topAngle: number;
  /** Standard layers: wall loops, infill share in % (0 = none), pattern, angle, solid layers at the top */
  wallCount: number;
  infillDensity: number;
  infillPattern: InfillPattern;
  infillZigzagWidth: number;
  infillAngle: number;
  /** Standard layers: solid top layers (count, fill pattern, line angle, spacing % of the width, printed above the model instead of in its last layers) */
  topLayers: number;
  topPattern: FloorPattern;
  topLineAngle: number;
  topSpacingPct: number;
  topAbove: boolean;
  /** Standard layers: after a closed loop, go over its start again without clay while rising (mm along the loop, 0 = off; mm up) */
  seamBlend: number;
  seamBlendLift: number;
  /** mm the nozzle rises on travel moves */
  floorLayers: number;
  floorSpacingPct: number;
  floorPattern: FloorPattern;
  floorAngle: number;
  floorBelow: boolean;
  pauseAfterFloor: boolean;
  /** seconds */
  pauseSeconds: number;
  /** mm the nozzle lifts during the pause */
  pauseLift: number;
  /** how fast the nozzle moves up and back for the pause, mm/s */
  pauseLiftSpeed: number;
  textureFadeIn: number;
  /** distance between the points of the printed path, mm */
  segLen: number;
  /** reduce the model's overhangs before the textures (see SliceSettings) */
  ohReduce: boolean;
  ohAngle: number;
  ohStrength: number;
  ohSmooth: number;
  ohInward: boolean;
}

export const DEFAULT_PRINT: PrintSettings = {
  scalePct: 100,
  scaleTextures: true,
  rotX: 0,
  rotY: 0,
  rotZ: 0,
  mode: 'spiral',
  seamAngle: 0,
  topFinish: true,
  gapHop: false,
  topCurves: 'closed',
  topAngle: 35,
  wallCount: 1,
  infillDensity: 0,
  infillPattern: 'lines',
  infillZigzagWidth: 15,
  infillAngle: 45,
  topLayers: 0,
  topPattern: 'lines',
  topLineAngle: 45,
  topSpacingPct: 100,
  topAbove: false,
  seamBlend: 0,
  seamBlendLift: 2,
  floorLayers: 2,
  floorSpacingPct: 140,
  floorPattern: 'spiral',
  floorAngle: 45,
  floorBelow: false,
  pauseAfterFloor: true,
  pauseSeconds: 20,
  pauseLift: 300,
  pauseLiftSpeed: 80,
  textureFadeIn: 0,
  segLen: 1,
  ohReduce: false,
  ohAngle: 35,
  ohStrength: 100,
  ohSmooth: 20,
  ohInward: true,
};

/** Print settings from storage or a file: known keys only, missing ones at their defaults. */
export function cleanPrint(raw: unknown): PrintSettings {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_PRINT };
  for (const [k, def] of Object.entries(DEFAULT_PRINT)) {
    if (typeof src[k] === typeof def) out[k] = src[k];
  }
  // older projects: "solid top layers" (only with infill) became the top layers
  if (
    src.topLayers === undefined &&
    typeof src.solidTop === 'number' &&
    Number(src.infillDensity) > 0
  )
    out.topLayers = src.solidTop;
  return out as unknown as PrintSettings;
}

export const uid = (): string => Math.random().toString(36).slice(2, 10);

export const TEXTURE_NAMES: Record<TextureType, string> = {
  fuzzy: 'Fuzzy skin',
  wave: 'Waves',
  zigzag: 'Zigzag',
  ribs: 'Ribs / fluting',
  twist: 'Twist',
  blobs: 'Clay blobs',
  ledge: 'Outdents',
  sling: 'Slings',
  flow: 'Flow',
  offset: 'Offset',
  reduce: 'Reduce overhangs',
  group: 'Group',
  cutout: 'Cutouts',
};

/** Outdent presets: out layer by layer, then back in slowly or in one go (bridging the gap). */
export const CLOSE_SLOWLY: CurvePoint[] = [
  [0, 0],
  [0.5, 1],
  [1, 0],
];
export const BRIDGE_BACK: CurvePoint[] = [
  [0, 0],
  [0.96, 1],
  [1, 0],
];
/** Outdent that goes out and stays out until the end of the range. */
export const STAY_OPEN: CurvePoint[] = [
  [0, 0],
  [0.6, 1],
  [1, 1],
];
export const ALL_AROUND: CurvePoint[] = [
  [0, 1],
  [1, 1],
];
export const ONE_SIDE: CurvePoint[] = [
  [0, 0],
  [0.35, 0],
  [0.5, 1],
  [0.65, 0],
  [1, 0],
];

export function newTexture(type: TextureType): TextureLayer {
  const base: TextureLayer = {
    id: uid(),
    type,
    enabled: true,
    amplitude: 1,
    count: 8,
    wavelength: 0,
    seed: 1,
    from: 0,
    to: 100,
    solidFrom: 0,
    solid: 100,
    blend: 'add',
    width: 60,
  };
  switch (type) {
    case 'fuzzy':
      return { ...base, amplitude: 0.6, wavelength: 2, count: 0 };
    case 'wave':
      return { ...base, amplitude: 1.5, count: 6, wavelength: 30 };
    case 'zigzag':
      return { ...base, amplitude: 1.5, count: 10 };
    case 'ribs':
      return { ...base, amplitude: 1, count: 24 };
    case 'twist':
      return { ...base, amplitude: 90, count: 0 };
    case 'offset':
      return { ...base, amplitude: 2, pattern: { ...DEFAULT_PATTERN } };
    case 'blobs':
      return { ...base, amplitude: 1.5, count: 12, wavelength: 8, lift: 0 };
    case 'ledge':
      return {
        ...base,
        amplitude: 6,
        count: 1,
        from: 40,
        to: 60,
        solidFrom: 40,
        solid: 60,
        wavelength: 12,
        rotStep: 0,
        curveV: [...CLOSE_SLOWLY],
        curveA: [...ALL_AROUND],
      };
    case 'flow':
      return { ...base, amplitude: 40, count: 0, wavelength: 0 };
    case 'reduce':
      return { ...base, amplitude: 100, count: 0, ohAngle: 35, ohSmooth: 20, ohInward: true };
    case 'cutout':
      // a grid of round holes to start from; the mask decides what is cut out
      return {
        ...base,
        amplitude: 0,
        count: 0,
        from: 10,
        solidFrom: 10,
        solid: 90,
        to: 90,
        maskPattern: { ...DEFAULT_PATTERN, kind: 'grid', softness: 0, ...GRID_DEFAULTS },
      };
    case 'group':
      return { ...base, name: 'Group', amplitude: 0, count: 0 };
    case 'sling':
      return {
        ...base,
        amplitude: 15,
        count: 6,
        wavelength: 20,
        width: 10,
        layersDown: 1,
        rotStep: 15,
      };
  }
}

/**
 * A 1.4.0 Grid texture (its grid settings on the texture itself) as a cutout with a Grid mask
 * pattern; every other texture as it is.
 */
export function migrateGridTexture(t: TextureLayer): TextureLayer {
  const o = t as TextureLayer & {
    gridShape?: GridShape;
    gridSpacingU?: number;
    gridSpacingV?: number;
    gridSize?: number;
    gridShiftRow?: number;
    gridShiftCol?: number;
  };
  if (t.type !== 'cutout' || o.gridShape === undefined) return t;
  const size = o.gridSize ?? GRID_DEFAULTS.gridW;
  const { gridShape, gridSpacingU, gridSpacingV, gridSize, gridShiftRow, gridShiftCol, ...rest } =
    o;
  void gridSize;
  return {
    ...rest,
    maskPattern: {
      ...DEFAULT_PATTERN,
      kind: 'grid',
      softness: 0,
      gridShape: gridShape === 'painted' ? 'circles' : gridShape,
      gridW: size,
      gridH: size,
      gridSpaceU: Math.max(0, (gridSpacingU ?? 30) - size),
      gridSpaceV: Math.max(0, (gridSpacingV ?? 30) - size),
      gridShiftRow: gridShiftRow ?? 0,
      gridShiftCol: gridShiftCol ?? 0,
    },
  };
}
