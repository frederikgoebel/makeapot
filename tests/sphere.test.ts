import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_INFILL, isMove } from '../src/core/types';
import { testSettings } from './helpers';

/** a ball, 120 mm across, standing on the bed */
const R = 60;
const ball = lathe((z) => Math.sqrt(Math.max(0, R * R - (z - R) ** 2)), 2 * R, 120, 96);

const top = (r: ReturnType<typeof runPipeline>) => {
  let z = 0;
  for (let i = 0; i < r.count; i++) if (!isMove(r.feature[i])) z = Math.max(z, r.xyz[3 * i + 2]);
  return z;
};

describe('a model closed all round (a ball)', () => {
  it('prints up to its top with open top curves (its dome is no open edge)', () => {
    for (const mode of ['spiral', 'normal'] as const) {
      const r = runPipeline(ball, testSettings({ mode, topCurves: 'open', floorLayers: 2 }));
      expect(top(r)).toBeGreaterThan(2 * R - 4);
    }
  });

  it('gets infill in standard layers with open top curves', () => {
    const r = runPipeline(
      ball,
      testSettings({ mode: 'normal', topCurves: 'open', infillDensity: 20, floorLayers: 2 }),
    );
    let n = 0;
    for (let i = 0; i < r.count; i++) if (r.feature[i] === FEATURE_INFILL) n++;
    expect(n).toBeGreaterThan(100);
  });
});
