import {
  HalfFloatType,
  ShaderMaterial,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/** How many frames are averaged once the view stands still. */
export const REFINE_SAMPLES = 16;

/** Sub-pixel offset of sample k (Halton 2/3), in pixels, -0.5..0.5; sample 0 is not moved. */
export function jitter(k: number): [number, number] {
  if (k <= 0) return [0, 0];
  const halton = (i: number, b: number) => {
    let f = 1;
    let r = 0;
    for (let n = i; n > 0; n = Math.floor(n / b)) {
      f /= b;
      r += f * (n % b);
    }
    return r;
  };
  return [halton(k, 2) - 0.5, halton(k, 3) - 0.5];
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * Averages the frames rendered while the view stands still (each with the camera moved by a
 * fraction of a pixel, see `jitter`): real supersampling, which removes moiré of every kind
 * (shading, shadows, screen-space effects). `frame` 0 starts over.
 */
export class AccumulatePass extends Pass {
  frame = 0;
  private a = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  private b = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  private blend = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { tNew: { value: null }, tOld: { value: null }, w: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
uniform sampler2D tNew;
uniform sampler2D tOld;
uniform float w;
varying vec2 vUv;
void main() {
  gl_FragColor = mix(texture2D(tOld, vUv), texture2D(tNew, vUv), w);
}`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  private copy = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(tDiffuse, vUv); }`,
      depthTest: false,
      depthWrite: false,
    }),
  );

  setSize(w: number, h: number): void {
    this.a.setSize(w, h);
    this.b.setSize(w, h);
    this.frame = 0;
  }

  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    const m = this.blend.material as ShaderMaterial;
    m.uniforms.tNew.value = readBuffer.texture;
    m.uniforms.tOld.value = this.a.texture;
    m.uniforms.w.value = 1 / (this.frame + 1);
    renderer.setRenderTarget(this.b);
    this.blend.render(renderer);
    [this.a, this.b] = [this.b, this.a];
    const c = this.copy.material as ShaderMaterial;
    c.uniforms.tDiffuse.value = this.a.texture as Texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copy.render(renderer);
  }

  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.blend.dispose();
    this.copy.dispose();
    (this.blend.material as ShaderMaterial).dispose();
    (this.copy.material as ShaderMaterial).dispose();
  }
}
