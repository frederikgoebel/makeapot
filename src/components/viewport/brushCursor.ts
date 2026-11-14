import { Color, DoubleSide, ShaderMaterial } from 'three';

/**
 * Brush cursor: a disc on the surface showing the brush's real falloff (full strength inside the
 * hardness edge, easing out to the rim, the same smoothstep as the mask stamp) plus a thin rim.
 * Drawn on a unit circle; scale it to the brush radius.
 */
export function createBrushCursorMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uEdge: { value: 0.5 },
      uOpacity: { value: 1 },
      uColor: { value: new Color('#5aa9ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uEdge;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = length(vUv);
        if (d > 1.0) discard;
        float fall = 1.0 - smoothstep(uEdge, 1.0, d);
        float rim = smoothstep(0.94, 0.97, d);
        float a = max(fall * (0.15 + 0.5 * uOpacity), rim * 0.9);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), rim * 0.5), a);
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
  });
}
