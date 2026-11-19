import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_FLOOR, FEATURE_WALL, type SliceSettings } from '../src/core/types';
import { newTexture } from '../src/domain/print';
import { lathe } from '../src/core/samples';
import { cylinder, testSettings } from './helpers';

/** Closed prism of a plus shape: a centre square (half width a) with four arms out to `len`. */
export function plusPrism(a = 8, len = 30, h = 20): Float32Array {
  const out: number[] = [];
  const quad = (p: number[][], flip: boolean) => {
    const [A, B, C, D] = flip ? [p[0], p[3], p[2], p[1]] : p;
    out.push(...A, ...B, ...C, ...A, ...C, ...D);
  };
  const rects: [number, number, number, number][] = [
    [-a, -a, a, a],
    [a, -a, len, a],
    [-len, -a, -a, a],
    [-a, a, a, len],
    [-a, -len, a, -a],
  ];
  for (const [x0, y0, x1, y1] of rects) {
    quad(
      [
        [x0, y0, 0],
        [x0, y1, 0],
        [x1, y1, 0],
        [x1, y0, 0],
      ],
      false,
    );
    quad(
      [
        [x0, y0, h],
        [x1, y0, h],
        [x1, y1, h],
        [x0, y1, h],
      ],
      false,
    );
  }
  // outer walls, one quad per outline edge (outline of the plus, counter-clockwise)
  const o: [number, number][] = [
    [a, -len],
    [a, -a],
    [len, -a],
    [len, a],
    [a, a],
    [a, len],
    [-a, len],
    [-a, a],
    [-len, a],
    [-len, -a],
    [-a, -a],
    [-a, -len],
  ];
  for (let i = 0; i < o.length; i++) {
    const [x0, y0] = o[i];
    const [x1, y1] = o[(i + 1) % o.length];
    quad(
      [
        [x0, y0, 0],
        [x1, y1, 0],
        [x1, y1, h],
        [x0, y0, h],
      ],
      false,
    );
  }
  return Float32Array.from(out);
}

const inPlus = (x: number, y: number, a: number, len: number, tol: number) =>
  Math.abs(x) <= len + tol &&
  Math.abs(y) <= len + tol &&
  (Math.abs(x) <= a + tol || Math.abs(y) <= a + tol);

describe('floor on a concave shape', () => {
  for (const pattern of ['insets', 'spiral', 'lines', 'grid'] as const) {
    it(`${pattern}: stays inside the plus and fills it`, () => {
      const a = 8;
      const len = 30;
      const s = testSettings({ floorLayers: 3, floorPattern: pattern, floorSpacingPct: 100 });
      const r = runPipeline(plusPrism(a, len), s);
      let n = 0;
      let outside = 0;
      for (let i = 0; i < r.count; i++) {
        if (r.feature[i] !== FEATURE_FLOOR) continue;
        n++;
        if (!inPlus(r.xyz[3 * i], r.xyz[3 * i + 1], a, len, 0.05)) outside++;
      }
      expect(n).toBeGreaterThan(40);
      expect(outside).toBe(0);
      expect(r.warnings.filter((w) => w.startsWith('Path leaves'))).toEqual([]);
    });
  }
});

describe('inset floor leaves no gap', () => {
  const cover = (
    mesh: Float32Array,
    inside: (x: number, y: number) => boolean,
    label: string,
    floorPattern: SliceSettings['floorPattern'] = 'insets',
  ) => {
    const s = testSettings({
      floorLayers: 2,
      floorPattern,
      floorSpacingPct: 100,
      segLen: 0.5,
    });
    const r = runPipeline(mesh, s);
    const spacing = 4 * 1.0; // nominal bead width of the test settings x 100 %
    // distance to the extruded segments (straight loop edges have only two points)
    const segs: [number, number, number, number][] = [];
    for (let i = 1; i < r.count; i++)
      if (
        (r.feature[i] === FEATURE_FLOOR || r.feature[i] === FEATURE_WALL) &&
        Math.abs(r.xyz[3 * i + 2] - 2) < 1e-6 &&
        Math.abs(r.xyz[3 * i - 1] - 2) < 1e-6
      )
        segs.push([r.xyz[3 * i - 3], r.xyz[3 * i - 2], r.xyz[3 * i], r.xyz[3 * i + 1]]);
    const dist = (x: number, y: number, [ax, ay, bx, by]: number[]) => {
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    };
    let worst = 0;
    for (let x = -28; x <= 28; x += 1)
      for (let y = -28; y <= 28; y += 1) {
        if (!inside(x, y)) continue;
        let d = Infinity;
        for (const sg of segs) d = Math.min(d, dist(x, y, sg));
        worst = Math.max(worst, d);
      }
    expect(worst, label).toBeLessThan(spacing * 0.6 + 0.6);
  };
  it('fills the middle of a big disc', () => {
    cover(
      lathe(() => 26, 20, 10, 128),
      (x, y) => Math.hypot(x, y) < 24,
      'disc',
    );
  });
  it('spiral: fills a disc out to the wall (no line missing on the outside)', () => {
    for (const z of [0, 1])
      cover(
        lathe(() => 26 + z * 0.3, 20, 10, 128),
        (x, y) => Math.hypot(x, y) < 25,
        `spiral disc ${z}`,
        'spiral',
      );
  });
  it('fills the middle of the plus shape', () => {
    cover(
      plusPrism(8, 30),
      (x, y) => (Math.abs(x) < 6 || Math.abs(y) < 6) && Math.abs(x) < 28 && Math.abs(y) < 28,
      'plus',
    );
  });
});

describe('floor follows the textured wall', () => {
  it('fills out to a wave pushed outwards', () => {
    const wave = { ...newTexture('wave'), amplitude: 5, count: 6, wavelength: 0 };
    const reach = (textures: SliceSettings['textures']) => {
      const r = runPipeline(
        cylinder(25, 30),
        testSettings({ floorLayers: 2, floorPattern: 'insets', textures }),
      );
      let max = 0;
      for (let i = 0; i < r.count; i++)
        if (r.feature[i] === FEATURE_FLOOR)
          max = Math.max(max, Math.hypot(r.xyz[3 * i], r.xyz[3 * i + 1]));
      return max;
    };
    expect(reach([])).toBeLessThan(25);
    expect(reach([wave])).toBeGreaterThan(26); // wave peaks at 30 mm, minus one inset spacing
  });
});
