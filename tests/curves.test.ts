import { describe, expect, it } from 'vitest';
import { curvesFileSize, curvesGlb, curvesObj, toolpathCurves } from '../src/core/export/curves';
import { newTexture } from '../src/domain/print';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { FEATURE_FLOOR, FEATURE_WALL } from '../src/core/types';
import { cylinder, testSettings } from './helpers';

describe('toolpath as curves for Grasshopper', () => {
  const s = testSettings({ floorLayers: 2, mode: 'spiral' });
  const res = runPipeline(cylinder(25, 20), s);
  const { curves } = toolpathCurves(res, s.layerHeight, s.extrusionRate);
  const walls = curves.filter((c) => c.feature === FEATURE_WALL);

  it('splits the spiral into one wall curve per print layer', () => {
    const layers = new Set(walls.map((c) => c.layer));
    // roughly one per layer (the first and last may be partial)
    expect(walls.length).toBeGreaterThanOrEqual(layers.size);
    expect(walls.length).toBeLessThanOrEqual(layers.size + 2);
    expect(layers.size).toBeGreaterThanOrEqual(8);
    for (const c of walls) {
      // every point of a curve belongs to its layer (the first is shared with the previous one)
      for (let i = 5; i < c.pts.length; i += 3)
        expect(Math.ceil(c.pts[i] / s.layerHeight - 1e-6)).toBe(c.layer);
    }
  });

  it('keeps the floor apart and continues each wall curve from the previous one', () => {
    expect(curves.some((c) => c.feature === FEATURE_FLOOR)).toBe(true);
    // (the floor's own perimeter is drawn as wall, then a travel move: look above the floor)
    const spiral = walls.filter((c) => c.layer > s.floorLayers + 1);
    expect(spiral.length).toBeGreaterThan(4);
    for (let k = 1; k < spiral.length; k++) {
      const a = spiral[k - 1].pts;
      const b = spiral[k].pts;
      const gap = Math.hypot(
        a[a.length - 3] - b[0],
        a[a.length - 2] - b[1],
        a[a.length - 1] - b[2],
      );
      expect(gap).toBeLessThan(1e-4);
    }
  });
});

describe('curves in other formats', () => {
  const s = testSettings({
    floorLayers: 2,
    textures: [{ ...newTexture('blobs'), count: 8, amplitude: 1, wavelength: 10 }],
  });
  const res = runPipeline(cylinder(25, 20), s);
  const c = toolpathCurves(res, s.layerHeight, s.extrusionRate);

  it('OBJ: one polyline (l) per curve, named by part and layer, blobs as points', () => {
    const text = curvesObj(c, true);
    const lines = text.split('\n');
    expect(lines.filter((l) => l.startsWith('l ')).length).toBe(c.curves.length);
    expect(lines).toContain('o Wall 5');
    expect(lines).toContain('g Floor');
    const p = lines.find((l) => l.startsWith('p '))!;
    expect(p.split(' ').length - 1).toBe(c.blobs.length);
    expect(c.blobs.length).toBeGreaterThan(5);
    // every index points at an existing vertex
    const verts = lines.filter((l) => l.startsWith('v ')).length;
    for (const l of lines.filter((x) => x.startsWith('l ')))
      for (const id of l.split(' ').slice(1)) expect(Number(id)).toBeLessThanOrEqual(verts);
    expect(Math.abs(text.length - curvesFileSize(c, true, 'obj')) / text.length).toBeLessThan(0.35);
  });

  it('GLB: line strips in nodes per part, blobs as a point cloud', () => {
    const f = curvesGlb(c, true);
    const dv = new DataView(f.buffer);
    const jl = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(f.subarray(20, 20 + jl)));
    const names = json.nodes.map((n: { name: string }) => n.name);
    expect(names).toEqual(expect.arrayContaining(['Floor', 'Wall', 'Blobs']));
    const wall = json.meshes.find((m: { name: string }) => m.name === 'Wall');
    expect(wall.primitives.every((p: { mode: number }) => p.mode === 3)).toBe(true);
    const total = json.meshes.reduce(
      (n: number, m: { primitives: unknown[] }) => n + m.primitives.length,
      0,
    );
    expect(total).toBe(c.curves.length + 1);
    expect(Math.abs(f.length - curvesFileSize(c, true, 'glb')) / f.length).toBeLessThan(0.2);
  });
});
