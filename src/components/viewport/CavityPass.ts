import {
  Color,
  DepthTexture,
  HalfFloatType,
  MeshNormalMaterial,
  ShaderMaterial,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type PerspectiveCamera,
  type Plane,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Screen-space cavity shading (as in sculpting programs): the scene's view-space normals are
 * drawn into a buffer, and their divergence over a few pixels gives the surface curvature on
 * screen. Concave spots (the grooves between beads) get darker, convex ones (bead ridges)
 * lighter. Edges where the depth jumps (silhouettes, one part in front of another) are left
 * alone. Cheap: one extra draw of the scene with a plain material and one full-screen pass.
 */
export class CavityPass extends Pass {
  strength = 1;
  /** sample distance in pixels */
  width = 1.5;
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly normals: WebGLRenderTarget;
  private readonly normalMaterial = new MeshNormalMaterial();
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly clearColor = new Color(0.5, 0.5, 1);

  constructor(scene: Scene, camera: Camera, clipping: Plane[] = []) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.normalMaterial.clippingPlanes = clipping;
    this.normals = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: 4,
      depthTexture: new DepthTexture(1, 1),
    });
    this.material = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tNormal: { value: null },
        tDepth: { value: null },
        texel: { value: [1, 1] },
        strength: { value: 1 },
        near: { value: 1 },
        far: { value: 1000 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tNormal;
        uniform sampler2D tDepth;
        uniform vec2 texel;
        uniform float strength;
        uniform float near;
        uniform float far;
        varying vec2 vUv;
        float viewZ(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          return near * far / (far - d * (far - near));
        }
        vec4 nrm(vec2 uv) {
          vec4 t = texture2D(tNormal, uv);
          return vec4(t.xyz * 2.0 - 1.0, t.a);
        }
        void main() {
          vec4 col = texture2D(tDiffuse, vUv);
          vec4 c = nrm(vUv);
          if (c.a < 0.5) { gl_FragColor = col; return; }
          vec2 dx = vec2(texel.x, 0.0);
          vec2 dy = vec2(0.0, texel.y);
          vec4 l = nrm(vUv - dx), r = nrm(vUv + dx), d = nrm(vUv - dy), u = nrm(vUv + dy);
          float z = viewZ(vUv);
          float tol = 0.02 * z;
          // only neighbours on the same surface (no depth jump, not background)
          float wx = step(0.5, l.a) * step(0.5, r.a) * step(abs(viewZ(vUv - dx) - z), tol) * step(abs(viewZ(vUv + dx) - z), tol);
          float wy = step(0.5, d.a) * step(0.5, u.a) * step(abs(viewZ(vUv - dy) - z), tol) * step(abs(viewZ(vUv + dy) - z), tol);
          float curv = wx * (r.x - l.x) + wy * (u.y - d.y);
          float k = clamp(curv * strength, -0.85, 0.6);
          gl_FragColor = vec4(col.rgb * (1.0 + k), col.a);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(width: number, height: number): void {
    this.normals.setSize(width, height);
    this.material.uniforms.texel.value = [this.width / width, this.width / height];
    this.size = [width, height];
  }
  private size: [number, number] = [1, 1];

  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    // the normals of the meshes only (lines, points and labels would draw noise)
    const hidden: Object3D[] = [];
    this.scene.traverse((o) => {
      const m = o as Object3D & { isMesh?: boolean };
      if (o.visible && !m.isMesh && o !== this.scene && o.children.length === 0) {
        o.visible = false;
        hidden.push(o);
      }
    });
    const bg = this.scene.background;
    const oldOverride = this.scene.overrideMaterial;
    const oldTarget = renderer.getRenderTarget();
    const oldClear = renderer.getClearColor(new Color());
    const oldAlpha = renderer.getClearAlpha();
    this.scene.background = null;
    this.scene.overrideMaterial = this.normalMaterial;
    renderer.setRenderTarget(this.normals);
    renderer.setClearColor(this.clearColor, 0);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = oldOverride;
    this.scene.background = bg;
    renderer.setClearColor(oldClear, oldAlpha);
    for (const o of hidden) o.visible = true;

    const cam = this.camera as PerspectiveCamera;
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tNormal.value = this.normals.texture;
    u.tDepth.value = this.normals.depthTexture;
    u.strength.value = this.strength;
    u.near.value = cam.near;
    u.far.value = cam.far;
    u.texel.value = [this.width / this.size[0], this.width / this.size[1]];
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    renderer.setRenderTarget(oldTarget);
  }

  dispose(): void {
    this.normals.dispose();
    this.normalMaterial.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
