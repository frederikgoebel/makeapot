import { describe, expect, it } from 'vitest';
import { createShape, gridBox, gridParams, gridValue } from '../src/core/textures/grid';
import { DEFAULT_PATTERN } from '../src/core/textures/noise';
import { angleU } from '../src/core/textures/mask';
import { decodeMask, encodeMask, paintFrame, ShapeStroke } from '../src/core/textures/paint';
import { lathe } from '../src/core/samples';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_GAP, FEATURE_TRAVEL, FEATURE_WALL, type MaskPattern } from '../src/core/types';
import { buildGcode } from '../src/core/gcode/gcode';
import { migrateGridTexture, newTexture } from '../src/domain/print';
import { testSettings } from './helpers';

const can = lathe(() => 50, 80, 40, 96);
const ext = paintFrame(can).ext;

const grid = (o: Partial<MaskPattern> = {}): MaskPattern => ({
  ...DEFAULT_PATTERN,
  kind: 'grid',
  softness: 0,
  gridShape: 'circles',
  gridW: 10,
  gridH: 10,
  gridSpaceU: 20,
  gridSpaceV: 10,
  ...o,
});

/** travel moves in the middle of the wall's height (cutouts start and stop the wall there) */
const jumps = (r: ReturnType<typeof runPipeline>) => {
  const out: number[] = [];
  for (let i = 1; i < r.count; i++) {
    const z = r.xyz[3 * i + 2];
    if (z > 10 && z < 70 && r.feature[i] === FEATURE_TRAVEL && r.feature[i - 1] === FEATURE_WALL)
      out.push(i);
  }
  return out;
};

/** u (around, 0..1) of the point at angle a (rad) on the can */
const at = (a: number) => angleU(50 * Math.cos(a), 50 * Math.sin(a));

describe('grid mask pattern', () => {
  it('places shapes of the set size with the set space between them', () => {
    const p = grid();
    const g = gridParams(p, ext);
    expect(g.around).toBe(Math.round((2 * Math.PI * 50) / 30));
    expect(g.pitch).toBe(20);
    // a tile's centre: angle 0 is u 0.5, so with an even count a tile starts there
    const c = Math.PI / g.around;
    expect(gridValue(p, ext, at(c), 10)).toBe(1);
    expect(gridValue(p, ext, at(0), 10)).toBe(0); // in the space between two shapes
    expect(gridValue(p, ext, at(c), 16)).toBe(0); // above the circle (5 mm radius)
    expect(gridValue({ ...p, gridShape: 'squares' }, ext, at(c), 14.5)).toBe(1);
  });

  it('shifts every other row around and every other column up, within the columns', () => {
    const g = gridParams(grid({ gridShiftRow: 50 }), ext);
    const row0 = gridBox(g, 0.3, 10)[0];
    const row1 = gridBox(g, 0.3, 30)[0];
    // half a tile apart (in shape widths: the shape is a third of the tile)
    expect(Math.abs(Math.abs(row1 - row0) - 0.5 / g.fillU)).toBeLessThan(1e-9);
    const gc = gridParams(grid({ gridShiftCol: 25 }), ext);
    // with 10 around, the column just past angle 0 is odd (shifted up a quarter tile) and the
    // one before it even; both centred in their column around
    const a = Math.PI / gc.around;
    const odd = gridBox(gc, at(a), 10);
    const even = gridBox(gc, at(-a), 10);
    expect(odd[0]).toBeCloseTo(0);
    expect(even[0]).toBeCloseTo(0);
    expect((odd[1] - even[1]) * gc.fillV).toBeCloseTo(0.25);
  });

  it('moves the whole grid around and up', () => {
    const p = grid();
    const g = gridParams(p, ext);
    const c = Math.PI / g.around;
    // a tile around is 2π·50 / around mm: moved by half a tile, the centre is where the space was
    const half = (Math.PI * 50) / g.around;
    expect(gridValue({ ...p, gridOffsetU: half }, ext, at(c), 10)).toBe(0);
    expect(gridValue({ ...p, gridOffsetU: half }, ext, at(c + Math.PI / g.around), 10)).toBe(1);
    expect(gridValue({ ...p, gridOffsetV: 10 }, ext, at(c), 10)).toBe(0);
    expect(gridValue({ ...p, gridOffsetV: 10 }, ext, at(c), 20)).toBe(1);
  });

  it('repeats a painted shape in every tile', () => {
    const shape = createShape();
    const p = grid({ gridShape: 'painted', gridW: 20, gridH: 20 });
    const g = gridParams(p, ext);
    const c = Math.PI / g.around;
    new ShapeStroke(shape, g).stamp(50 * Math.cos(c), 50 * Math.sin(c), 15, {
      radius: 4,
      hardness: 0.5,
      opacity: 1,
      erase: false,
    });
    // the same place two tiles on and one row up
    const d = (3 * Math.PI) / g.around + (2 * Math.PI) / g.around;
    expect(gridValue(p, ext, at(d), 15 + g.pitch, shape)).toBeGreaterThan(0.9);
    expect(gridValue(p, ext, at(0), 15, shape)).toBe(0);
    expect(decodeMask(encodeMask(shape))!.data).toEqual(shape.data);
  });
});

describe('cutouts', () => {
  it('follow the wall across the holes without clay, raised only if asked', () => {
    for (const mode of ['spiral', 'layered', 'normal'] as const) {
      const s = { mode, floorLayers: 2, textures: [newTexture('cutout')], zHop: 5 };
      const cut = runPipeline(can, testSettings({ ...s, gapHop: false }));
      const hop = runPipeline(can, testSettings({ ...s, gapHop: true }));
      const gaps = (r: ReturnType<typeof runPipeline>) => {
        const out: number[] = [];
        for (let i = 0; i < r.count; i++) if (r.feature[i] === FEATURE_GAP) out.push(i);
        return out;
      };
      const g = gaps(cut);
      expect(g.length).toBeGreaterThan(100);
      // on the wall (radius 50) and at the wall's height; no travel jumps across the holes
      for (const i of g.slice(0, 50)) {
        expect(Math.hypot(cut.xyz[3 * i], cut.xyz[3 * i + 1])).toBeCloseTo(50, 0);
        expect(Math.abs(cut.xyz[3 * i + 2] - cut.xyz[3 * (i - 1) + 2])).toBeLessThan(2.5);
      }
      if (mode === 'spiral') expect(jumps(cut).length).toBe(0);
      // raised by the hop
      const h = gaps(hop);
      const lifted = h.filter((i) => hop.feature[i - 1] === FEATURE_WALL);
      expect(lifted.length).toBeGreaterThan(5);
      for (const i of lifted.slice(0, 10))
        expect(hop.xyz[3 * i + 2] - hop.xyz[3 * (i - 1) + 2]).toBeGreaterThan(4);
    }
  });

  it('mark the beads printed over a hole as overhanging', () => {
    for (const mode of ['spiral', 'layered', 'normal'] as const) {
      const r = runPipeline(
        can,
        testSettings({ mode, floorLayers: 2, textures: [newTexture('cutout')] }),
      );
      // wall points right above a cutout point (same place, one layer up)
      let over = 0;
      let hanging = 0;
      for (let i = 0; i < r.count; i++) {
        if (r.feature[i] !== FEATURE_WALL) continue;
        const x = r.xyz[3 * i];
        const y = r.xyz[3 * i + 1];
        const z = r.xyz[3 * i + 2];
        for (let j = Math.max(0, i - 400); j < i; j++) {
          if (r.feature[j] !== FEATURE_GAP) continue;
          const dz = z - r.xyz[3 * j + 2];
          if (dz < 1 || dz > 4) continue;
          if (Math.hypot(r.xyz[3 * j] - x, r.xyz[3 * j + 1] - y) > 0.5) continue;
          over++;
          if (r.overhang[i] >= 89) hanging++;
          break;
        }
      }
      expect(over, mode).toBeGreaterThan(5);
      expect(hanging / over, mode).toBeGreaterThan(0.8);
    }
  });

  it('pull the clay back across a hole and push it again after', () => {
    const s = testSettings({
      mode: 'spiral',
      floorLayers: 2,
      textures: [newTexture('cutout')],
      retractDistance: 2,
    });
    const g = buildGcode(runPipeline(can, s), s).split('\n');
    const at = g.findIndex((l) => l === ';TYPE:CUTOUT');
    expect(at).toBeGreaterThan(0);
    expect(g.slice(at - 3, at).some((l) => l.includes('; retract'))).toBe(true);
    let k = at + 1;
    while (g[k].startsWith('G1 X')) {
      expect(g[k]).not.toMatch(/ E/);
      k++;
    }
    expect(g.slice(k, k + 3).some((l) => l.includes('; unretract'))).toBe(true);
  });

  it('cut through every wall loop in standard layers', () => {
    const s = { mode: 'normal' as const, floorLayers: 2, wallCount: 2, infillDensity: 20 };
    const p = grid({ gridW: 12, gridH: 12, gridSpaceU: 18, gridSpaceV: 8 });
    const t = {
      ...newTexture('cutout'),
      from: 0,
      solidFrom: 0,
      solid: 100,
      to: 100,
      maskPattern: p,
    };
    const g = gridParams(p, ext);
    const a = Math.PI / g.around;
    const near = (res: ReturnType<typeof runPipeline>) => {
      let n = 0;
      for (let i = 0; i < res.count; i++) {
        if (res.feature[i] !== FEATURE_WALL) continue;
        const [x, y, z] = [res.xyz[3 * i], res.xyz[3 * i + 1], res.xyz[3 * i + 2]];
        if (Math.abs(z - 30) < 1.5 && Math.abs(Math.atan2(y, x) - a) < 0.04) n++;
      }
      return n;
    };
    expect(near(runPipeline(can, testSettings(s)))).toBeGreaterThan(2);
    expect(near(runPipeline(can, testSettings({ ...s, textures: [t] })))).toBe(0);
  });

  it('turns a 1.4.0 Grid texture into a cutout with a grid pattern', () => {
    const old = {
      ...newTexture('cutout'),
      maskPattern: undefined,
      gridShape: 'squares',
      gridSpacingU: 30,
      gridSpacingV: 25,
      gridSize: 10,
    } as never;
    const t = migrateGridTexture(old);
    expect(t.maskPattern).toMatchObject({
      kind: 'grid',
      gridShape: 'squares',
      gridW: 10,
      gridSpaceU: 20,
      gridSpaceV: 15,
    });
  });
});
