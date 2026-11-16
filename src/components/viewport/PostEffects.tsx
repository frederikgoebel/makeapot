import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { lookOf, useLookStore } from '../../store/lookStore';
import { useShallow } from 'zustand/react/shallow';
import { CavityPass } from './CavityPass';
import { layerClipPlanes } from './layerClip';
import { useEffectiveView } from './useEffectiveView';

/**
 * Screen-space effects for the print preview (ambient occlusion, cavity shading): while one is
 * on, the scene is rendered through a post-processing chain instead of the normal render. Self
 * contained: remove this component and nothing else changes.
 */
export function PostEffects() {
  const ao = useLookStore((s) => lookOf(s).ao);
  const cavity = useLookStore((s) => lookOf(s).cavity);
  const view = useEffectiveView();
  if (view !== 'preview' || (!ao && !cavity)) return null;
  return <Chain ao={ao} cavity={cavity} />;
}

function Chain({ ao, cavity }: { ao: boolean; cavity: boolean }) {
  const { gl, scene, camera, size, invalidate } = useThree();
  const look = useLookStore(useShallow(lookOf));

  const chain = useMemo(() => {
    // multisampled like the normal canvas: without it the fine bead lines alias into moiré
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    const composer = new EffectComposer(gl, target);
    composer.addPass(new RenderPass(scene, camera));
    let gtao: GTAOPass | null = null;
    if (ao) {
      gtao = new GTAOPass(scene, camera, 512, 512);
      // its normal / depth pass is cut by the lower layer handle like the beads
      (
        gtao as unknown as { normalMaterial: { clippingPlanes: unknown } }
      ).normalMaterial.clippingPlanes = layerClipPlanes;
      composer.addPass(gtao);
    }
    const cav = cavity ? new CavityPass(scene, camera, layerClipPlanes) : null;
    if (cav) composer.addPass(cav);
    composer.addPass(new OutputPass());
    return { composer, gtao, cav };
  }, [gl, scene, camera, ao, cavity]);
  useEffect(
    () => () => {
      chain.gtao?.dispose();
      chain.cav?.dispose();
      chain.composer.dispose();
      invalidate();
    },
    [chain, invalidate],
  );

  useEffect(() => {
    const px = gl.getDrawingBufferSize(new Vector2());
    chain.composer.setPixelRatio(1);
    chain.composer.setSize(px.x, px.y);
    invalidate();
  }, [chain, gl, size, invalidate]);

  useEffect(() => {
    if (chain.gtao) {
      // up to 100 %: blend the AO in; above: full blend, with more contrast (ao ^ scale)
      const st = look.aoStrength / 100;
      chain.gtao.blendIntensity = Math.min(1, st);
      chain.gtao.updateGtaoMaterial({
        radius: look.aoRadius,
        thickness: look.aoRadius,
        distanceFallOff: 1,
        scale: Math.max(1, st),
      });
    }
    if (chain.cav) {
      chain.cav.strength = (look.cavityStrength / 100) * 0.7;
      chain.cav.width = look.cavityWidth * gl.getPixelRatio();
    }
    invalidate();
  }, [
    chain,
    gl,
    look.aoStrength,
    look.aoRadius,
    look.cavityStrength,
    look.cavityWidth,
    invalidate,
  ]);

  // priority 1: this frame callback renders the picture (R3F skips its own render)
  useFrame(() => chain.composer.render(), 1);
  return null;
}
