import {
  Color,
  DataTexture,
  LinearFilter,
  MeshMatcapMaterial,
  RedFormat,
  RepeatWrapping,
  ClampToEdgeWrapping,
  UnsignedByteType,
  Vector4,
  RGBAFormat,
  FloatType,
  NearestFilter,
  type Texture,
} from 'three';
import type { Mask } from '../../core/types';

export interface ModelUniforms {
  /** painting: the painted mask and the pattern mask of the texture being painted */
  uMask: { value: Texture };
  uPat: { value: Texture };
  /** showing all masks: every other texture's mask, and the selected texture's */
  uOthers: { value: Texture };
  uSel: { value: Texture };
  /** 0 = plain model, 1 = painting, 2 = all masks */
  uMode: { value: number };
  uHeight: { value: number };
  uTint: { value: Color };
  uTintSel: { value: Color };
  /**
   * a picture drawn per pixel (decal = 1, image mask = 2, none = 0), placed like the slicer
   * places it: around the layer's centre (uCentre: one row per height), centre angle (rad) and
   * height, width and height (mm), rotation (rad), repeat (0 once, 1 count, 2 fill), invert
   */
  uPic: { value: Texture };
  uPicMode: { value: number };
  uPicPlace: { value: Vector4 };
  uPicRot: { value: number };
  uPicRepeat: { value: number };
  uPicCount: { value: number };
  /** up and down: 0 once, 1 count, 2 fill; copies; period (height + gap) mm */
  /** mm between copies with Fill around */
  uPicGapU: { value: number };
  uPicRepV: { value: number };
  uPicCountV: { value: number };
  uPicPeriodV: { value: number };
  uPicInvert: { value: number };
  uCentre: { value: Texture };
}

/** Layer centres per height (RGBA float rows: x, y) for placing pictures. */
export function createCentreTexture(rows: Float32Array): DataTexture {
  const tex = new DataTexture(rows, 1, rows.length / 4, RGBAFormat, FloatType);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Mask data as a texture. It shares the Uint8Array, so brush strokes only need needsUpdate. */
export function createMaskTexture(mask: Mask): DataTexture {
  const tex = new DataTexture(mask.data, mask.width, mask.height, RedFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** A picture (decal, image mask) as a texture: not repeated, smooth. */
export function createPictureTexture(img: Mask): DataTexture {
  const tex = createMaskTexture(img);
  tex.wrapS = ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  return tex;
}

/** A 1x1 fully painted mask, shown while a texture applies everywhere. */
export function createFullMaskTexture(): DataTexture {
  return createMaskTexture({ width: 1, height: 1, data: new Uint8Array([255]) });
}

/**
 * Matcap material (clear form shading, no scene lights needed) that can also tint the surface
 * with masks: while painting the painted mask times the texture's pattern mask, or every
 * texture's mask at once with the selected one in a second colour. Masks are sampled in model
 * space as (angle around Z, height / uHeight), the same unwrapping the slicer uses, so what you
 * see is what gets textured.
 */
export function createModelMaterial(matcap: Texture, initialMask: Texture) {
  const uniforms: ModelUniforms = {
    uMask: { value: initialMask },
    uPat: { value: initialMask },
    uOthers: { value: initialMask },
    uSel: { value: initialMask },
    uMode: { value: 0 },
    uHeight: { value: 100 },
    uTint: { value: new Color('#5aa9ff') },
    uTintSel: { value: new Color('#ff8a4c') },
    uPic: { value: initialMask },
    uPicMode: { value: 0 },
    uPicPlace: { value: new Vector4(0, 60, 60, 60) },
    uPicRot: { value: 0 },
    uPicRepeat: { value: 0 },
    uPicCount: { value: 1 },
    uPicGapU: { value: 0 },
    uPicRepV: { value: 0 },
    uPicCountV: { value: 1 },
    uPicPeriodV: { value: 60 },
    uPicInvert: { value: 0 },
    uCentre: { value: createCentreTexture(new Float32Array([0, 0, 0, 1])) },
  };
  const material = new MeshMatcapMaterial({ matcap, vertexColors: true, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vModelPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvModelPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vModelPos;
uniform sampler2D uMask;
uniform sampler2D uPat;
uniform sampler2D uOthers;
uniform sampler2D uSel;
uniform float uMode;
uniform float uHeight;
uniform vec3 uTint;
uniform vec3 uTintSel;
uniform sampler2D uPic;
uniform float uPicMode;
uniform vec4 uPicPlace;
uniform float uPicRot;
uniform float uPicRepeat;
uniform float uPicCount;
uniform float uPicGapU;
uniform float uPicRepV;
uniform float uPicCountV;
uniform float uPicPeriodV;
uniform float uPicInvert;
uniform sampler2D uCentre;
// the picture at this point, -1 outside it (same maths as placedUV in the slicer)
float picValue(vec3 p) {
  vec2 cen = texture2D(uCentre, vec2(0.5, clamp(p.z / uHeight, 0.0, 1.0))).rg;
  vec2 d = p.xy - cen;
  float ang = atan(d.y, d.x);
  float rad = length(d);
  float copies = uPicRepeat < 0.5 ? 1.0
    : uPicRepeat < 1.5 ? max(1.0, floor(uPicCount + 0.5))
    : max(1.0, floor(6.28318530718 * rad / max(1.0, uPicPlace.z + uPicGapU)));
  float period = 6.28318530718 / copies;
  float da = ang - uPicPlace.x;
  da -= period * floor(da / period + 0.5);
  float s = da * rad;
  float dz = p.z - uPicPlace.y;
  if (uPicRepV > 0.5) {
    float k = floor(dz / uPicPeriodV + 0.5);
    if (uPicRepV < 1.5) k = clamp(k, 0.0, max(1.0, floor(uPicCountV + 0.5)) - 1.0);
    dz -= k * uPicPeriodV;
  }
  float r = -uPicRot;
  float u = (s * cos(r) - dz * sin(r)) / uPicPlace.z + 0.5;
  float v = (s * sin(r) + dz * cos(r)) / uPicPlace.w + 0.5;
  if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) return -1.0;
  float g = texture2D(uPic, vec2(u, 1.0 - v)).r;
  return uPicInvert > 0.5 ? 1.0 - g : g;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uMode > 0.5) {
  // unwrapped like the slicer reads masks: angle around Z, height
  vec2 uv = vec2(atan(vModelPos.y, vModelPos.x) / 6.28318530718 + 0.5,
                 clamp(vModelPos.z / uHeight, 0.0, 1.0));
  if (uMode < 1.5) {
    // painting: painted mask times the pattern mask; pictures are drawn per pixel (sharp)
    float pat = texture2D(uPat, uv).r;
    if (uPicMode > 0.5) {
      float g = picValue(vModelPos);
      // a decal: a light tint over its whole footprint so dark parts still show where it is
      pat = g < 0.0 ? 0.0 : uPicMode < 1.5 ? 0.2 + 0.8 * g : g;
    }
    float m = texture2D(uMask, uv).r * pat;
    diffuseColor.rgb = mix(diffuseColor.rgb * 0.5, uTint, m * 0.85);
  } else {
    float a = texture2D(uOthers, uv).r;
    float b = texture2D(uSel, uv).r;
    vec3 c = mix(diffuseColor.rgb * 0.55, uTint, a * 0.75);
    diffuseColor.rgb = mix(c, uTintSel, b * 0.85);
  }
}`,
      );
  };
  return { material, uniforms };
}
