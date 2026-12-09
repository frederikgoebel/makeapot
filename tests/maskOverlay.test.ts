import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { MASK_H as PAINT_H, MASK_W as PAINT_W } from '../src/core/textures/mask';
import {
  effectiveVolume,
  OVERLAY_H as MASK_H,
  OVERLAY_W as MASK_W,
  patternTexture,
} from '../src/core/textures/maskOverlay';
import { DEFAULT_PATTERN } from '../src/core/textures/noise';
import { paintCoords, samplePaint, shellFor } from '../src/core/textures/paint';
import { newTexture } from '../src/domain/print';
import { testSettings } from './helpers';
import { plusPrism } from './floor.test';

const max = (a: Uint8Array) => a.reduce((m, x) => Math.max(m, x), 0);
const min = (a: Uint8Array) => a.reduce((m, x) => Math.min(m, x), 255);

/** texel value 0..1 at an angle (degrees around Z) and height fraction */
const at = (tex: Uint8Array, deg: number, v: number) => {
  const u = deg / 360 + 0.5;
  return tex[Math.floor(v * MASK_H) * MASK_W + Math.floor(u * MASK_W)] / 255;
};

describe('masks shown on the model', () => {
  const curv = { ...DEFAULT_PATTERN, kind: 'curvature' as const, scale: 20, softness: 20 };

  it('marks the sharp corners of a plus shape with a curvature mask', () => {
    const tex = patternTexture(plusPrism(8, 30, 40), testSettings({ segLen: 1 }), curv, null);
    const deg = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;
    expect(at(tex, deg(8, 8), 0.5)).toBeGreaterThan(0.8); // inner corner
    expect(at(tex, deg(30, 7.9), 0.5)).toBeGreaterThan(0.5); // outer corner
    expect(at(tex, 0, 0.5)).toBeLessThan(0.2); // middle of the arm's end face
    const disc = patternTexture(
      lathe(() => 30, 40, 10, 96),
      testSettings({ segLen: 1 }),
      curv,
      null,
    );
    expect(max(disc) / 255).toBeLessThan(0.2);
  });

  it('varies a noise mask over the surface', () => {
    const tex = patternTexture(
      lathe(() => 30, 60, 10, 96),
      testSettings(),
      DEFAULT_PATTERN,
      null,
    );
    expect(max(tex) - min(tex)).toBeGreaterThan(120);
  });

  it('multiplies the painted mask with the pattern, next to the surface', () => {
    const mesh = lathe(() => 30, 60, 10, 96);
    const painted = { width: PAINT_W, height: PAINT_H, data: new Uint8Array(PAINT_W * PAINT_H) };
    painted.data.fill(255, 0, (PAINT_W * PAINT_H) / 2); // lower half painted (an older mask)
    const t = { ...newTexture('wave'), maskPattern: DEFAULT_PATTERN };
    const eff = effectiveVolume(mesh, testSettings(), t, painted, null);
    const pat = patternTexture(mesh, testSettings(), DEFAULT_PATTERN, null);
    const { dims, frame } = shellFor(mesh);
    const vol = { width: dims.nx, height: dims.ny, depth: dims.nz, data: eff };
    const read = (x: number, y: number, z: number) =>
      samplePaint(vol, ...paintCoords(frame, x, y, z));
    expect(read(30, 0, 50)).toBe(0); // upper half: not painted
    // lower half: the pattern there (+x: angle 0)
    const u = 0.5;
    const pv = pat[Math.floor(0.25 * MASK_H) * MASK_W + Math.floor(u * MASK_W)] / 255;
    expect(Math.abs(read(30, 0, 15) - pv)).toBeLessThan(0.2);
    // inside the solid, away from the surface, nothing is filled in
    expect(read(0, 0, 15)).toBe(0);
  });
});
