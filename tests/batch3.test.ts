import { describe, expect, it } from 'vitest';
import { buildGcode } from '../src/core/gcode/gcode';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { DEFAULT_PATTERN, patternMask } from '../src/core/textures/noise';
import { scaleTextureLengths } from '../src/core/textures/scaleTextures';
import { DEFAULT_PLACEMENT } from '../src/core/textures/placement';
import { radialOffset, type TexCtx } from '../src/core/textures/textures';
import { newTexture } from '../src/domain/print';
import { useSettingsStore } from '../src/store/settingsStore';
import { LOAD_DROP, LOAD_REF, overhangLimitAt } from '../src/components/viewport/toolpathColors';
import { cylinder, testSettings } from './helpers';

const ctx = (z: number, u = 0.5): TexCtx => ({
  z,
  H: 100,
  t: u,
  arc: 0,
  zStart: 0,
  fadeIn: 0,
  lh: 1,
  u,
  v: z / 100,
  ang: u * 2 * Math.PI,
  rad: 30,
});

describe('scale textures with the model', () => {
  it('scales lengths, keeps counts, angles and percentages', () => {
    const wave = { ...newTexture('wave'), amplitude: 2, wavelength: 10, count: 8 };
    const w2 = scaleTextureLengths(wave, 2);
    expect(w2.amplitude).toBe(4);
    expect(w2.wavelength).toBe(20);
    expect(w2.count).toBe(8);
    expect(w2.from).toBe(wave.from);
    const twist = { ...newTexture('twist'), amplitude: 90 };
    expect(scaleTextureLengths(twist, 2).amplitude).toBe(90); // degrees
    const place = { ...DEFAULT_PLACEMENT, zc: 50, width: 40, hgt: 30, angle: 45 };
    const pic = {
      ...newTexture('offset'),
      pattern: { ...DEFAULT_PATTERN, kind: 'image' as const, place },
    };
    const p2 = scaleTextureLengths(pic, 1.5).pattern!.place!;
    expect([p2.zc, p2.width, p2.hgt, p2.angle]).toEqual([75, 60, 45, 45]);
    const sling = { ...newTexture('sling'), width: 10 };
    expect(scaleTextureLengths(sling, 2).width).toBe(20);
    const masked = { ...newTexture('fuzzy'), maskPattern: { ...DEFAULT_PATTERN, scale: 20 } };
    expect(scaleTextureLengths(masked, 0.5).maskPattern?.scale).toBe(10);
    expect(scaleTextureLengths(wave, 1)).toBe(wave);
  });
  it('the scale slider scales the textures when the option is on, not when off', () => {
    const st = useSettingsStore.getState();
    st.resetPrint();
    const id = st.addTexture('wave');
    st.patchTexture(id, { amplitude: 2, wavelength: 10 });
    st.setScale(200);
    let t = useSettingsStore.getState().textures[0];
    expect([t.amplitude, t.wavelength]).toEqual([4, 20]);
    st.setPrint({ scaleTextures: false });
    st.setScale(100);
    t = useSettingsStore.getState().textures[0];
    expect([t.amplitude, t.wavelength]).toEqual([4, 20]);
    expect(useSettingsStore.getState().print.scalePct).toBe(100);
  });
});

describe('overhang with the weight above', () => {
  it('is the full limit at the top and lower under more clay', () => {
    expect(overhangLimitAt(40, 100, 100, true)).toBe(40);
    expect(overhangLimitAt(40, 0, LOAD_REF, true)).toBeCloseTo(40 * (1 - LOAD_DROP));
    expect(overhangLimitAt(40, 0, 1000, true)).toBeCloseTo(40 * (1 - LOAD_DROP)); // capped
    expect(overhangLimitAt(40, 0, 1000, false)).toBe(40);
    const mid = overhangLimitAt(40, 25, 100, true);
    expect(mid).toBeLessThan(40);
    expect(mid).toBeGreaterThan(40 * (1 - LOAD_DROP));
  });
});

describe('pause after the floor', () => {
  it('lifts at the lift speed and comes back slowly for the last mm', () => {
    const s = testSettings({
      floorLayers: 2,
      pauseAfterFloor: true,
      pauseSeconds: 5,
      pauseLift: 100,
      pauseLiftSpeed: 80,
    });
    const g = buildGcode(runPipeline(cylinder(20, 20), s), s);
    const at = g.indexOf('; pause after floor');
    expect(at).toBeGreaterThan(0);
    const block = g
      .slice(at, at + 200)
      .split('\n')
      .slice(1, 5);
    expect(block[0]).toMatch(/F4800$/);
    expect(block[2]).toMatch(/F4800$/);
    expect(block[3]).toMatch(/F600$/);
  });
});

describe('offset everywhere', () => {
  it('the everywhere pattern is 1 everywhere', () => {
    const p = { ...DEFAULT_PATTERN, kind: 'everywhere' as const };
    for (const z of [0, 33, 90])
      expect(patternMask(p, { ang: z, rad: 30, z, H: 100, u: z / 100, v: z / 100 })).toBe(1);
  });
  it('moves the whole wall, and only where painted', () => {
    const p = { ...DEFAULT_PATTERN, kind: 'everywhere' as const };
    const t = { ...newTexture('offset'), amplitude: 2, pattern: p };
    expect(radialOffset([t], ctx(40))).toBeCloseTo(2, 6);
    // painted on the left half of the unwrapped wall only
    const W = 64;
    const data = new Uint8Array(W * W);
    for (let y = 0; y < W; y++) for (let x = 0; x < W / 2; x++) data[y * W + x] = 255;
    const masked = { ...t, mask: { width: W, height: W, data } };
    expect(radialOffset([masked], ctx(40, 0.2))).toBeCloseTo(2, 1);
    expect(radialOffset([masked], ctx(40, 0.8))).toBeCloseTo(0, 6);
  });
});

describe('a picture offset with a painted mask', () => {
  it('the mask limits it', () => {
    const img = { width: 2, height: 2, data: new Uint8Array([255, 255, 255, 255]) };
    const place = { ...DEFAULT_PLACEMENT, zc: 40, width: 400, hgt: 60, angle: 0 };
    const decal = {
      ...newTexture('offset'),
      amplitude: 2,
      pattern: { ...DEFAULT_PATTERN, kind: 'image' as const, place },
      patternImage: img,
    };
    const W = 64;
    const none = { width: W, height: W, data: new Uint8Array(W * W) };
    const full = { width: W, height: W, data: new Uint8Array(W * W).fill(255) };
    const at = ctx(40, 0);
    const free = radialOffset([decal], at);
    expect(Math.abs(free)).toBeGreaterThan(0.5);
    expect(radialOffset([{ ...decal, mask: full }], at)).toBeCloseTo(free, 6);
    expect(radialOffset([{ ...decal, mask: none }], at)).toBeCloseTo(0, 6);
  });
});
