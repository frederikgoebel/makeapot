import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES } from '../src/domain/profiles';
import {
  resolveDraft,
  typicalRate,
  wetDensity,
  WIZARD,
  type WizardContext,
} from '../src/components/panels/profileWizardSteps';
import { CLAY_FIELDS, NOZZLE_FIELDS, PRINTER_FIELDS } from '../src/components/panels/profileFields';

const ctx: WizardContext = {
  printer: BUILTIN_PROFILES.printer[0],
  nozzle: BUILTIN_PROFILES.nozzle[0],
  clay: BUILTIN_PROFILES.clay[0],
};

describe('profile wizard', () => {
  it('asks for every profile field', () => {
    const keys = (k: keyof typeof WIZARD) => WIZARD[k].flatMap((s) => s.fields.map((f) => f.key));
    for (const f of PRINTER_FIELDS) expect(keys('printer')).toContain(f.key);
    for (const f of NOZZLE_FIELDS) expect(keys('nozzle')).toContain(f.key);
    for (const f of CLAY_FIELDS) expect(keys('clay')).toContain(f.key);
    expect(keys('printer')).toContain('startGcode');
    expect(keys('clay')).toContain('color');
  });

  it('estimates from earlier answers until a value is set by hand', () => {
    const a = resolveDraft('nozzle', { diameter: 5 }, ctx);
    expect(a.values.layerHeight).toBeCloseTo(3);
    expect(a.from.layerHeight).toBeDefined();
    expect(a.from.diameter).toBeUndefined();
    expect(a.values.name).toBe('5 mm');
    const b = resolveDraft('nozzle', { diameter: 5, layerHeight: 2 }, ctx);
    expect(b.values.layerHeight).toBe(2);
    expect(b.values.extrusionRate).toBeLessThan(Number(a.values.extrusionRate));
  });

  it('gives estimates close to the built-in profiles', () => {
    // built-in 4 mm nozzle: 2.4 mm layers, 20.5 cm³/min at 35 mm/s
    expect(typicalRate(4, 2.4, 35)).toBeGreaterThan(17);
    expect(typicalRate(4, 2.4, 35)).toBeLessThan(24);
    expect(wetDensity(20)).toBeGreaterThan(1.8);
    expect(wetDensity(20)).toBeLessThan(2.1);
    const clay = resolveDraft('clay', {}, ctx).values;
    expect(clay.overhangMax).toBe(40);
    expect(clay.retractDistance).toBe(3);
  });

  it('keeps every estimate inside the field range', () => {
    for (const kind of ['printer', 'nozzle', 'clay'] as const) {
      const { values } = resolveDraft(kind, {}, ctx);
      for (const f of WIZARD[kind].flatMap((s) => s.fields))
        if (f.kind === 'number') {
          expect(Number(values[f.key])).toBeGreaterThanOrEqual(f.min!);
          expect(Number(values[f.key])).toBeLessThanOrEqual(f.max!);
        }
    }
  });
});
