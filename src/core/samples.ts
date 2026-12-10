import sculptureSample from './sculptureSample.json';
import { coerceShape, shapeMesh, type ShapeSpec } from './shape/shape';
import type { PrintSettings } from '../domain/print';
import type { TextureLayer, TextureType } from './types';

/** Closed solid of revolution as a triangle soup (outward CCW winding). */
export function lathe(
  radius: (z: number) => number,
  height: number,
  rings = 120,
  segs = 96,
  ex = 1,
  ey = 1,
): Float32Array {
  const out: number[] = [];
  const P = (i: number, s: number): [number, number, number] => {
    const z = (i / rings) * height;
    const r = radius(z);
    const a = (s / segs) * Math.PI * 2;
    return [r * Math.cos(a) * ex, r * Math.sin(a) * ey, z];
  };
  const tri = (a: number[], b: number[], c: number[]) =>
    out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let i = 0; i < rings; i++) {
    for (let s = 0; s < segs; s++) {
      const a = P(i, s),
        b = P(i, s + 1),
        c = P(i + 1, s + 1),
        d = P(i + 1, s);
      tri(a, b, c);
      tri(a, c, d);
    }
  }
  const c0: [number, number, number] = [0, 0, 0];
  const c1: [number, number, number] = [0, 0, height];
  for (let s = 0; s < segs; s++) {
    tri(c0, P(0, s + 1), P(0, s));
    tri(c1, P(rings, s), P(rings, s + 1));
  }
  return Float32Array.from(out);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A sample that is a drawn shape with textures already on it. */
export interface DesignSample {
  shape: ShapeSpec;
  /** texture layers: a type and the settings that differ from a new layer of that type */
  textures: ({ type: TextureType } & Partial<TextureLayer>)[];
  /** print settings that go with it (top curves, path resolution ...) */
  print?: Partial<PrintSettings>;
  /** painted masks by texture index: zlib-compressed 256 x 256 bytes, base64 */
  masks?: Record<number, string>;
}

/** Drawn shape with four stacked textures (fuzzy, zigzag cut by a pattern, waves, blobs). */
const SCULPTURE: DesignSample = {
  shape: coerceShape(sculptureSample.shape),
  textures: sculptureSample.textures as DesignSample['textures'],
  // only the floor settings come with it
  print: sculptureSample.print as Partial<PrintSettings>,
};

export interface Sample {
  name: string;
  /** one line shown as a tooltip */
  hint: string;
  slug: string;
  make: () => Float32Array;
  design?: DesignSample;
}

export const SAMPLES: Record<string, Sample> = {
  vase: {
    name: 'Vase',
    hint: 'A simple vase',
    slug: 'vase',
    make: () => {
      const H = 180;
      return lathe((z) => {
        const t = z / H;
        return 30 + 24 * Math.sin(Math.PI * Math.min(1, 1.12 * t)) + 8 * smooth(0.88, 1, t);
      }, H);
    },
  },
  bowl: {
    name: 'Bowl',
    hint: 'Steep overhangs',
    slug: 'bowl',
    make: () => lathe((z) => 40 + 30 * Math.pow(z / 60, 1.4), 60),
  },
  sculpture: {
    name: 'Sculpture',
    hint: 'Complex form and textures',
    slug: 'sculpture',
    make: () => shapeMesh(SCULPTURE.shape),
    design: SCULPTURE,
  },
};
