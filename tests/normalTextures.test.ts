import { describe, expect, it } from 'vitest';
import { lathe } from '../src/core/samples';
import { runPipeline } from '../src/core/toolpath/pipeline';
import {
  FEATURE_INFILL,
  FEATURE_TOP,
  FEATURE_TRAVEL,
  FEATURE_WALL,
  type TextureLayer,
} from '../src/core/types';
import { newTexture } from '../src/domain/print';
import { testSettings } from './helpers';

/** even-odd point in polygon */
function inside(x: number, y: number, poly: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// a square prism (a "box" STL): twist and textures are easy to see on its corners
const box = lathe(() => 25, 40, 80, 4);

const types: TextureLayer['type'][] = [
  'twist',
  'wave',
  'zigzag',
  'fuzzy',
  'ribs',
  'blobs',
  'flow',
  'offset',
  'ledge',
  'sling',
  'reduce',
];

describe('textures with standard layers, infill and solid top layers', () => {
  for (const type of types)
    it(`${type}: infill and top stay inside the printed walls`, () => {
      const strong: Partial<Record<TextureLayer['type'], number>> = {
        twist: 90,
        wave: 4,
        zigzag: 4,
        ribs: 4,
        offset: -4,
        fuzzy: 2,
      };
      const tex = { ...newTexture(type), ...(strong[type] ? { amplitude: strong[type] } : {}) };
      const s = testSettings({
        mode: 'normal',
        topCurves: 'closed',
        floorLayers: 2,
        infillDensity: 20,
        topLayers: 2,
        wallCount: 1,
        textures: [tex],
      });
      const r = runPipeline(box, s);
      // walls per layer height
      const walls = new Map<number, [number, number][]>();
      for (let i = 0; i < r.count; i++)
        if (r.feature[i] === FEATURE_WALL) {
          const z = Math.round(r.xyz[3 * i + 2] * 100);
          if (!walls.has(z)) walls.set(z, []);
          walls.get(z)!.push([r.xyz[3 * i], r.xyz[3 * i + 1]]);
        }
      let fill = 0;
      let outside = 0;
      let tops = 0;
      for (let i = 0; i < r.count; i++) {
        const f = r.feature[i];
        if (f !== FEATURE_INFILL && f !== FEATURE_TOP) continue;
        if (r.feature[i - 1] === FEATURE_TRAVEL) continue;
        const z = Math.round(r.xyz[3 * i + 2] * 100);
        const poly = walls.get(z);
        if (!poly) continue;
        fill++;
        if (f === FEATURE_TOP) tops++;
        if (!inside(r.xyz[3 * i], r.xyz[3 * i + 1], poly)) outside++;
      }
      expect(fill).toBeGreaterThan(15);
      expect(tops).toBeGreaterThan(2);
      expect(outside / fill).toBeLessThan(0.01);
    });
});

describe('every texture on an STL box in every mode', () => {
  const all = types.map((t) => newTexture(t)).concat([newTexture('decal')]);
  for (const mode of ['spiral', 'layered', 'normal'] as const)
    for (const topCurves of ['closed', 'open', 'follow'] as const)
      it(`${mode} / ${topCurves}: slices with all textures, finite and on the bed`, () => {
        const r = runPipeline(
          box,
          testSettings({
            mode,
            topCurves,
            floorLayers: 2,
            infillDensity: 15,
            topLayers: 2,
            textures: all,
          }),
        );
        expect(r.count).toBeGreaterThan(100);
        for (let i = 0; i < 3 * r.count; i++) expect(Number.isFinite(r.xyz[i])).toBe(true);
        expect(r.warnings.some((w) => /^Path leaves/.test(w))).toBe(false);
      });
});
