import { describe, expect, it } from 'vitest';
import { createMask } from '../src/core/textures/mask';
import {
  createPaint,
  decodeMask,
  encodeMask,
  packMask,
  paintAt,
  PaintStroke,
  shellFor,
  toSurfacePaint,
  unpackMask,
} from '../src/core/textures/paint';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_WALL } from '../src/core/types';
import { newTexture } from '../src/domain/print';
import { testSettings, tube } from './helpers';

const brush = { radius: 15, hardness: 0.5, opacity: 1, erase: false };

describe('painting on the surface', () => {
  it('paints only the surface under the brush, not the wall of the hole behind it', () => {
    const mesh = tube(24, 12, 40);
    const shell = shellFor(mesh);
    const m = createPaint(shell.dims, 0);
    // outside of the tube at +x, facing +x; the hole's wall (x = 12) is within the brush
    new PaintStroke(m, shell).stamp(24, 0, 20, 1, 0, 0, brush);
    const f = shell.frame;
    expect(paintAt(m, f, 24, 0, 20)).toBeGreaterThan(0.9);
    expect(paintAt(m, f, 12, 0, 20)).toBe(0); // inside, at the same angle and height
    expect(paintAt(m, f, -24, 0, 20)).toBe(0); // the far side
    expect(paintAt(m, f, 24, 0, 36)).toBeLessThan(0.5); // near the edge of the brush
  });

  it('paints the hole without the outside', () => {
    const mesh = tube(24, 12, 40);
    const shell = shellFor(mesh);
    const m = createPaint(shell.dims, 0);
    // the hole's wall at +x faces the axis (-x)
    new PaintStroke(m, shell).stamp(12, 0, 20, -1, 0, 0, brush);
    expect(paintAt(m, shell.frame, 12, 0, 20)).toBeGreaterThan(0.9);
    expect(paintAt(m, shell.frame, 24, 0, 20)).toBe(0);
  });

  it('textures only the painted wall when slicing', () => {
    const mesh = tube(24, 12, 40);
    const shell = shellFor(mesh);
    const mask = createPaint(shell.dims, 0);
    const s = new PaintStroke(mask, shell);
    for (let z = 4; z <= 36; z += 4) s.stamp(24, 0, z, 1, 0, 0, brush);
    const wave = { ...newTexture('wave'), amplitude: 2, wavelength: 6 };
    const plain = runPipeline(mesh, testSettings({ mode: 'normal', floorLayers: 0 }));
    const res = runPipeline(
      mesh,
      testSettings({ mode: 'normal', floorLayers: 0, textures: [{ ...wave, mask }] }),
    );
    expect(res.count).toBe(plain.count);
    let outer = 0;
    let inner = 0;
    for (let i = 0; i < res.count; i++) {
      if (res.feature[i] !== FEATURE_WALL) continue;
      const moved = Math.hypot(
        res.xyz[3 * i] - plain.xyz[3 * i],
        res.xyz[3 * i + 1] - plain.xyz[3 * i + 1],
      );
      if (moved < 0.05) continue;
      if (Math.hypot(plain.xyz[3 * i], plain.xyz[3 * i + 1]) > 18) outer++;
      else inner++;
    }
    expect(outer).toBeGreaterThan(20);
    expect(inner).toBe(0);
  });

  it('keeps strokes from piling up, but adds strokes up', () => {
    const mesh = tube(24, 12, 40);
    const shell = shellFor(mesh);
    const m = createPaint(shell.dims, 0);
    const half = { ...brush, opacity: 0.4 };
    const s = new PaintStroke(m, shell);
    for (let i = 0; i < 10; i++) s.stamp(24, 0, 20, 1, 0, 0, half);
    expect(paintAt(m, shell.frame, 24, 0, 20)).toBeCloseTo(0.4, 1);
    new PaintStroke(m, shell).stamp(24, 0, 20, 1, 0, 0, half);
    expect(paintAt(m, shell.frame, 24, 0, 20)).toBeCloseTo(0.8, 1);
    new PaintStroke(m, shell).stamp(24, 0, 20, 1, 0, 0, { ...brush, erase: true });
    expect(paintAt(m, shell.frame, 24, 0, 20)).toBe(0);
  });

  it('reads older unwrapped masks as before and turns them into surface paint', () => {
    const mesh = tube(24, 12, 40);
    const shell = shellFor(mesh);
    const old = createMask(0);
    // the +x half (u in 0.25..0.75)
    for (let j = 0; j < old.height; j++)
      for (let i = old.width / 4; i < (3 * old.width) / 4; i++) old.data[j * old.width + i] = 255;
    expect(paintAt(old, shell.frame, 24, 0, 20)).toBe(1);
    expect(paintAt(old, shell.frame, -24, 0, 20)).toBe(0);
    const vol = toSurfacePaint(old, shell.frame, shell.dims);
    expect(paintAt(vol, shell.frame, 24, 0, 20)).toBeGreaterThan(0.95);
    expect(paintAt(vol, shell.frame, -24, 0, 20)).toBeLessThan(0.05);
  });

  it('stores painted volumes and older masks', () => {
    const m = createPaint({ nx: 5, ny: 6, nz: 7 }, 0);
    m.data[17] = 200;
    const back = decodeMask(encodeMask(m))!;
    expect([back.width, back.height, back.depth, back.data[17]]).toEqual([5, 6, 7, 200]);
    expect(unpackMask(packMask(m))!.data[17]).toBe(200);
    const old = createMask(0);
    old.data[3] = 9;
    expect(decodeMask(encodeMask(old))!.data[3]).toBe(9);
    expect(unpackMask(old.data)!.depth).toBeUndefined();
  });
});
