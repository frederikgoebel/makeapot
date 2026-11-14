import { describe, expect, it } from 'vitest';
import {
  coerceShape,
  cornerAt,
  cornersMixed,
  insertVert,
  makeSection,
  shapeMesh,
  removeVert,
  sectionOutline,
  setCornerAt,
  type Vec,
} from '../src/core/shape/shape';

const square: Vec[] = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20],
];

describe('per-point corner radius', () => {
  it('rounds only the point that has a radius', () => {
    const s = setCornerAt(makeSection(0, square, 0), 2, 10);
    expect(cornersMixed(s)).toBe(true);
    const out = sectionOutline(s);
    // the other three corners stay sharp
    for (const c of [square[0], square[1], square[3]])
      expect(out.some(([x, y]) => x === c[0] && y === c[1])).toBe(true);
    // corner 2 is cut: no point at (20, 20) and the arc passes 10 * (1 - 1/sqrt2) inside it
    expect(out.some(([x, y]) => x === 20 && y === 20)).toBe(false);
    const nearest = Math.min(...out.map(([x, y]) => Math.hypot(x - 20, y - 20)));
    // (nearest arc vertex: the arc is a polyline)
    expect(nearest).toBeGreaterThan(10 * Math.SQRT2 - 10 - 0.01);
    expect(nearest).toBeLessThan(10 * Math.SQRT2 - 10 + 0.3);
  });

  it('keeps the radii with their points when points are added or removed', () => {
    let s = setCornerAt(makeSection(0, square, 3), 2, 10);
    s = insertVert(s, 0, [0, -25]);
    expect(s.verts.length).toBe(5);
    expect(cornerAt(s, 3)).toBe(10);
    expect(cornerAt(s, 1)).toBe(3);
    s = removeVert(s, 1);
    expect(cornerAt(s, 2)).toBe(10);
    expect(s.corners?.length).toBe(4);
  });

  it('is not mixed when all points share one radius, and survives saving', () => {
    const s = { ...makeSection(0, square, 4), corners: [4, 4, 4, 4] };
    expect(cornersMixed(s)).toBe(false);
    const saved = JSON.parse(
      JSON.stringify({ sections: [setCornerAt(s, 1, 9), makeSection(50, square, 4)], twist: 0 }),
    );
    const back = coerceShape(saved);
    expect(cornerAt(back.sections[0], 1)).toBe(9);
    expect(cornerAt(back.sections[0], 0)).toBe(4);
  });
});

describe('caps of a deeply concave shape', () => {
  it('fill the outline exactly, all facing out (no fan folding over itself)', () => {
    // a C shape: the notch cuts past the middle
    const c: Vec[] = [
      [-30, -30],
      [30, -30],
      [30, -18],
      [-10, -18],
      [-10, 18],
      [30, 18],
      [30, 30],
      [-30, 30],
    ];
    const spec = { sections: [makeSection(0, c, 0), makeSection(40, c, 0)], twist: 0 };
    const mesh = shapeMesh(spec as never);
    let bottom = 0;
    let top = 0;
    for (let i = 0; i < mesh.length; i += 9) {
      const z = [mesh[i + 2], mesh[i + 5], mesh[i + 8]];
      const flat = z.every((v) => v === z[0]);
      if (!flat) continue;
      const a =
        ((mesh[i + 3] - mesh[i]) * (mesh[i + 7] - mesh[i + 1]) -
          (mesh[i + 4] - mesh[i + 1]) * (mesh[i + 6] - mesh[i])) /
        2;
      if (z[0] === 0) {
        expect(a).toBeLessThanOrEqual(1e-9); // facing down
        bottom -= a;
      } else {
        expect(a).toBeGreaterThanOrEqual(-1e-9); // facing up
        top += a;
      }
    }
    const area = 60 * 60 - 40 * 36;
    expect(bottom).toBeCloseTo(area, -1);
    expect(top).toBeCloseTo(area, -1);
  });
});
