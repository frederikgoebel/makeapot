import { describe, expect, it } from 'vitest';
import { createMask, sampleMask, Stroke } from '../src/core/textures/mask';
import { blobLift, dwellSeconds, radialOffset, type TexCtx } from '../src/core/textures/textures';
import { runPipeline } from '../src/core/toolpath/pipeline';
import type { Mask, TextureLayer } from '../src/core/types';
import { ONE_SIDE, BRIDGE_BACK, newTexture } from '../src/domain/print';
import { cylinder, testSettings } from './helpers';

const ctx = (o: Partial<TexCtx> = {}): TexCtx => ({
  z: 30,
  H: 60,
  t: 0.25,
  arc: 7.5,
  zStart: 0,
  fadeIn: 0,
  lh: 2,
  u: 0.5,
  v: 0.5,
  ang: 0,
  rad: 20,
  ...o,
});
const tex = (type: TextureLayer['type'], o: Partial<TextureLayer> = {}): TextureLayer => ({
  ...newTexture(type),
  from: 0,
  to: 100,
  solidFrom: 0,
  solid: 100,
  ...o,
});

describe('texture stacking', () => {
  const wave = tex('wave', { amplitude: 1, count: 4 });
  const ribs = tex('ribs', { amplitude: 2, count: 3 });
  it('adds layers by default', () => {
    const c = ctx();
    expect(radialOffset([wave, ribs], c)).toBeCloseTo(
      radialOffset([wave], c) + radialOffset([ribs], c),
    );
  });
  it('max keeps the higher of the two, replace overrides', () => {
    const c = ctx();
    const a = radialOffset([wave], c);
    const b = radialOffset([ribs], c);
    expect(radialOffset([wave, { ...ribs, blend: 'max' }], c)).toBeCloseTo(Math.max(a, b));
    expect(radialOffset([wave, { ...ribs, blend: 'replace' }], c)).toBeCloseTo(b);
  });
  it('a half-strength mask blends halfway', () => {
    const half: Mask = { width: 1, height: 1, data: Uint8Array.from([128]) };
    const c = ctx();
    const a = radialOffset([wave], c);
    const b = radialOffset([ribs], c);
    const got = radialOffset([wave, { ...ribs, blend: 'replace', mask: half }], c);
    expect(got).toBeCloseTo(a + (b - a) * (128 / 255), 3);
  });
});

describe('brush strokes', () => {
  const stamp = (s: Stroke, x: number, opacity = 1, hardness = 0.5) =>
    s.stamp(x, 0, 30, 60, { radius: 10, hardness, opacity, erase: false });
  it('fades toward the edge and respects opacity', () => {
    const m = createMask(0);
    stamp(new Stroke(m), 20, 0.5);
    const centre = sampleMask(m, 0.5, 0.5);
    const edge = sampleMask(m, 0.5 + 9 / 20 / (2 * Math.PI), 0.5);
    expect(centre).toBeCloseTo(0.5, 1);
    expect(edge).toBeLessThan(centre * 0.6);
  });
  it('does not pile up inside one stroke, but builds up across strokes', () => {
    const m = createMask(0);
    const s = new Stroke(m);
    for (let i = 0; i < 20; i++) stamp(s, 20, 0.4);
    expect(sampleMask(m, 0.5, 0.5)).toBeCloseTo(0.4, 1);
    stamp(new Stroke(m), 20, 0.4);
    expect(sampleMask(m, 0.5, 0.5)).toBeCloseTo(0.8, 1);
  });
  it('adds up: five strokes at 20 % give 100 %', () => {
    const m = createMask(0);
    for (let i = 0; i < 5; i++) stamp(new Stroke(m), 20, 0.2, 1);
    expect(sampleMask(m, 0.5, 0.5)).toBeGreaterThan(0.99);
  });
  it('erases toward zero', () => {
    const m = createMask(255);
    new Stroke(m).stamp(20, 0, 30, 60, { radius: 10, hardness: 0.5, opacity: 0.5, erase: true });
    expect(sampleMask(m, 0.5, 0.5)).toBeCloseTo(0.5, 1);
  });
});

describe('decal', () => {
  it('raises the surface where the image is bright, and only inside its footprint', () => {
    // left half black, right half white
    const image: Mask = { width: 2, height: 1, data: Uint8Array.from([0, 255]) };
    const d = tex('decal', { amplitude: 2, angle: 0, zc: 30, width: 20, hgt: 20, image });
    expect(radialOffset([d], ctx({ ang: (0.2 / 20) * 5, z: 30 }))).toBeGreaterThan(1); // right half
    expect(radialOffset([d], ctx({ ang: -5 / 20, z: 30 }))).toBeCloseTo(0);
    expect(radialOffset([d], ctx({ ang: 0, z: 80 }))).toBe(0);
    expect(radialOffset([d], ctx({ ang: Math.PI, z: 30 }))).toBe(0);
    expect(radialOffset([{ ...d, invert: true }], ctx({ ang: -5 / 20 }))).toBeGreaterThan(1);
  });
  it('changes the print path only where it sits', () => {
    const image: Mask = { width: 1, height: 1, data: Uint8Array.from([255]) };
    const d = tex('decal', { amplitude: 3, angle: 0, zc: 30, width: 20, hgt: 20, image });
    const a = runPipeline(cylinder(), testSettings());
    const b = runPipeline(cylinder(), testSettings({ textures: [d] }));
    let max = 0;
    for (let i = 0; i < b.count; i++)
      max = Math.max(max, Math.hypot(b.xyz[3 * i], b.xyz[3 * i + 1]) - 20);
    expect(max).toBeGreaterThan(2.5);
    expect(b.stats.lengthMm).toBeGreaterThan(a.stats.lengthMm);
  });
});

describe('ledge, sling and blob lift', () => {
  it('outdent follows the height curve and the curve around the object', () => {
    const l = tex('ledge', { amplitude: 10, from: 0, to: 100, wavelength: 60, count: 1 });
    const at = (z: number, u = 0.5) => radialOffset([l], ctx({ z, H: 60, u }));
    expect(at(0)).toBeCloseTo(0, 5);
    expect(at(15)).toBeCloseTo(5, 5); // halfway up the ramp
    expect(at(30)).toBeCloseTo(10, 5); // peak
    expect(at(45)).toBeCloseTo(5, 5); // closing slowly
    const bridge = tex('ledge', { amplitude: 10, curveV: BRIDGE_BACK, wavelength: 60, count: 1 });
    expect(radialOffset([bridge], ctx({ z: 59.5, H: 60 }))).toBeLessThan(5);
    expect(radialOffset([bridge], ctx({ z: 55, H: 60 }))).toBeGreaterThan(8);
    const side = tex('ledge', { amplitude: 10, curveA: ONE_SIDE, wavelength: 60, count: 1 });
    expect(radialOffset([side], ctx({ z: 30, H: 60, u: 0.5 }))).toBeCloseTo(10, 5);
    expect(radialOffset([side], ctx({ z: 30, H: 60, u: 0.1 }))).toBeCloseTo(0, 5);
  });
  it('a sling is a spike on one layer per row', () => {
    const l = tex('sling', { amplitude: 12, count: 4, wavelength: 20, width: 10 });
    const at = (z: number, t: number) => radialOffset([l], ctx({ z, H: 60, t, rad: 20, lh: 2 }));
    expect(at(0, 0.125)).toBeCloseTo(12, 5); // centre of the first spike (t*4 = .5), row 0
    expect(at(0, 0.2)).toBe(0); // beside the spike
    expect(at(2, 0.125)).toBe(0); // other layer
  });
  it('splits the range into outdents of the given height and turns each repeat', () => {
    const l = tex('ledge', {
      amplitude: 10,
      from: 0,
      to: 100,
      count: 4,
      wavelength: 20,
      rotStep: 45,
    });
    const at = (z: number, u: number) => radialOffset([l], ctx({ z, H: 60, u }));
    expect(at(10, 0.5)).toBeCloseTo(10, 5); // peak of repeat 1 (z 0..20)
    expect(at(30, 0.5)).toBeCloseTo(10, 5); // peak of repeat 2
    expect(at(20, 0.5)).toBeCloseTo(0, 5); // between repeats it closes
    const side = { ...l, curveA: ONE_SIDE, rotStep: 90 }; // 90 deg = one period of 4 around
    expect(radialOffset([side], ctx({ z: 30, H: 60, u: 0.5 }))).toBeCloseTo(0, 5);
    expect(radialOffset([side], ctx({ z: 10, H: 60, u: 0.125 }))).toBeCloseTo(10, 5);
  });
  it('slings droop over several layers and each row turns', () => {
    const l = tex('sling', {
      amplitude: 12,
      count: 4,
      wavelength: 20,
      width: 10,
      layersDown: 3,
      rotStep: 45,
    });
    const at = (z: number, t: number) => radialOffset([l], ctx({ z, H: 60, t, rad: 20, lh: 2 }));
    expect(at(0, 0.125)).toBeCloseTo(12, 5);
    expect(at(4, 0.125)).toBeCloseTo(12, 5); // third layer still droops
    expect(at(6, 0.125)).toBe(0); // fourth does not
    expect(at(20, 0.125)).toBeCloseTo(0, 5); // next row is turned by 45 deg
    expect(at(20, 0.125 + 45 / 360)).toBeCloseTo(12, 5);
  });
  it('lifts the nozzle while a blob is made', () => {
    expect(blobLift([tex('blobs', { lift: 2.5 }), tex('wave')])).toBe(2.5);
    expect(blobLift([tex('blobs')])).toBe(0);
  });
});

describe('outdents are judged as a whole', () => {
  it('scales every point of one outdent by the same amount (mask and height fade)', async () => {
    const { DEFAULT_PATTERN } = await import('../src/core/textures/noise');
    const base = tex('ledge', {
      amplitude: 4,
      count: 5,
      from: 0,
      to: 100,
      wavelength: 20,
      rotStep: 0,
    });
    const faded = {
      ...base,
      solidFrom: 40,
      solid: 60,
      maskPattern: { ...DEFAULT_PATTERN, scale: 6, softness: 60 },
    };
    const H = 60;
    let checked = 0;
    const seen = new Set<number>();
    for (const cell of [0, 1, 2, 3, 4]) {
      for (const layer of [0, 1, 2]) {
        const ratios: number[] = [];
        for (let a = 0; a < 20; a++) {
          const u = (cell + 0.05 + 0.9 * (a / 19)) / 5;
          const z = layer * 20 + 1 + (18 * ((a * 7) % 20)) / 19;
          const c = ctx({ u, t: u, z, H, v: z / H, ang: (u - 0.5) * 2 * Math.PI, rad: 20 });
          const plain = radialOffset([base], c);
          if (plain < 0.3) continue;
          ratios.push(radialOffset([faded], c) / plain);
        }
        if (ratios.length < 3) continue;
        checked++;
        seen.add(Math.round(ratios[0] * 20));
        expect(Math.max(...ratios) - Math.min(...ratios)).toBeLessThan(1e-6);
      }
    }
    expect(checked).toBeGreaterThan(5);
    expect(seen.size).toBeGreaterThan(2); // different outdents do get different strengths
  });
});

describe('mask by layer above', () => {
  const ctx = (t: number, z = 30): TexCtx => ({
    z,
    H: 60,
    t,
    arc: t * 100,
    zStart: 0,
    fadeIn: 0,
    lh: 1,
    u: t,
    v: z / 60,
    ang: t * 2 * Math.PI - Math.PI,
    rad: 20,
  });
  const full = { from: 0, to: 100, solidFrom: 0, solid: 100 };
  it('applies a wave only where the outdent above is', () => {
    const outdent = {
      ...newTexture('ledge'),
      ...full,
      id: 'o',
      amplitude: 5,
      count: 1,
      wavelength: 60,
      curveV: [
        [0, 1],
        [1, 1],
      ] as [number, number][],
      curveA: [
        [0, 0],
        [0.4, 0],
        [0.5, 1],
        [0.6, 0],
        [1, 0],
      ] as [number, number][],
    };
    const wave = {
      ...newTexture('wave'),
      ...full,
      id: 'w',
      amplitude: 1,
      count: 40,
      wavelength: 0,
      blend: 'clip' as const,
    };
    const both = [outdent, wave];
    // far from the outdent (t = 0.1): no outdent, so no wave either
    expect(radialOffset(both, ctx(0.1))).toBeCloseTo(0, 6);
    // at the outdent the wave adds on top of it, as strongly as the outdent is there
    const mid = ctx(0.5 + 1 / 160); // a wave crest (sin = 1 at count 40)
    const alone = radialOffset([outdent], mid);
    expect(alone).toBeGreaterThan(4);
    expect(radialOffset(both, mid)).toBeCloseTo(alone + alone / 5, 3);
  });
  it('inverted: applies a wave only where the outdent above is not', () => {
    const outdent = {
      ...newTexture('ledge'),
      ...full,
      id: 'o',
      amplitude: 5,
      count: 1,
      wavelength: 60,
      curveV: [
        [0, 1],
        [1, 1],
      ] as [number, number][],
      curveA: [
        [0, 0],
        [0.4, 0],
        [0.5, 1],
        [0.6, 0],
        [1, 0],
      ] as [number, number][],
    };
    const wave = {
      ...newTexture('wave'),
      ...full,
      id: 'w',
      amplitude: 1,
      count: 40,
      wavelength: 0,
      blend: 'clipOut' as const,
    };
    // far from the outdent: the wave on its own (a crest at t = 1/160 + k/40)
    const far = ctx(0.1 + 1 / 160);
    expect(radialOffset([outdent, wave], far)).toBeCloseTo(radialOffset([wave], far), 6);
    // right in the outdent's middle (full strength) there is no wave
    const mid = ctx(0.5);
    expect(radialOffset([outdent, wave], mid)).toBeCloseTo(radialOffset([outdent], mid), 3);
  });
  it('places blobs only where the layer above is', () => {
    const band = {
      ...newTexture('wave'),
      id: 'b',
      ...full,
      from: 50,
      to: 100,
      solidFrom: 50,
      solid: 100,
      amplitude: 1,
    };
    const blobs = {
      ...newTexture('blobs'),
      ...full,
      id: 'x',
      count: 10,
      amplitude: 1,
      wavelength: 0,
      blend: 'clip' as const,
    };
    const dwellAt = (z: number) => {
      let sum = 0;
      for (let k = 0; k < 200; k++) sum += dwellSeconds([band, blobs], ctx(k / 200, z), 1, 1 / 200);
      return sum;
    };
    expect(dwellAt(20)).toBe(0); // below the band
    expect(dwellAt(40)).toBeGreaterThan(0); // inside it (where the wave is not at zero)
  });
});
