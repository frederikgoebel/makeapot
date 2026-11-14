import { describe, expect, it } from 'vitest';
import { radialOffset, type TexCtx } from '../src/core/textures/textures';
import { DEFAULT_PATTERN } from '../src/core/textures/noise';
import { readProject, writeProject } from '../src/domain/project';
import { BUILTIN_PROFILES } from '../src/domain/profiles';
import { DEFAULT_PRINT, newTexture } from '../src/domain/print';
import { cylinder } from './helpers';

const ctx = (z: number): TexCtx => ({
  z,
  H: 100,
  t: 0,
  arc: 0,
  zStart: 0,
  fadeIn: 0,
  lh: 1,
  u: 0.5,
  v: z / 100,
  ang: 0,
  rad: 30,
});

describe('offset texture', () => {
  // horizontal stripes (turned 90 degrees: they change along the height), 10 mm period
  const stripes = {
    ...DEFAULT_PATTERN,
    kind: 'stripes' as const,
    scale: 10,
    rotate: 90,
    coverage: 50,
    softness: 0,
  };
  it('moves the wall out where the pattern is full and leaves it where it is empty', () => {
    const t = { ...newTexture('offset'), amplitude: 3, pattern: stripes };
    const values = Array.from({ length: 40 }, (_, i) => radialOffset([t], ctx(10 + i * 0.5)));
    expect(Math.max(...values)).toBeCloseTo(3, 1);
    expect(Math.min(...values)).toBeCloseTo(0, 1);
  });
  it('moves it in with a negative offset', () => {
    const t = { ...newTexture('offset'), amplitude: -2, pattern: stripes };
    const values = Array.from({ length: 40 }, (_, i) => radialOffset([t], ctx(10 + i * 0.5)));
    expect(Math.min(...values)).toBeCloseTo(-2, 1);
    expect(Math.max(...values)).toBeLessThanOrEqual(1e-9);
  });
  it('does nothing with an image pattern that has no picture yet', () => {
    const t = {
      ...newTexture('offset'),
      amplitude: 3,
      pattern: { ...stripes, kind: 'image' as const },
    };
    expect(radialOffset([t], ctx(30))).toBe(0);
  });
  it('keeps its picture in a saved project', () => {
    const t = newTexture('offset');
    const pic = { width: 2, height: 1, data: Uint8Array.from([0, 255]) };
    const back = readProject(
      writeProject({
        name: 'p',
        raw: cylinder(10, 20),
        shape: null,
        profiles: {
          printer: BUILTIN_PROFILES.printer[0],
          nozzle: BUILTIN_PROFILES.nozzle[0],
          clay: BUILTIN_PROFILES.clay[0],
        },
        print: DEFAULT_PRINT,
        textures: [t],
        masks: {},
        images: { [`${t.id}~pat`]: pic },
      }),
    );
    expect(back.images[`${t.id}~pat`]?.data).toEqual(pic.data);
    expect(back.textures[0].pattern?.kind).toBe(DEFAULT_PATTERN.kind);
  });
});
