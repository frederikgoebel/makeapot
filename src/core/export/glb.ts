/** One drawable part of a glTF node. mode: 4 triangles, 3 line strip, 0 points. */
export interface GlbPrimitive {
  /** mm, Z up (converted to metres, Y up) */
  pos: Float32Array;
  nor?: Float32Array;
  idx?: Uint32Array;
  mode: 0 | 3 | 4;
}
export interface GlbNode {
  name: string;
  primitives: GlbPrimitive[];
}

/**
 * Binary glTF (.glb) with one named node per part, in metres and Y up as glTF expects (the
 * slicer works in mm, Z up).
 */
export function writeGlb(nodesIn: GlbNode[]): Uint8Array {
  const parts: Uint8Array[] = [];
  let length = 0;
  const views: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const addView = (data: Uint8Array, target: number) => {
    const pad = (4 - (length % 4)) % 4;
    if (pad) {
      parts.push(new Uint8Array(pad));
      length += pad;
    }
    views.push({ buffer: 0, byteOffset: length, byteLength: data.byteLength, target });
    parts.push(data);
    length += data.byteLength;
    return views.length - 1;
  };
  // mm, Z up -> m, Y up: (x, y, z) -> (x, z, -y) / 1000
  const toGl = (p: Float32Array, scale: number) => {
    const o = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      o[i] = p[i] * scale;
      o[i + 1] = p[i + 2] * scale;
      o[i + 2] = -p[i + 1] * scale;
    }
    return o;
  };
  const vec3 = (data: Float32Array, withBounds: boolean) => {
    const view = addView(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 34962);
    const acc: Record<string, unknown> = {
      bufferView: view,
      componentType: 5126,
      count: data.length / 3,
      type: 'VEC3',
    };
    if (withBounds) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i++) {
        min[i % 3] = Math.min(min[i % 3], data[i]);
        max[i % 3] = Math.max(max[i % 3], data[i]);
      }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };
  const indices = (idx: Uint32Array) => {
    const view = addView(new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength), 34963);
    accessors.push({ bufferView: view, componentType: 5125, count: idx.length, type: 'SCALAR' });
    return accessors.length - 1;
  };
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [];
  for (const n of nodesIn) {
    const prims = n.primitives
      .filter((p) => p.pos.length > 0)
      .map((p) => {
        const attributes: Record<string, number> = { POSITION: vec3(toGl(p.pos, 0.001), true) };
        if (p.nor) attributes.NORMAL = vec3(toGl(p.nor, 1), false);
        const prim: Record<string, unknown> = { attributes, mode: p.mode, material: 0 };
        if (p.idx) prim.indices = indices(p.idx);
        return prim;
      });
    if (!prims.length) continue;
    meshes.push({ name: n.name, primitives: prims });
    nodes.push({ name: n.name, mesh: meshes.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'clay slicer' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials: [
      {
        name: 'clay',
        pbrMetallicRoughness: {
          baseColorFactor: [0.8, 0.62, 0.48, 1],
          metallicFactor: 0,
          roughnessFactor: 0.9,
        },
      },
    ],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: length }],
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (jsonBytes.length % 4)) % 4;
  if (jpad) {
    const j = new Uint8Array(jsonBytes.length + jpad).fill(0x20);
    j.set(jsonBytes);
    jsonBytes = j;
  }
  const binLen = length + ((4 - (length % 4)) % 4);
  const total = 12 + 8 + jsonBytes.length + 8 + binLen;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // glTF
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  out.set(jsonBytes, 20);
  let o = 20 + jsonBytes.length;
  dv.setUint32(o, binLen, true);
  dv.setUint32(o + 4, 0x004e4942, true); // BIN
  o += 8;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}
