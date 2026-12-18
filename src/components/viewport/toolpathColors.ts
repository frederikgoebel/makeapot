import { Color } from 'three';
import {
  FEATURE_FLOOR,
  FEATURE_INFILL,
  FEATURE_TOP,
  FEATURE_WALL,
  isMove,
  type ToolpathResult,
} from '../../core/types';
import type { ColorMode } from '../../store/uiStore';

const c = (hex: string) => new Color(hex);

/*
 * All colour modes are built on the app's slate blue (--accent #7896a6): the measured values run
 * from a deep slate to a pale blue-white, so nothing but the overhang warning is red.
 */
const DEEP = '#3f5d6d';
const PALE = '#dce8ee';
const HEIGHT_LOW = c(DEEP);
const HEIGHT_HIGH = c(PALE);
const SPEED_SLOW = c(DEEP);
const SPEED_FAST = c(PALE);
const WIDTH_THIN = c(DEEP);
const WIDTH_WIDE = c(PALE);
const THICK_THIN = c(DEEP);
const THICK_THICK = c(PALE);
// features: the wall (most of the path) in the accent, the rest lighter or deeper
const FLOOR = c('#45677a');
const WALL = c('#7896a6');
const TOP = c('#e6eef2');
const FILL = c('#a9c2cf');
const TRAVEL = c('#6b6b71');
// overhang: blue while fine; from 60 % of the limit it blends towards a pastel red, and past the
// limit it jumps to a saturated red (the limit is a threshold, so the step there is kept hard)
const OH_OK = c('#7896a6');
const OH_WARN = c('#d9a3a1');
const OH_BAD = c('#e5484d');
/** share of the limit where the blend starts */
const OH_FROM = 0.6;

/**
 * With the weight above: wet clay low in the print carries all the clay above it, so it can lean
 * out less. The allowed angle falls linearly from the full limit (nothing above) to
 * (1 - LOAD_DROP) of it under LOAD_REF mm or more of clay.
 */
export const LOAD_REF = 150;
export const LOAD_DROP = 0.4;
export const overhangLimitAt = (limit: number, z: number, top: number, load: boolean): number =>
  load ? limit * (1 - LOAD_DROP * Math.min(1, Math.max(0, top - z) / LOAD_REF)) : limit;

/** Linear RGB colour for every point of the path (3 floats per point). */
export function pointColors(
  res: ToolpathResult,
  mode: ColorMode,
  layerHeight: number,
  overhangLimit: number,
  /** count the weight of the clay above (overhang mode) */
  ohLoad = false,
): Float32Array {
  const n = res.count;
  const out = new Float32Array(n * 3);
  const tmp = new Color();

  let sMin = Infinity;
  let sMax = -Infinity;
  let wMin = Infinity;
  let wMax = -Infinity;
  let tMin = Infinity;
  let tMax = -Infinity;
  for (let i = 1; i < n; i++) {
    if (isMove(res.feature[i])) continue; // moves are grey and don't set the scale
    tMin = Math.min(tMin, res.thick[i]);
    tMax = Math.max(tMax, res.thick[i]);
    sMin = Math.min(sMin, res.speed[i]);
    sMax = Math.max(sMax, res.speed[i]);
    wMin = Math.min(wMin, res.width[i]);
    wMax = Math.max(wMax, res.width[i]);
  }
  const norm = (v: number, lo: number, hi: number) => (hi - lo < 1e-6 ? 0.5 : (v - lo) / (hi - lo));
  const zMax = res.stats.heightMm || 1;

  for (let i = 0; i < n; i++) {
    // moves without clay (travel, seam blend, across cutouts): the travel colour in every mode
    if (isMove(res.feature[i])) {
      out[3 * i] = TRAVEL.r;
      out[3 * i + 1] = TRAVEL.g;
      out[3 * i + 2] = TRAVEL.b;
      continue;
    }
    switch (mode) {
      case 'height': {
        tmp.lerpColors(HEIGHT_LOW, HEIGHT_HIGH, res.xyz[3 * i + 2] / zMax);
        // alternate layers slightly so individual layer lines stay readable
        tmp.multiplyScalar(Math.floor(res.xyz[3 * i + 2] / layerHeight + 1e-6) % 2 ? 0.86 : 1);
        break;
      }
      case 'feature': {
        const f = res.feature[i];
        tmp.copy(
          f === FLOOR_ID
            ? FLOOR
            : f === WALL_ID
              ? WALL
              : f === TOP_ID
                ? TOP
                : f === FEATURE_INFILL
                  ? FILL
                  : TRAVEL,
        );
        break;
      }
      case 'overhang': {
        const r =
          res.overhang[i] / overhangLimitAt(overhangLimit, res.xyz[3 * i + 2], zMax, ohLoad);
        if (r >= 1) tmp.copy(OH_BAD);
        else if (r <= OH_FROM) tmp.copy(OH_OK);
        else tmp.lerpColors(OH_OK, OH_WARN, (r - OH_FROM) / (1 - OH_FROM));
        break;
      }
      case 'speed':
        tmp.lerpColors(SPEED_SLOW, SPEED_FAST, norm(res.speed[i], sMin, sMax));
        break;
      case 'width':
        tmp.lerpColors(WIDTH_THIN, WIDTH_WIDE, norm(res.width[i], wMin, wMax));
        break;
      case 'thickness':
        tmp.lerpColors(THICK_THIN, THICK_THICK, norm(res.thick[i], tMin, tMax));
        break;
    }
    out[3 * i] = tmp.r;
    out[3 * i + 1] = tmp.g;
    out[3 * i + 2] = tmp.b;
  }
  return out;
}

const FLOOR_ID = FEATURE_FLOOR;
const WALL_ID = FEATURE_WALL;
const TOP_ID = FEATURE_TOP;

/** Range of a value over the printed points (moves without clay are left out). */
const range = (res: ToolpathResult, a: ArrayLike<number>) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < res.count; i++) {
    if (isMove(res.feature[i])) continue;
    lo = Math.min(lo, a[i]);
    hi = Math.max(hi, a[i]);
  }
  return [lo, hi] as const;
};

/** Layer thickness range (mm) of the printed path. */
export const thicknessRange = (res: ToolpathResult) => range(res, res.thick);

/** Colour modes for the layer view: always all of them, so the buttons don't come and go. */
export function colorModesFor(_res: ToolpathResult): ColorMode[] {
  return ['height', 'feature', 'overhang', 'speed', 'width', 'thickness'];
}

/** What the current colour mode means, for the legend under the view options. */
export type Legend =
  | { kind: 'gradient'; from: string; to: string; lo: string; hi: string }
  | { kind: 'swatches'; items: { color: string; label: string }[] };

const hex = (col: Color) => `#${col.getHexString()}`;

/** A gradient from the lowest to the highest value, or one swatch when it is the same everywhere. */
function scaleLegend(
  a: number,
  b: number,
  from: Color,
  to: Color,
  label: (v: number) => string,
): Legend {
  if (b - a < 1e-6) {
    return {
      kind: 'swatches',
      items: [{ color: hex(from.clone().lerp(to, 0.5)), label: `${label(a)} everywhere` }],
    };
  }
  return { kind: 'gradient', from: hex(from), to: hex(to), lo: label(a), hi: label(b) };
}

export function legendFor(
  res: ToolpathResult,
  mode: ColorMode,
  overhangLimit: number,
  ohLoad = false,
): Legend {
  const fmt = (v: number, d = 0) => v.toFixed(d);
  switch (mode) {
    case 'height':
      return {
        kind: 'gradient',
        from: hex(HEIGHT_LOW),
        to: hex(HEIGHT_HIGH),
        lo: '0 mm',
        hi: `${fmt(res.stats.heightMm)} mm`,
      };
    case 'feature': {
      const has = new Set(res.feature);
      const items = [
        [FEATURE_FLOOR, FLOOR, 'Floor'],
        [FEATURE_WALL, WALL, 'Wall'],
        [FEATURE_TOP, TOP, 'Top'],
        [FEATURE_INFILL, FILL, 'Infill'],
        [0, TRAVEL, 'Travel'],
      ] as const;
      return {
        kind: 'swatches',
        items: items
          .filter(([f]) => has.has(f))
          .map(([, col, label]) => ({ color: hex(col), label })),
      };
    }
    case 'overhang':
      if (ohLoad) {
        const low = overhangLimitAt(overhangLimit, 0, res.stats.heightMm, true);
        return {
          kind: 'swatches',
          items: [
            { color: hex(OH_OK), label: 'well within the limit' },
            {
              color: `linear-gradient(90deg, ${hex(OH_OK)}, ${hex(OH_WARN)})`,
              label: 'closer to the limit = redder',
            },
            {
              color: hex(OH_BAD),
              label: `over the limit: ${fmt(overhangLimit)}° at the top, ${fmt(low)}° at the bottom`,
            },
          ],
        };
      }
      return {
        kind: 'swatches',
        items: [
          { color: hex(OH_OK), label: `under ${fmt(overhangLimit * OH_FROM)}°` },
          {
            color: `linear-gradient(90deg, ${hex(OH_OK)}, ${hex(OH_WARN)})`,
            label: `${fmt(overhangLimit * OH_FROM)}–${fmt(overhangLimit)}° (closer to the limit = redder)`,
          },
          { color: hex(OH_BAD), label: `over ${fmt(overhangLimit)}°` },
        ],
      };
    case 'speed': {
      const [a, b] = range(res, res.speed);
      return scaleLegend(a, b, SPEED_SLOW, SPEED_FAST, (v) => `${fmt(v, 0)} mm/s`);
    }
    case 'width': {
      const [a, b] = range(res, res.width);
      return scaleLegend(a, b, WIDTH_THIN, WIDTH_WIDE, (v) => `${fmt(v, 1)} mm`);
    }
    case 'thickness': {
      const [a, b] = thicknessRange(res);
      return scaleLegend(a, b, THICK_THIN, THICK_THICK, (v) => `${fmt(v, 2)} mm`);
    }
  }
}
