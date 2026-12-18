import {
  Color,
  Data3DTexture,
  DataTexture,
  Vector2,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshMatcapMaterial,
  RedFormat,
  RepeatWrapping,
  ClampToEdgeWrapping,
  UnsignedByteType,
  RGBAFormat,
  FloatType,
  NearestFilter,
  type Texture,
} from 'three';
import type { Mask } from '../../core/types';
import {
  createSlotUniforms,
  PATTERN_GLSL,
  slotUniformMap,
  type SlotUniforms,
} from './patternShader';

export interface ModelUniforms {
  /** painting: the painted mask and the pattern mask of the texture being painted */
  uMask: { value: Texture };
  /** painting a mask on the surface (a volume, paint.ts) instead of an older unwrapped one */
  uPaint: { value: Texture };
  uPaintVol: { value: number };
  /** the model's paint box: distance of its sides from the Z axis, and its height */
  uFrame: { value: Vector2 };
  /** showing all masks (volumes): every other texture's mask, and the selected texture's */
  uOthers: { value: Texture };
  uSel: { value: Texture };
  /** 0 = plain model, 1 = painting, 2 = all masks */
  uMode: { value: number };
  uHeight: { value: number };
  uTint: { value: Color };
  uTintSel: { value: Color };
  /** the patterns shown while painting (patternShader.ts): 0 = mask pattern, 1 = Offset's own */
  slots: [SlotUniforms, SlotUniforms];
  /** layer centres per height (pictures and patterns are placed around them) */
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

/** A Grid pattern's painted shape (shares its bytes: strokes only need needsUpdate). */
export function createShapeTexture(mask: Mask): DataTexture {
  const tex = new DataTexture(mask.data, mask.width, mask.height, RedFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** A painted volume (paint.ts) as a 3D texture. It shares the bytes: strokes only need needsUpdate. */
export function createVolumeTexture(mask: Mask): Data3DTexture {
  const tex = new Data3DTexture(mask.data, mask.width, mask.height, mask.depth ?? 1);
  tex.format = RedFormat;
  tex.type = UnsignedByteType;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** A 1x1x1 volume: fully painted, or (0) nothing. */
export const createFullVolumeTexture = (v = 255): Data3DTexture =>
  createVolumeTexture({ width: 1, height: 1, depth: 1, data: new Uint8Array([v]) });

/**
 * A picture (an image pattern) as a texture: not repeated, smooth, with mipmaps (smaller copies)
 * so a large picture seen from afar averages its pixels instead of flickering between them.
 */
export function createPictureTexture(img: Mask): DataTexture {
  const tex = createMaskTexture(img);
  tex.wrapS = ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/** A 1x1 fully painted mask, shown while a texture applies everywhere. */
export function createFullMaskTexture(): DataTexture {
  return createMaskTexture({ width: 1, height: 1, data: new Uint8Array([255]) });
}

/**
 * Matcap material (clear form shading, no scene lights needed) that can also tint the surface
 * with masks: while painting the painted mask times the texture's pattern mask, or every
 * texture's mask at once with the selected one in a second colour. Painted masks are read from a
 * box of voxels around the model and patterns as (angle around Z, height / uHeight), the same way
 * the slicer reads them, so what you see is what gets textured.
 */
export function createModelMaterial(matcap: Texture, initialMask: Texture, initialVolume: Texture) {
  const uniforms: ModelUniforms = {
    uMask: { value: initialMask },
    uPaint: { value: initialVolume },
    uPaintVol: { value: 0 },
    uFrame: { value: new Vector2(1, 1) },
    uOthers: { value: initialVolume },
    uSel: { value: initialVolume },
    uMode: { value: 0 },
    uHeight: { value: 100 },
    uTint: { value: new Color('#c2925f') },
    uTintSel: { value: new Color('#7896a6') },
    slots: [createSlotUniforms(initialMask), createSlotUniforms(initialMask)],
    uCentre: { value: createCentreTexture(new Float32Array([0, 0, 0, 1])) },
  };
  const material = new MeshMatcapMaterial({ matcap, vertexColors: true, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    const { slots, ...plain } = uniforms;
    Object.assign(shader.uniforms, plain, slotUniformMap(0, slots[0]), slotUniformMap(1, slots[1]));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vModelPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvModelPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vModelPos;
uniform sampler2D uMask;
uniform sampler3D uPaint;
uniform float uPaintVol;
uniform vec2 uFrame;
uniform sampler3D uOthers;
uniform sampler3D uSel;
uniform float uMode;
uniform float uHeight;
uniform vec3 uTint;
uniform vec3 uTintSel;
uniform sampler2D uCentre;
${PATTERN_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uMode > 0.5) {
  // unwrapped like the slicer reads masks: angle around Z, height
  vec2 uv = vec2(atan(vModelPos.y, vModelPos.x) / 6.28318530718 + 0.5,
                 clamp(vModelPos.z / uHeight, 0.0, 1.0));
  // painted masks lie on the surface: a box of voxels around the model (paint.ts)
  vec3 box = vec3(vModelPos.xy / uFrame.x * 0.5 + 0.5, vModelPos.z / uFrame.y);
  if (uMode < 1.5) {
    // painting: painted mask times the mask pattern (and an Offset texture's own pattern),
    // computed per pixel so they stay sharp
    float painted = uPaintVol > 0.5 ? texture(uPaint, box).r : texture2D(uMask, uv).r;
    float m = painted * patternsAt(vModelPos, uv);
    diffuseColor.rgb = mix(diffuseColor.rgb * 0.5, uTint, m * 0.85);
  } else {
    float a = texture(uOthers, box).r;
    float b = texture(uSel, box).r;
    vec3 c = mix(diffuseColor.rgb * 0.55, uTint, a * 0.75);
    diffuseColor.rgb = mix(c, uTintSel, b * 0.85);
  }
}`,
      );
  };
  return { material, uniforms };
}
