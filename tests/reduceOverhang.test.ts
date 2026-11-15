import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { leanLimit, reduceRing } from '../src/core/textures/overhangReduce';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_WALL, type TextureLayer } from '../src/core/types';
import { newTexture } from '../src/domain/print';
import { testSettings } from './helpers';

/** steepest lean (out or in) of the printed wall, degrees */
function maxOutward(r: ReturnType<typeof runPipeline>): number {
  let m = 0;
  for (let i = 0; i < r.count; i++)
    if (r.feature[i] === FEATURE_WALL) m = Math.max(m, r.overhang[i]);
  return m;
}

const tex = (type: TextureLayer['type'], o: Partial<TextureLayer> = {}): TextureLayer => ({
  ...newTexture(type),
  ...o,
});

// a bowl that flares out at ~55° from vertical
const bowl = () => lathe((z) => 30 + z * 1.4, 60, 60, 96);
const cylinder = () => lathe(() => 40, 60, 60, 96);

describe('reduceRing', () => {
  const o = { angle: 45, strength: 1, smooth: 0, inward: false };
  const lim = leanLimit(45, 2); // 2 mm over a 2 mm layer

  it('pulls points that lean out too far back to the angle', () => {
    expect(lim).toBeCloseTo(2, 9);
    const out = new Float64Array(64).fill(5);
    const c = reduceRing(out, lim, lim, null, 4, o);
    for (const v of c) expect(v).toBeCloseTo(-3, 9);
    expect(reduceRing(out, lim, lim, null, 4, { ...o, strength: 0.5 })[0]).toBeCloseTo(-1.5, 9);
    // leaning in is left alone unless asked for
    const inw = new Float64Array(64).fill(-5);
    expect(reduceRing(inw, lim, lim, null, 4, o)[0]).toBe(0);
    expect(reduceRing(inw, lim, lim, null, 4, { ...o, inward: true })[0]).toBeCloseTo(3, 9);
    // nothing below: left alone
    expect(reduceRing(new Float64Array(8).fill(NaN), lim, lim, null, 4, o)[0]).toBe(0);
  });

  it('spreads a correction along the ring without weakening it', () => {
    const out = new Float64Array(100);
    out[50] = 5;
    const sharp = reduceRing(out, lim, lim, null, 1, o);
    const soft = reduceRing(out, lim, lim, null, 1, { ...o, smooth: 10 });
    expect(sharp[50]).toBeCloseTo(-3, 9);
    expect(sharp[47]).toBe(0);
    expect(soft[50]).toBeLessThanOrEqual(-3 + 1e-9);
    expect(soft[47]).toBeLessThan(0); // neighbours lean in too
    expect(soft[30]).toBe(0);
    // a weight of 0 keeps a point where it is
    const w = new Float64Array(100).fill(1);
    w[50] = 0;
    expect(reduceRing(out, lim, lim, w, 1, o)[50]).toBe(0);
  });
});

describe('reduce overhangs of the model', () => {
  it('limits the overhang of a flaring bowl', () => {
    const s = testSettings({ floorLayers: 0, overhangMax: 90 });
    const plain = maxOutward(runPipeline(bowl(), s));
    expect(plain).toBeGreaterThan(50);
    const r = runPipeline(bowl(), { ...s, ohReduce: true, ohAngle: 30, ohStrength: 100 });
    expect(maxOutward(r)).toBeLessThan(31);
    // the rim ends up narrower than modelled
    const top = (res: ReturnType<typeof runPipeline>) => {
      let m = 0;
      for (let i = 0; i < res.count; i++)
        m = Math.max(m, Math.hypot(res.xyz[3 * i], res.xyz[3 * i + 1]));
      return m;
    };
    expect(top(r)).toBeLessThan(top(runPipeline(bowl(), s)) - 10);
  });
});

describe('Reduce overhangs texture', () => {
  it('keeps the model’s own lean', () => {
    const s0 = testSettings({ floorLayers: 0, overhangMax: 90 });
    const plain = runPipeline(bowl(), s0);
    const r = runPipeline(bowl(), {
      ...s0,
      textures: [tex('reduce', { ohAngle: 20, ohInward: true })],
    });
    let d = 0;
    for (let i = 0; i < Math.min(plain.count, r.count); i++)
      d = Math.max(
        d,
        Math.hypot(plain.xyz[3 * i] - r.xyz[3 * i], plain.xyz[3 * i + 1] - r.xyz[3 * i + 1]),
      );
    expect(d).toBeLessThan(1e-6);
  });

  const s = testSettings({ floorLayers: 1, overhangMax: 90 });
  // steep horizontal ridges: 6 mm in and out every 12 mm of height
  const ridges = tex('zigzag', { amplitude: 6, count: 0, wavelength: 12 });

  it('smooths what the textures above it made', () => {
    const before = maxOutward(runPipeline(cylinder(), { ...s, textures: [ridges] }));
    const after = maxOutward(
      runPipeline(cylinder(), {
        ...s,
        textures: [ridges, tex('reduce', { ohAngle: 30, ohSmooth: 0, ohInward: true })],
      }),
    );
    expect(before).toBeGreaterThan(55);
    expect(after).toBeLessThan(31);
  });

  it('lets textures below it lean out again', () => {
    const after = maxOutward(
      runPipeline(cylinder(), {
        ...s,
        textures: [tex('reduce', { ohAngle: 30, ohSmooth: 0 }), ridges],
      }),
    );
    expect(after).toBeGreaterThan(55);
  });

  it('acts only in its height range', () => {
    const r = runPipeline(cylinder(), {
      ...s,
      textures: [
        ridges,
        tex('reduce', { ohAngle: 30, ohSmooth: 0, ohInward: true, from: 0, to: 50, solid: 50 }),
      ],
    });
    let low = 0;
    let high = 0;
    for (let i = 0; i < r.count; i++) {
      if (r.feature[i] !== FEATURE_WALL) continue;
      if (r.xyz[3 * i + 2] < 25) low = Math.max(low, r.overhang[i]);
      if (r.xyz[3 * i + 2] > 35) high = Math.max(high, r.overhang[i]);
    }
    expect(low).toBeLessThan(31);
    expect(high).toBeGreaterThan(55);
  });
});
