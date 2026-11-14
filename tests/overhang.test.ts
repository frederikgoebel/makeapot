import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { testSettings } from './helpers';

describe('overhang detection', () => {
  const maxOh = (radius: (z: number) => number, mode: 'spiral' | 'layered') => {
    const r = runPipeline(lathe(radius, 60, 10, 96), testSettings({ mode }));
    return r.stats.maxOverhangDeg;
  };
  for (const mode of ['spiral', 'layered'] as const) {
    it(`sees a wall leaning outward (${mode})`, () => {
      expect(maxOh((z) => 30 + z * 0.8, mode)).toBeGreaterThan(30);
    });
    it(`sees a wall leaning inward (${mode})`, () => {
      expect(maxOh((z) => 70 - z * 0.8, mode)).toBeGreaterThan(30);
    });
    it(`a straight wall has none (${mode})`, () => {
      expect(maxOh(() => 40, mode)).toBeLessThan(2);
    });
  }
});
