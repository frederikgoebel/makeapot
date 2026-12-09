import { describe, expect, it } from 'vitest';
import { DEFAULT_PATTERN, patternMask } from '../src/core/textures/noise';
import { radialOffset, type TexCtx } from '../src/core/textures/textures';
import { blurredImage } from '../src/core/textures/mask';
import { copiesAround, placedUV } from '../src/core/textures/placement';
import type { Mask } from '../src/core/types';
import { newTexture } from '../src/domain/print';

// a black picture (0 everywhere), 40 x 40 mm, facing +X at 20 mm height
const black: Mask = { width: 4, height: 4, data: new Uint8Array(16) };
const place = { angle: 0, zc: 20, width: 40, hgt: 40, rot: 0, repeat: 'once' as const };
const at = (angDeg: number, z: number) => ({
  ang: (angDeg * Math.PI) / 180,
  rad: 30,
  z,
  H: 60,
  u: angDeg / 360,
  v: z / 60,
});

describe('pictures placed once: outside them nothing applies, inverted or not', () => {
  it('as a mask pattern', () => {
    const p = { ...DEFAULT_PATTERN, kind: 'image' as const, place, invert: true };
    expect(patternMask(p, at(0, 20), black)).toBeCloseTo(1, 6); // inverted black: applies
    expect(patternMask(p, at(180, 20), black)).toBe(0); // round the back
    expect(patternMask(p, at(0, 55), black)).toBe(0); // above it
    expect(patternMask({ ...p, invert: false }, at(180, 20), black)).toBe(0);
  });

  it('as an Offset pattern', () => {
    const decal = {
      ...newTexture('offset'),
      pattern: { ...DEFAULT_PATTERN, kind: 'image' as const, place, invert: true },
      patternImage: black,
      amplitude: 2,
    };
    const ctx = (a: number, z: number): TexCtx => ({
      ...at(a, z),
      t: 0,
      arc: 0,
      zStart: 0,
      fadeIn: 0,
      lh: 1,
      curv: 0,
    });
    expect(Math.abs(radialOffset([decal], ctx(0, 20)))).toBeGreaterThan(1);
    expect(radialOffset([decal], ctx(180, 20))).toBe(0);
  });
});

describe('pictures repeated up and down, and blurred', () => {
  const base = { angle: 0, zc: 20, width: 40, hgt: 20, rot: 0 };
  it('repeats upwards a number of times, or over the whole height', () => {
    const count = { ...base, repeatV: 'count' as const, repeatVCount: 3, gapV: 10 };
    // copies at z 20, 50, 80 (height 20 + gap 10)
    expect(placedUV(count, 0, 30, 20)).not.toBeNull();
    expect(placedUV(count, 0, 30, 50)![1]).toBeCloseTo(0.5, 6);
    expect(placedUV(count, 0, 30, 80)![1]).toBeCloseTo(0.5, 6);
    expect(placedUV(count, 0, 30, 35)).toBeNull(); // in the gap
    expect(placedUV(count, 0, 30, 110)).toBeNull(); // above the third
    expect(placedUV(count, 0, 30, -10)).toBeNull(); // nothing below the first
    const fill = { ...base, repeatV: 'fill' as const };
    for (const z of [-30, 0, 33, 170, 401]) expect(placedUV(fill, 0, 30, z)).not.toBeNull();
    expect(placedUV({ ...base }, 0, 30, 50)).toBeNull(); // once
  });

  it('blurs a picture before use (kept per picture and amount)', () => {
    const W = 40;
    const data = new Uint8Array(W * W);
    for (let y = 0; y < W; y++) for (let x = W / 2; x < W; x++) data[y * W + x] = 255;
    const img: Mask = { width: W, height: W, data };
    expect(blurredImage(img, 0)).toBe(img);
    const b = blurredImage(img, 15);
    expect(blurredImage(img, 15)).toBe(b);
    const row = (m: Mask, x: number) => m.data[20 * W + x];
    expect(row(img, 19)).toBe(0);
    expect(row(b, 19)).toBeGreaterThan(60); // the edge became a slope
    expect(row(b, 21)).toBeLessThan(200);
    expect(row(b, 2)).toBeLessThan(10); // far from the edge it stays as it was
    expect(row(b, 38)).toBeGreaterThan(245);
  });
});

describe('fill around with a gap', () => {
  it('fits fewer copies with a gap between them', () => {
    const p = { angle: 0, zc: 20, width: 20, hgt: 20, rot: 0, repeat: 'fill' as const };
    const rad = 100 / Math.PI; // 200 mm around
    expect(copiesAround(p, rad)).toBe(10);
    expect(copiesAround({ ...p, gapU: 5 }, rad)).toBe(8);
    // the gap between two copies is outside the picture
    const g = { ...p, gapU: 20 }; // 5 copies, 40 mm apart: 20 mm picture, 20 mm gap
    expect(placedUV(g, 0, rad, 20)).not.toBeNull();
    expect(placedUV(g, 20 / rad, rad, 20)).toBeNull();
    expect(placedUV(g, 40 / rad, rad, 20)).not.toBeNull();
  });
});
