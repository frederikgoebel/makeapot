import { describe, expect, it } from 'vitest';
import { buildGcode } from '../src/core/gcode/gcode';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_WALL, FEATURE_WIPE } from '../src/core/types';
import { testSettings, tube } from './helpers';

describe('seam blend', () => {
  const mesh = tube(24, 12, 20);
  const s = testSettings({
    mode: 'normal',
    floorLayers: 0,
    seamBlend: 10,
    seamBlendLift: 2,
    retractDistance: 3,
  });
  const r = runPipeline(mesh, s);

  it('goes over the start of each closed loop again, rising, without clay', () => {
    const wipes: number[] = [];
    for (let i = 0; i < r.count; i++) if (r.feature[i] === FEATURE_WIPE) wipes.push(i);
    expect(wipes.length).toBeGreaterThan(10);
    // one blend: the points right after a wall loop
    const first = wipes[0];
    expect(r.feature[first - 1]).toBe(FEATURE_WALL);
    let last = first;
    while (r.feature[last + 1] === FEATURE_WIPE) last++;
    const z0 = r.xyz[3 * (first - 1) + 2];
    expect(r.xyz[3 * last + 2]).toBeCloseTo(z0 + 2, 5);
    let len = 0;
    for (let i = first; i <= last; i++)
      len += Math.hypot(r.xyz[3 * i] - r.xyz[3 * i - 3], r.xyz[3 * i + 1] - r.xyz[3 * i - 2]);
    expect(len).toBeCloseTo(10, 1);
  });

  it('retracts only after the blend, and pushes no clay during it', () => {
    const g = buildGcode(r, s).split('\n');
    const at = g.findIndex((l) => l === ';TYPE:SEAM-BLEND');
    expect(at).toBeGreaterThan(0);
    let k = at + 1;
    while (g[k].startsWith('G1 X')) {
      expect(g[k]).not.toMatch(/ E/);
      k++;
    }
    expect(g.slice(k, k + 3).some((l) => l.includes('; retract'))).toBe(true);
  });

  it('is off by default', () => {
    const plain = runPipeline(mesh, testSettings({ mode: 'normal', floorLayers: 0 }));
    for (let i = 0; i < plain.count; i++) expect(plain.feature[i]).not.toBe(FEATURE_WIPE);
  });
});
