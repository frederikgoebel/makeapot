import { describe, expect, it } from 'vitest';
import { bedRadius, footprintFits, outside } from '../src/core/bed';
import { buildGcode } from '../src/core/gcode/gcode';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { verifyToolpath } from '../src/core/toolpath/verify';
import { lathe } from '../src/core/samples';
import { BUILTIN_PROFILES, coerceProfile, TYPICAL_GCODE } from '../src/domain/profiles';
import { resolveDraft } from '../src/components/panels/profileWizardSteps';
import { testSettings } from './helpers';

const RECT = { bedShape: 'rect' as const, buildDiameter: 0, buildWidth: 300, buildDepth: 200 };

const cylinder = () => lathe(() => 30, 40, 20);

describe('rectangular beds', () => {
  it('checks points against the rectangle', () => {
    expect(outside(RECT, 149, 99)).toBeLessThan(0);
    expect(outside(RECT, 10, 101)).toBeCloseTo(1);
    expect(outside(RECT, 160, 0)).toBeCloseTo(10);
    expect(footprintFits(RECT, 290, 190)).toBe(true);
    expect(footprintFits(RECT, 210, 210)).toBe(false);
    expect(bedRadius(RECT)).toBeCloseTo(Math.hypot(150, 100));
    const xyz = new Float32Array([140, 95, 0, 0, 0, 1]);
    expect(verifyToolpath(xyz, { ...RECT, buildHeight: 100 })).toEqual([]);
    const off = verifyToolpath(new Float32Array([0, 110, 0]), { ...RECT, buildHeight: 100 });
    expect(off[0]).toMatch(
      /^Path leaves the build volume: 10\.0 mm past the edge of the 300 × 200/,
    );
  });

  it('shifts the G-code when X0 Y0 is the corner', () => {
    const s = testSettings({ ...RECT, originCorner: true, endGcode: 'G1 Y{bedDepth}' });
    const g = buildGcode(runPipeline(cylinder(), s), s, 'cyl');
    const xs = [...g.matchAll(/^G1 X([\d.-]+) Y([\d.-]+)/gm)].map((m) => [+m[1], +m[2]]);
    expect(xs.length).toBeGreaterThan(10);
    for (const [x, y] of xs) {
      expect(x).toBeGreaterThan(150 - 40);
      expect(x).toBeLessThan(150 + 40);
      expect(y).toBeGreaterThan(100 - 40);
      expect(y).toBeLessThan(100 + 40);
    }
    expect(g).toContain('G1 Y200');
    const centred = testSettings({ ...RECT, originCorner: false });
    const g2 = buildGcode(runPipeline(cylinder(), centred), centred, 'cyl');
    expect(g2).toMatch(/^G1 X-\d/m);
  });

  it('old and imported printer profiles are round with the bed centre as origin', () => {
    const p = coerceProfile('printer', { name: 'old', buildDiameter: 300, bedShape: 'hex' });
    expect(p.bedShape).toBe('round');
    expect(p.origin).toBe('center');
    expect(p.buildDiameter).toBe(300);
  });

  it('the wizard proposes cartesian G-code and size for a rectangular printer', () => {
    const ctx = {
      printer: BUILTIN_PROFILES.printer[0],
      nozzle: BUILTIN_PROFILES.nozzle[0],
      clay: BUILTIN_PROFILES.clay[0],
    };
    const { values, from } = resolveDraft('printer', { bedShape: 'rect', buildWidth: 250 }, ctx);
    expect(values.buildDepth).toBe(250);
    expect(values.origin).toBe('corner');
    expect(values.startGcode).toBe(TYPICAL_GCODE.rect.start);
    expect(values.endGcode).toBe(TYPICAL_GCODE.rect.end);
    expect(from.endGcode).toMatch(/cartesian/);
    expect(values.name).toBe('Clay printer 250 × 250 × 500');
    // a round printer like the current one keeps its G-code
    const round = resolveDraft('printer', {}, ctx).values;
    expect(round.endGcode).toBe(BUILTIN_PROFILES.printer[0].endGcode);
  });
});
