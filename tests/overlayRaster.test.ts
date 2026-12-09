import { describe, expect, it } from 'vitest';
import { DEFAULT_PATTERN } from '../src/core/textures/noise';
import { DEFAULT_PLACEMENT } from '../src/core/textures/placement';
import { OVERLAY_W, patternTexture } from '../src/core/textures/maskOverlay';
import { cylinder, testSettings } from './helpers';

describe('unwrapped pattern texture (show masks)', () => {
  it('a picture changes smoothly from texel to texel (no steps from the slicing points)', () => {
    // a ramp from dark (left) to bright (right), 60 mm wide on a 20 mm cylinder
    const W = 2048;
    const data = new Uint8Array(W * 4);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < W; x++) data[y * W + x] = Math.round((x / (W - 1)) * 255);
    const place = { ...DEFAULT_PLACEMENT, angle: 0, zc: 30, width: 60, hgt: 40 };
    const pattern = { ...DEFAULT_PATTERN, kind: 'image' as const, place };
    const tex = patternTexture(cylinder(), testSettings(), pattern, { width: W, height: 4, data });
    // the row at mid height, inside the picture (around angle 0 = u 0.5)
    const row = Math.round(OVERLAY_W * 0.4);
    const vals: number[] = [];
    for (let i = Math.round(OVERLAY_W * 0.4); i < Math.round(OVERLAY_W * 0.6); i++)
      vals.push(tex[row * OVERLAY_W + i]);
    let flat = 0;
    for (let i = 1; i < vals.length; i++) {
      expect(vals[i]).toBeGreaterThanOrEqual(vals[i - 1]);
      if (vals[i] === vals[i - 1]) flat++;
    }
    // before: every 2 mm slicing point covered several texels (long flat runs)
    expect(flat).toBeLessThan(vals.length / 4);
  });
});
