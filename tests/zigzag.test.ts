import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { zigzagBand } from '../src/core/toolpath/zigzag';
import { FEATURE_INFILL, FEATURE_TRAVEL } from '../src/core/types';
import { testSettings, tube } from './helpers';

const circle = (r: number, n = 96): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

describe('zigzag infill', () => {
  it('runs between the edge and a second wall inside it, closing on itself', () => {
    const band = zigzagBand([circle(50)], 12, 20)!;
    expect(band.inner.length).toBe(1);
    const z = band.zigzags[0];
    expect(z[0]).toEqual(z[z.length - 1]);
    // every other point on the edge, the others on the second wall
    for (let k = 0; k < z.length - 1; k++)
      expect(Math.hypot(...z[k])).toBeCloseTo(k % 2 === 0 ? 50 : 38, 0);
  });

  it('runs to the hole of a ring too thin for a second wall', () => {
    const band = zigzagBand([circle(50), circle(42).reverse()], 12, 20)!;
    expect(band.inner).toEqual([]);
    expect(Math.hypot(...band.zigzags[0][1])).toBeCloseTo(42, 0);
  });

  it('prints one zigzag per layer without stopping', () => {
    for (const mesh of [lathe(() => 50, 40, 20, 96), tube(60, 30, 40)]) {
      const r = runPipeline(
        mesh,
        testSettings({
          mode: 'normal',
          infillDensity: 30,
          infillPattern: 'zigzag',
          floorLayers: 2,
        }),
      );
      // within each layer the infill is one run: no travel between infill points
      let runs = 0;
      let inRun = false;
      const layers = new Set<number>();
      for (let i = 0; i < r.count; i++) {
        const f = r.feature[i];
        if (f === FEATURE_INFILL) {
          if (!inRun) runs++;
          inRun = true;
          layers.add(Math.round(r.xyz[3 * i + 2] * 10));
        } else if (f === FEATURE_TRAVEL || inRun) inRun = false;
      }
      expect(runs).toBeGreaterThan(0);
      expect(runs).toBe(layers.size);
    }
  });
});
