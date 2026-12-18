import { GRID_DEFAULTS, gridParams } from '../../core/textures/grid';
import {
  DataTexture,
  Vector2,
  NearestFilter,
  RGFormat,
  UnsignedByteType,
  Vector4,
  type Texture,
} from 'three';
import {
  gradientStops,
  MAX_STOPS,
  SHADER_SEED_OFFSETS,
  shaderNoiseTable,
  tileCount,
} from '../../core/textures/noise';
import { DEFAULT_PLACEMENT } from '../../core/textures/placement';
import type { MaskPattern, PatternKind } from '../../core/types';

/**
 * Patterns (noise, cells, stripes, gradient, pictures) computed per pixel in the model view's
 * shader, so they are as sharp as the screen: a port of `patternField` / `patternMask`
 * (noise.ts) and `placedUV` (placement.ts). The noise uses the same seeded tables as the slicer
 * (a small texture per seed), so it shows the same pattern. Curvature needs the sliced contour
 * and stays an unwrapped texture.
 *
 * Two slots: 0 = the mask pattern, 1 = an Offset texture's own pattern.
 * Slot modes: 0 = nothing (1 everywhere), 1 = unwrapped texture, 2 = computed here,
 * 3 = picture, 4 = 0 everywhere (a picture that is not loaded yet), 5 = grid of shapes (a
 * painted shape in the picture's sampler).
 */
export type SlotMode = 0 | 1 | 2 | 3 | 4 | 5;

const KIND_CODE: Partial<Record<PatternKind, number>> = {
  simplex: 0,
  billow: 1,
  ridged: 2,
  cells: 3,
  cracks: 4,
  stripes: 5,
  checker: 6,
  gradient: 7,
  squares: 8,
  circles: 9,
  triangles: 10,
};

/** How a slot draws a pattern (with or without its picture loaded). */
export function slotMode(p: MaskPattern | null, hasImage: boolean, own: boolean): SlotMode {
  if (!p || p.kind === 'everywhere') return 0;
  if (p.kind === 'curvature') return 1;
  if (p.kind === 'image') return hasImage ? 3 : own ? 4 : 0;
  if (p.kind === 'grid') return 5;
  return 2;
}

/** The noise tables of one seed, as a texture (rows: SHADER_SEED_OFFSETS, 512 entries). */
export function createNoiseTexture(seed: number): DataTexture {
  const tex = new DataTexture(
    shaderNoiseTable(seed),
    512,
    SHADER_SEED_OFFSETS.length,
    RGFormat,
    UnsignedByteType,
  );
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export interface SlotUniforms {
  mode: { value: number };
  raster: { value: Texture };
  pic: { value: Texture };
  noise: { value: Texture };
  /** kind, scale, detail, stretch */
  a: { value: Vector4 };
  /** warp, rotate, coverage, softness */
  b: { value: Vector4 };
  /** invert, seed, number of gradient stops (0 = coverage / soft edge) */
  c: { value: Vector4 };
  /** gradient stops: position, strength */
  g: { value: Vector2[] };
  /** picture: angle (rad), centre height, width, height (mm) */
  pa: { value: Vector4 };
  /** picture: rotation (rad), repeat around (0 once, 1 count, 2 fill), copies, gap */
  pb: { value: Vector4 };
  /** picture: repeat up (0 once, 1 count, 2 fill), copies, period (mm) */
  pc: { value: Vector4 };
}

export function createSlotUniforms(blank: Texture): SlotUniforms {
  return {
    mode: { value: 0 },
    raster: { value: blank },
    pic: { value: blank },
    noise: { value: blank },
    a: { value: new Vector4() },
    b: { value: new Vector4() },
    c: { value: new Vector4() },
    g: { value: Array.from({ length: MAX_STOPS }, () => new Vector2()) },
    pa: { value: new Vector4(0, 60, 60, 60) },
    pb: { value: new Vector4() },
    pc: { value: new Vector4(0, 1, 60, 0) },
  };
}

/** Put a pattern into a slot's uniforms. */
export function setSlot(
  u: SlotUniforms,
  mode: SlotMode,
  p: MaskPattern | null,
  tex: { raster: Texture | null; pic: Texture | null; noise: Texture | null },
  blank: Texture,
  /** the model's widest distance from the Z axis (grid: how many tiles fit around) */
  ext = 100,
): void {
  u.mode.value = mode;
  // unused samplers get the blank texture (never a disposed one)
  u.raster.value = tex.raster ?? blank;
  u.pic.value = tex.pic ?? blank;
  u.noise.value = tex.noise ?? blank;
  if (!p) return;
  if (p.kind === 'grid') {
    // grid (gridValue in grid.ts): shape, tiles around, tile height, shape share around;
    // row shift, column shift, shape share up; invert, grid moved around (tiles) and up (mm)
    const g = gridParams(p, ext);
    const shape = { circles: 0, squares: 1, triangles: 2, painted: 3 }[
      p.gridShape ?? GRID_DEFAULTS.gridShape
    ];
    u.a.value.set(shape, g.around, g.pitch, g.fillU);
    u.b.value.set(g.shiftRow, g.shiftCol, g.fillV, 0);
    u.c.value.set(p.invert ? 1 : 0, g.offU, g.offV, 0);
    return;
  }
  u.a.value.set(
    KIND_CODE[p.kind] ?? 0,
    Math.max(0.5, p.scale),
    p.detail,
    Math.max(0.05, p.stretch),
  );
  u.b.value.set(p.warp, p.rotate, p.coverage, p.softness);
  const stops = p.kind === 'gradient' && p.stops && p.stops.length >= 2 ? gradientStops(p) : [];
  // the shape grids: tiles around x 1000 + tiles up
  u.c.value.set(
    p.invert ? 1 : 0,
    Math.round(p.seed),
    stops.length,
    tileCount(p.tilesU) * 1000 + Math.min(999, tileCount(p.tilesV)),
  );
  stops.forEach((st, i) => u.g.value[i].set(st.at, st.value));
  const pl = p.place ?? DEFAULT_PLACEMENT;
  u.pa.value.set((pl.angle * Math.PI) / 180, pl.zc, pl.width, pl.hgt);
  u.pb.value.set(
    (pl.rot * Math.PI) / 180,
    pl.repeat === 'count' ? 1 : pl.repeat === 'fill' ? 2 : 0,
    pl.repeatCount ?? DEFAULT_PLACEMENT.repeatCount ?? 4,
    Math.max(0, pl.gapU ?? 0),
  );
  u.pc.value.set(
    pl.repeatV === 'count' ? 1 : pl.repeatV === 'fill' ? 2 : 0,
    pl.repeatVCount ?? DEFAULT_PLACEMENT.repeatVCount ?? 3,
    Math.max(1e-3, pl.hgt + Math.max(0, pl.gapV ?? 0)),
    0,
  );
}

/** Uniform names of slot n in the shader. */
export const slotUniformMap = (n: number, u: SlotUniforms): Record<string, { value: unknown }> => ({
  [`uS${n}Mode`]: u.mode,
  [`uS${n}Raster`]: u.raster,
  [`uS${n}Pic`]: u.pic,
  [`uS${n}Noise`]: u.noise,
  [`uS${n}A`]: u.a,
  [`uS${n}B`]: u.b,
  [`uS${n}C`]: u.c,
  [`uS${n}G`]: u.g,
  [`uS${n}PA`]: u.pa,
  [`uS${n}PB`]: u.pb,
  [`uS${n}PC`]: u.pc,
});

const slotDecl = (n: number) => `
uniform float uS${n}Mode;
uniform sampler2D uS${n}Raster;
uniform sampler2D uS${n}Pic;
uniform sampler2D uS${n}Noise;
uniform vec4 uS${n}A;
uniform vec4 uS${n}B;
uniform vec4 uS${n}C;
uniform vec2 uS${n}G[${MAX_STOPS}];
uniform vec4 uS${n}PA;
uniform vec4 uS${n}PB;
uniform vec4 uS${n}PC;`;

/** Declarations and functions (after `#include <common>`; needs uCentre and uHeight). */
export const PATTERN_GLSL = /* glsl */ `
${slotDecl(0)}
${slotDecl(1)}
const float PTAU = 6.28318530718;
const vec3 GRAD3[12] = vec3[12](
  vec3(1.0, 1.0, 0.0), vec3(-1.0, 1.0, 0.0), vec3(1.0, -1.0, 0.0), vec3(-1.0, -1.0, 0.0),
  vec3(1.0, 0.0, 1.0), vec3(-1.0, 0.0, 1.0), vec3(1.0, 0.0, -1.0), vec3(-1.0, 0.0, -1.0),
  vec3(0.0, 1.0, 1.0), vec3(0.0, -1.0, 1.0), vec3(0.0, 1.0, -1.0), vec3(0.0, -1.0, -1.0));

int permAt(sampler2D t, int i, int row) {
  return int(texelFetch(t, ivec2(i, row), 0).r * 255.0 + 0.5);
}
float corner(sampler2D t, ivec3 m, ivec3 o, vec3 d, int row) {
  float a = 0.6 - dot(d, d);
  if (a <= 0.0) return 0.0;
  int g = int(texelFetch(t, ivec2(m.x + o.x + permAt(t, m.y + o.y + permAt(t, m.z + o.z, row), row), row), 0).g * 255.0 + 0.5);
  a *= a;
  return a * a * dot(GRAD3[g], d);
}
// simplex noise, about -1..1 (simplex3 in noise.ts)
float simplex3(sampler2D t, vec3 v, int row) {
  float s = (v.x + v.y + v.z) / 3.0;
  ivec3 ijk = ivec3(floor(v + s));
  float tt = float(ijk.x + ijk.y + ijk.z) / 6.0;
  vec3 x0 = v - (vec3(ijk) - tt);
  ivec3 o1;
  ivec3 o2;
  if (x0.x >= x0.y) {
    if (x0.y >= x0.z) { o1 = ivec3(1, 0, 0); o2 = ivec3(1, 1, 0); }
    else if (x0.x >= x0.z) { o1 = ivec3(1, 0, 0); o2 = ivec3(1, 0, 1); }
    else { o1 = ivec3(0, 0, 1); o2 = ivec3(1, 0, 1); }
  } else if (x0.y < x0.z) { o1 = ivec3(0, 0, 1); o2 = ivec3(0, 1, 1); }
  else if (x0.x < x0.z) { o1 = ivec3(0, 1, 0); o2 = ivec3(0, 1, 1); }
  else { o1 = ivec3(0, 1, 0); o2 = ivec3(1, 1, 0); }
  ivec3 m = ivec3(mod(vec3(ijk), 256.0));
  float n = corner(t, m, ivec3(0), x0, row);
  n += corner(t, m, o1, x0 - vec3(o1) + 1.0 / 6.0, row);
  n += corner(t, m, o2, x0 - vec3(o2) + 2.0 / 6.0, row);
  n += corner(t, m, ivec3(1), x0 - 1.0 + 0.5, row);
  return 32.0 * n;
}
// layered noise; shape 0 plain, 1 billow, 2 ridged
float fbm3(sampler2D t, vec3 v, float octaves, float shape) {
  float sum = 0.0;
  float amp = 1.0;
  float norm = 0.0;
  float f = 1.0;
  for (int o = 0; o < 6; o++) {
    if (float(o) >= octaves) break;
    float n = simplex3(t, v * f, o);
    if (shape > 1.5) n = 1.0 - 2.0 * abs(n);
    else if (shape > 0.5) n = 2.0 * abs(n) - 1.0;
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.0;
  }
  return sum / max(norm, 1e-6);
}
float hash3(ivec3 c, int seed) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(c.z) * 2147483647u;
  h = (h ^ (h >> 13u) ^ (uint(seed + 1) * 1274126177u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
vec2 worley(vec3 v, int seed) {
  ivec3 b = ivec3(floor(v));
  float f1 = 9.0;
  float f2 = 9.0;
  for (int dz = -1; dz <= 1; dz++)
    for (int dy = -1; dy <= 1; dy++)
      for (int dx = -1; dx <= 1; dx++) {
        ivec3 c = b + ivec3(dx, dy, dz);
        vec3 q = vec3(c) + vec3(hash3(c, seed), hash3(c, seed + 101), hash3(c, seed + 202));
        float d = length(q - v);
        if (d < f1) { f2 = f1; f1 = d; }
        else if (d < f2) f2 = d;
      }
  return vec2(f1, f2);
}
float pSmooth(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
// raw pattern value 0..1 (patternField in noise.ts); ang, rad around the layer centre
float patField(sampler2D t, vec4 A, vec4 B, vec4 C, float ang, float rad, float z, float u, float v) {
  float kind = A.x;
  float scale = A.y;
  float sz = A.w;
  int seed = int(C.y);
  vec3 q = vec3(cos(ang) * rad / scale, sin(ang) * rad / scale, z / (scale * sz));
  if (B.x > 0.0) {
    float w = (B.x / 100.0) * 1.5;
    q.x += w * simplex3(t, vec3(q.x * 0.6 + 11.3, q.y * 0.6, q.z * 0.6), 6);
    q.y += w * simplex3(t, vec3(q.x * 0.6, q.y * 0.6 + 7.1, q.z * 0.6), 7);
    q.z += w * simplex3(t, vec3(q.x * 0.6, q.y * 0.6, q.z * 0.6 + 3.7), 8);
  }
  if (kind > 7.5) {
    // grids of shapes (shapeField in noise.ts)
    float nu = floor(C.w / 1000.0);
    float nv = C.w - nu * 1000.0;
    float gy = v * nv;
    float gx = u * nu + (kind > 9.5 ? 0.5 * mod(floor(gy), 2.0) : 0.0);
    vec2 f = fract(vec2(gx, gy)) - 0.5;
    float d;
    if (kind < 8.5) d = 2.0 * max(abs(f.x), abs(f.y));
    else if (kind < 9.5) d = 2.0 * length(f);
    else {
      float y = f.y + 1.0 / 6.0;
      d = max(-3.0 * y, max(1.5 * (2.0 * f.x + y), 1.5 * (-2.0 * f.x + y)));
    }
    return clamp(1.0 - 0.5 * d, 0.0, 1.0);
  }
  if (kind < 2.5) return clamp(0.5 + 0.75 * fbm3(t, q, A.z, kind), 0.0, 1.0);
  if (kind < 3.5) return clamp(1.0 - worley(q, seed).x * 1.3, 0.0, 1.0);
  if (kind < 4.5) {
    vec2 f = worley(q, seed);
    return 1.0 - pSmooth(0.0, 0.35, f.y - f.x);
  }
  if (kind < 6.5) {
    float a = radians(B.y);
    float circ = PTAU * max(rad, 1.0);
    float around = max(1.0, floor(circ * abs(cos(a)) / scale + 0.5));
    float wob = B.x > 0.0 ? 0.75 * (B.x / 100.0) * simplex3(t, q * 0.5, 9) : 0.0;
    float along = u * around * (cos(a) < 0.0 ? -1.0 : 1.0);
    float up = z / (scale * sz);
    float ph = along + up * sin(a) + wob;
    if (kind < 5.5) return 0.5 + 0.5 * sin(PTAU * ph);
    float qq = up * cos(a) + wob;
    return mod(floor(2.0 * ph) + floor(2.0 * qq), 2.0) < 0.5 ? 1.0 : 0.0;
  }
  float a = radians(B.y);
  float side = abs(2.0 * (u - 0.5));
  float sum = cos(a) + abs(sin(a));
  float tv = (v * cos(a) + (a < 0.0 ? 1.0 - side : side) * abs(sin(a))) / sum;
  float bend = B.x > 0.0 ? 0.25 * (B.x / 100.0) * fbm3(t, q, 2.0, 0.0) : 0.0;
  return clamp(tv + bend, 0.0, 1.0);
}
// mask strength 0..1 (patternMask in noise.ts)
float patMask(sampler2D t, vec4 A, vec4 B, vec4 C, vec2 G[${MAX_STOPS}], float ang, float rad,
    float z, float u, float v) {
  float f = patField(t, A, B, C, ang, rad, z, u, v);
  if (C.z > 1.5) {
    // a gradient's stops (sorted): the end values outside, straight in between
    float m = G[0].y;
    for (int i = 1; i < ${MAX_STOPS}; i++) {
      if (float(i) >= C.z) break;
      vec2 a = G[i - 1];
      vec2 b = G[i];
      if (f > a.x) m = f >= b.x ? b.y : mix(a.y, b.y, (f - a.x) / max(b.x - a.x, 1e-6));
    }
    return C.x > 0.5 ? 1.0 - m : m;
  }
  float half_ = (B.w / 100.0) * 0.5 + 1e-3;
  float thr = (1.0 - B.z / 100.0) * (1.0 + 2.0 * half_) - half_;
  float m = pSmooth(thr - half_, thr + half_, f);
  return C.x > 0.5 ? 1.0 - m : m;
}
// a picture at this point, -1 outside it (placedUV in placement.ts)
// dpx, dpy: how far the surface point moves per screen pixel (picks the picture's detail level)
float picAt(sampler2D pic, vec4 PA, vec4 PB, vec4 PC, float ang, float rad, float z,
    vec3 dpx, vec3 dpy) {
  float copies = PB.y < 0.5 ? 1.0
    : PB.y < 1.5 ? max(1.0, floor(PB.z + 0.5))
    : max(1.0, floor(PTAU * rad / max(1.0, PA.z + PB.w)));
  float period = PTAU / copies;
  float da = ang - PA.x;
  da -= period * floor(da / period + 0.5);
  float s = da * rad;
  float dz = z - PA.y;
  if (PC.x > 0.5) {
    float k = floor(dz / PC.z + 0.5);
    if (PC.x < 1.5) k = clamp(k, 0.0, max(1.0, floor(PC.y + 0.5)) - 1.0);
    dz -= k * PC.z;
  }
  float r = -PB.x;
  float pu = (s * cos(r) - dz * sin(r)) / PA.z + 0.5;
  float pv = (s * sin(r) + dz * cos(r)) / PA.w + 0.5;
  // the same mapping for the per-pixel movement (along the wall, up), so the detail level does
  // not jump where the copies or the angle wrap
  vec2 tan_ = vec2(-sin(ang), cos(ang));
  vec2 ex = vec2(dot(dpx.xy, tan_), dpx.z);
  vec2 ey = vec2(dot(dpy.xy, tan_), dpy.z);
  vec2 gx = vec2((ex.x * cos(r) - ex.y * sin(r)) / PA.z, -(ex.x * sin(r) + ex.y * cos(r)) / PA.w);
  vec2 gy = vec2((ey.x * cos(r) - ey.y * sin(r)) / PA.z, -(ey.x * sin(r) + ey.y * cos(r)) / PA.w);
  float g = textureGrad(pic, vec2(pu, 1.0 - pv), gx, gy).r;
  if (pu < 0.0 || pu > 1.0 || pv < 0.0 || pv > 1.0) return -1.0;
  return g;
}
// a grid of shapes (gridValue in grid.ts); the painted shape is in pic
float gridAt(sampler2D pic, vec4 A, vec4 B, vec4 C, float u, float z) {
  float gx = u * A.y - C.y;
  float gy = (z - C.z) / A.z;
  gx += B.x * mod(floor(gy), 2.0);
  gy += B.y * mod(floor(gx), 2.0);
  vec2 s = (fract(vec2(gx, gy)) - 0.5) / vec2(A.w, B.z);
  float m;
  if (A.x > 2.5) {
    m = abs(s.x) <= 0.5 && abs(s.y) <= 0.5 ? texture2D(pic, s + 0.5).r : 0.0;
  } else {
    float d;
    if (A.x < 0.5) d = 2.0 * length(s);
    else if (A.x < 1.5) d = 2.0 * max(abs(s.x), abs(s.y));
    else {
      float py = s.y + 1.0 / 6.0;
      d = max(-3.0 * py, max(1.5 * (2.0 * s.x + py), 1.5 * (-2.0 * s.x + py)));
    }
    float h = (B.w / 100.0) * 0.5 + 1e-3;
    m = 1.0 - pSmooth(1.0 - h, 1.0 + h, d);
  }
  return C.x > 0.5 ? 1.0 - m : m;
}
float slotValue(float mode, sampler2D raster, sampler2D pic, sampler2D t, vec4 A, vec4 B, vec4 C,
    vec2 G[${MAX_STOPS}], vec4 PA, vec4 PB, vec4 PC, vec2 uv, float ang, float rad, float z, vec3 dpx, vec3 dpy) {
  if (mode < 0.5) return 1.0;
  if (mode < 1.5) return texture2D(raster, uv).r;
  if (mode < 2.5) return patMask(t, A, B, C, G, ang, rad, z, uv.x, uv.y);
  if (mode < 3.5) {
    float g = picAt(pic, PA, PB, PC, ang, rad, z, dpx, dpy);
    if (g < 0.0) return 0.0;
    return C.x > 0.5 ? 1.0 - g : g;
  }
  if (mode > 4.5) return gridAt(pic, A, B, C, uv.x, z);
  return 0.0;
}
// both slots at a point of the model (position p, unwrapped uv)
float patternsAt(vec3 p, vec2 uv) {
  // derivatives first, outside any branch that differs between pixels
  vec3 dpx = dFdx(p);
  vec3 dpy = dFdy(p);
  if (uS0Mode < 0.5 && uS1Mode < 0.5) return 1.0;
  vec2 cen = texture2D(uCentre, vec2(0.5, clamp(p.z / uHeight, 0.0, 1.0))).rg;
  vec2 d = p.xy - cen;
  float ang = atan(d.y, d.x);
  float rad = length(d);
  float m = slotValue(uS0Mode, uS0Raster, uS0Pic, uS0Noise, uS0A, uS0B, uS0C, uS0G, uS0PA, uS0PB, uS0PC,
    uv, ang, rad, p.z, dpx, dpy);
  return m * slotValue(uS1Mode, uS1Raster, uS1Pic, uS1Noise, uS1A, uS1B, uS1C, uS1G, uS1PA, uS1PB, uS1PC,
    uv, ang, rad, p.z, dpx, dpy);
}
`;
