import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { lookOf, useLookStore } from '../../store/lookStore';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../../store/settingsStore';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore } from '../../store/uiStore';
import { CavityPass } from './CavityPass';
import { AccumulatePass, jitter, REFINE_SAMPLES } from './refinePasses';
import { layerClipPlanes } from './layerClip';
import { useEffectiveView } from './useEffectiveView';

/**
 * Post-processing for the print preview: screen-space effects (ambient occlusion, cavity
 * shading), and refining the picture while the view stands still (supersampling).
 * While one of them is on, the scene is rendered through this chain instead of the normal render.
 * Self contained: remove this component and nothing else changes.
 */
export function PostEffects() {
  const ao = useLookStore((s) => lookOf(s).ao);
  const cavity = useLookStore((s) => lookOf(s).cavity);
  const refine = useLookStore((s) => s.refine);
  const view = useEffectiveView();
  if (view !== 'preview' || (!ao && !cavity && !refine)) return null;
  return <Chain ao={ao} cavity={cavity} refine={refine} />;
}

function Chain({ ao, cavity, refine }: { ao: boolean; cavity: boolean; refine: boolean }) {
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
    // averaged in linear light, before the output conversion
    const accum = refine ? new AccumulatePass() : null;
    if (accum) composer.addPass(accum);
    composer.addPass(new OutputPass());
    return { composer, gtao, cav, accum };
  }, [gl, scene, camera, ao, cavity, refine]);
  useEffect(
    () => () => {
      chain.gtao?.dispose();
      chain.cav?.dispose();
      chain.accum?.dispose();
      chain.composer.dispose();
      invalidate();
    },
    [chain, invalidate],
  );

  // Refining: a frame drawn because something changed starts over (sample 0, not moved); once
  // the view has stood still for a moment, more frames follow by themselves, each with the camera
  // moved by a fraction of a pixel, and are averaged. Any change in between starts over.
  const acc = useRef({ k: 0, self: false, dirty: true, key: [] as number[], timer: 0 });
  useEffect(() => {
    const dirty = () => {
      acc.current.dirty = true;
    };
    const subs = [
      useSliceStore.subscribe(dirty),
      useUiStore.subscribe(dirty),
      useLookStore.subscribe(dirty),
      useSettingsStore.subscribe(dirty),
    ];
    const a = acc.current;
    return () => {
      subs.forEach((u) => u());
      window.clearTimeout(a.timer);
    };
  }, []);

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
  useFrame(() => {
    const { accum, composer } = chain;
    if (!accum) {
      composer.render();
      return;
    }
    const a = acc.current;
    camera.updateMatrixWorld();
    // the camera as it was asked for (the sub-pixel offset of the last frame is cleared already);
    // compared with a tolerance: the controls settle with tiny float changes
    const key = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements];
    const still = key.length === a.key.length && key.every((v, i) => Math.abs(v - a.key[i]) < 1e-4);
    a.k = a.self && !a.dirty && still ? a.k + 1 : 0;
    a.self = false;
    a.dirty = false;
    a.key = key;
    accum.frame = a.k;
    const px = gl.getDrawingBufferSize(new Vector2());
    const cam = camera as typeof camera & {
      setViewOffset?: (fw: number, fh: number, x: number, y: number, w: number, h: number) => void;
      clearViewOffset?: () => void;
    };
    const [jx, jy] = jitter(a.k);
    const moved = a.k > 0 && !!cam.setViewOffset;
    if (moved) cam.setViewOffset!(px.x, px.y, jx, jy, px.x, px.y);
    composer.render();
    if (moved) cam.clearViewOffset!();
    window.clearTimeout(a.timer);
    if (a.k < REFINE_SAMPLES - 1) {
      const next = () => {
        a.self = true;
        invalidate();
      };
      // wait a moment after a change (dragging the view redraws constantly), then go on
      a.timer = window.setTimeout(next, a.k === 0 ? 150 : 0);
    }
  }, 1);
  return null;
}
