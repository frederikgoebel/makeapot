import { describe, expect, it } from 'vitest';
import { buildBeadArrays } from '../src/core/beadArrays';
import {
  exportFile,
  exportGeometry,
  exportSize,
  exportTriangles,
  type ExportOptions,
} from '../src/core/export/previewExport';
import { runPipeline } from '../src/core/toolpath/pipeline';
import { newTexture } from '../src/domain/print';
import { cylinder, testSettings } from './helpers';

describe('download preview model', () => {
  const s = testSettings({
    floorLayers: 0,
    textures: [{ ...newTexture('blobs'), count: 8, amplitude: 1, wavelength: 10 }],
  });
  const res = runPipeline(cylinder(25, 20), s);
  const bead = buildBeadArrays(res, s.layerHeight);
  const opts = (o: Partial<ExportOptions>): ExportOptions => ({
    detail: 3,
    blobs: true,
    blobsAs: 'spheres',
    format: 'stl',
    ...o,
  });
  const geo = (o: ExportOptions) => exportGeometry(res, bead, o, s.extrusionRate, s.layerHeight);

  it('has blobs to export in this test print', () => {
    expect(geo(opts({})).blobs.radius.length).toBeGreaterThan(5);
  });

  it('gets lighter with lower detail', () => {
    const tris = [1, 2, 3, 4, 5].map((detail) =>
      exportTriangles(geo(opts({ detail })), opts({ detail })),
    );
    for (let i = 1; i < tris.length; i++) expect(tris[i]).toBeGreaterThan(tris[i - 1]);
  });

  it('writes an STL of the size it announced, blobs merged in as spheres', () => {
    const o = opts({ format: 'stl' });
    const g = geo(o);
    const f = exportFile(g, o);
    expect(f.length).toBe(exportSize(g, o));
    const tris = new DataView(f.buffer).getUint32(80, true);
    expect(tris).toBe(exportTriangles(g, o));
    const without = opts({ format: 'stl', blobs: false });
    expect(exportTriangles(geo(without), without)).toBeLessThan(tris);
  });

  it('writes an OBJ with a beads and a blobs object (blobs as points)', () => {
    const o = opts({ format: 'obj', blobsAs: 'points' });
    const g = geo(o);
    const text = new TextDecoder().decode(exportFile(g, o));
    expect(text).toMatch(/^o beads$/m);
    expect(text).toMatch(/^o blobs$/m);
    const points = text.split('\n').filter((l) => l.startsWith('p ')).length;
    expect(points).toBe(g.blobs.radius.length);
    const size = exportSize(g, o);
    expect(Math.abs(text.length - size) / text.length).toBeLessThan(0.35);
  });

  it('writes a valid GLB with beads and blobs nodes', () => {
    const o = opts({ format: 'glb' });
    const g = geo(o);
    const f = exportFile(g, o);
    const dv = new DataView(f.buffer);
    expect(dv.getUint32(0, true)).toBe(0x46546c67);
    expect(dv.getUint32(8, true)).toBe(f.length);
    const jsonLen = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(f.subarray(20, 20 + jsonLen)));
    expect(json.nodes.map((n: { name: string }) => n.name)).toEqual(['beads', 'blobs']);
    // the binary chunk holds everything the buffer views point at
    const binLen = dv.getUint32(20 + jsonLen, true);
    expect(binLen).toBeGreaterThanOrEqual(json.buffers[0].byteLength);
    for (const v of json.bufferViews)
      expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(binLen);
    // metres, Y up: the 20 mm tall cylinder is 0.02 m high
    const posAcc = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    expect(posAcc.max[1]).toBeGreaterThan(0.015);
    expect(posAcc.max[1]).toBeLessThan(0.03);
    expect(Math.abs(f.length - exportSize(g, o)) / f.length).toBeLessThan(0.2);
  });
});
