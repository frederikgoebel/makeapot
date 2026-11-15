import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { Plane, Vector3, type Material } from 'three';
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore } from '../../store/uiStore';

/**
 * The lower handle of the layer slider: one clipping plane shared by every material that draws
 * the toolpath (lines, beads, pauses, clay preview). Everything below it is cut away.
 */
const plane = new Plane(new Vector3(0, 0, 1), 1e9);
const planes = [plane];
/** the lower handle's cut, for screen-space effects that draw the scene with their own materials */
export const layerClipPlanes: Plane[] = planes;
/** the same cut height (mm) for the screen-space lines, which clip in their own shader */
const zMin = { value: -1e9 };

/**
 * Cut the toolpath lines (three's LineMaterial draws screen-space quads, which the regular
 * clipping planes do not cut cleanly): a segment that ends below the lower limit is dropped.
 */
export function clipLinesByLayerFrom(m: LineMaterial): LineMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uZMin = zMin;
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      `uniform float uZMin;
varying float vKeep;
void main() {
  vKeep = max( ( modelMatrix * vec4( instanceStart, 1.0 ) ).z, ( modelMatrix * vec4( instanceEnd, 1.0 ) ).z ) - uZMin;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `varying float vKeep;
void main() {
  if ( vKeep < 0.0 ) discard;`,
    );
  };
  m.customProgramCacheKey = () => 'clipLinesByLayerFrom';
  return m;
}

/** Let a material be cut by the lower layer limit. */
export function clipByLayerFrom<M extends Material>(m: M): M {
  m.clippingPlanes = planes;
  m.clipShadows = true;
  return m;
}

/** Keeps the plane at the lower handle (call once, inside the canvas). */
export function useLayerFromClip(): void {
  const from = useUiStore((s) => s.layerFrom);
  const h = useSliceStore((s) => s.usedSettings?.layerHeight ?? 1);
  const { gl, invalidate } = useThree();
  useEffect(() => {
    gl.localClippingEnabled = true;
    // layer k sits at z = k h: keep layers above `from` (half a layer of margin)
    plane.constant = from > 0 ? -(from + 0.5) * h : 1e9;
    zMin.value = from > 0 ? (from + 0.5) * h : -1e9;
    invalidate();
  }, [from, h, gl, invalidate]);
}
