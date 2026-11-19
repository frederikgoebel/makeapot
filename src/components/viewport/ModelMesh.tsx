import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, Mesh, Vector3 } from 'three';
import { createBrushCursorMaterial } from './brushCursor';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { meshHeight } from '../../core/geometry/mesh';
import { blurredImage, Stroke } from '../../core/textures/mask';
import { centreTable, OVERLAY_H, OVERLAY_W, patternTexture } from '../../core/textures/maskOverlay';
import { DEFAULT_PLACEMENT, type ImagePlacement } from '../../core/textures/placement';
import type { Mask } from '../../core/types';
import { useAllMasks } from './useAllMasks';
import { applyPlacing, previewPlacing, unpreviewPlacing } from '../../actions/placementActions';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useActiveProfile, useSliceSettings } from '../../hooks/useProfiles';
import { useImageStore } from '../../store/imageStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useMaskStore } from '../../store/maskStore';
import { useUiStore } from '../../store/uiStore';
import { useEffectiveView } from './useEffectiveView';
import { getMatcap } from './matcap';
import {
  createCentreTexture,
  createFullMaskTexture,
  createMaskTexture,
  createModelMaterial,
  createPictureTexture,
} from './modelMaterial';

/** The matcap is fairly dark, so the clay colour is lifted a little before it is multiplied in. */
const BRIGHTEN = 1.25;
const LIVE_COMMIT_MS = 40;
const UP = new Vector3(0, 0, 1);
const CREASE_ANGLE = (40 * Math.PI) / 180; // smooth below 40°, keep sharp edges above

function uniformColors(length: number, hex: string): Float32Array {
  const col = new Color(hex); // linear
  const rgb = [col.r, col.g, col.b].map((v) => Math.min(1, v * BRIGHTEN));
  const c = new Float32Array(length);
  for (let i = 0; i < length; i += 3) c.set(rgb, i);
  return c;
}

/** The model: smooth-shaded matcap surface, overhang overlay and the mask painting surface. */
export function ModelMesh({ mesh }: { mesh: Float32Array }) {
  const invalidate = useThree((s) => s.invalidate);
  const showModel = useEffectiveView() === 'model';
  const paint = useUiStore((s) => s.paint);
  const mask = useMaskStore((s) => (paint.textureId ? s.masks[paint.textureId] : undefined));

  const paintTex = useSettingsStore((s) => s.textures.find((t) => t.id === paint.textureId));
  /** pictures (a decal, an image mask) are positioned by clicking; masks are painted */
  const placingImage = paint.textureId !== null && paint.placeImage;
  const placing = paint.placeDecal || placingImage;
  const painting = paint.textureId !== null && !placing;
  /** the mask is shown while it is painted and while its image is placed */
  const showMask = painting || placingImage;
  const interacting = paint.textureId !== null;
  const stroke = useRef<Stroke | null>(null);
  const lastCommit = useRef(0);
  const height = useMemo(() => meshHeight(mesh), [mesh]);
  const clayColor = useActiveProfile('clay').color;

  // geometry: crease-aware smooth normals (non-indexed, so colours stay per triangle)
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(mesh.slice(), 3));
    const creased = toCreasedNormals(g, CREASE_ANGLE);
    creased.setAttribute('color', new BufferAttribute(uniformColors(mesh.length, clayColor), 3));
    return creased;
  }, [mesh, clayColor]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  // material + mask textures
  const fullMask = useMemo(() => createFullMaskTexture(), []);
  const { material, uniforms } = useMemo(
    () => createModelMaterial(getMatcap(), fullMask),
    [fullMask],
  );
  useEffect(
    () => () => {
      material.dispose();
      fullMask.dispose();
    },
    [material, fullMask],
  );
  const maskTexture = useMemo(() => (mask ? createMaskTexture(mask) : null), [mask]);
  useEffect(() => () => maskTexture?.dispose(), [maskTexture]);

  // the painted texture's pattern mask (noise, stripes, image, curvature) shown with the paint
  const settings = useSliceSettings();
  // placing an Offset texture's picture shows its own pattern, else the mask pattern
  const ownPattern = paintTex?.type === 'offset' && paint.placeImage;
  const shownPattern = ownPattern ? paintTex.pattern : paintTex?.maskPattern;
  const pattern = useDebouncedValue(showMask ? (shownPattern ?? null) : null, 60);
  const patternImage = useImageStore((s) =>
    paint.textureId ? s.images[`${paint.textureId}${ownPattern ? '~pat' : '~mask'}`] : undefined,
  );
  const imagePattern = pattern?.kind === 'image';
  const patTexture = useMemo(
    () =>
      pattern && showModel && !imagePattern
        ? createMaskTexture({
            width: OVERLAY_W,
            height: OVERLAY_H,
            data: patternTexture(mesh, settings, pattern, patternImage ?? null),
          })
        : null,
    // the pattern only needs the contours (settings.segLen); not every setting change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesh, pattern, imagePattern, patternImage, showModel, settings.segLen],
  );
  useEffect(() => () => patTexture?.dispose(), [patTexture]);

  // pictures (a decal being placed, an image mask) are drawn per pixel in the shader, so they
  // stay sharp; they are placed around each layer's centre like the slicer does
  const decalTex = paintTex?.type === 'decal' && paint.placeDecal ? paintTex : null;
  const decalImage = useImageStore((s) => (decalTex ? s.images[decalTex.id] : undefined));
  const imgPattern = showMask && shownPattern?.kind === 'image' ? shownPattern : null;
  const picture: { image: Mask; place: ImagePlacement; invert: boolean; mode: 1 | 2 } | null =
    decalTex && decalImage
      ? { image: decalImage, place: decalTex, invert: decalTex.invert, mode: 1 }
      : imgPattern && patternImage
        ? {
            image: patternImage,
            place: imgPattern.place ?? DEFAULT_PLACEMENT,
            invert: imgPattern.invert,
            mode: 2,
          }
        : null;
  const picBlur = picture?.place.blur ?? 0;
  const picTexture = useMemo(
    () => (picture ? createPictureTexture(blurredImage(picture.image, picBlur)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picture?.image, picBlur],
  );
  useEffect(() => () => picTexture?.dispose(), [picTexture]);
  const hasPicture = picture !== null;
  const centreTexture = useMemo(
    () => (hasPicture ? createCentreTexture(centreTable(mesh, settings)) : null),
    // the layer centres depend on the mesh only
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesh, hasPicture],
  );
  useEffect(() => () => centreTexture?.dispose(), [centreTexture]);
  useEffect(() => {
    const u = uniforms;
    u.uPicMode.value = picture && picTexture ? picture.mode : 0;
    if (picture && picTexture && centreTexture) {
      const pl = picture.place;
      u.uPic.value = picTexture;
      u.uCentre.value = centreTexture;
      u.uPicPlace.value.set((pl.angle * Math.PI) / 180, pl.zc, pl.width, pl.hgt);
      u.uPicRot.value = (pl.rot * Math.PI) / 180;
      u.uPicRepeat.value = pl.repeat === 'count' ? 1 : pl.repeat === 'fill' ? 2 : 0;
      u.uPicCount.value = pl.repeatCount ?? DEFAULT_PLACEMENT.repeatCount ?? 4;
      u.uPicGapU.value = Math.max(0, pl.gapU ?? 0);
      u.uPicRepV.value = pl.repeatV === 'count' ? 1 : pl.repeatV === 'fill' ? 2 : 0;
      u.uPicCountV.value = pl.repeatVCount ?? DEFAULT_PLACEMENT.repeatVCount ?? 3;
      u.uPicPeriodV.value = Math.max(1e-3, pl.hgt + Math.max(0, pl.gapV ?? 0));
      u.uPicInvert.value = picture.invert ? 1 : 0;
    }
    invalidate();
  });

  // "show masks" (view options): every texture's mask, the selected texture's in another colour
  const overlay = useAllMasks(mesh, settings, showModel && !showMask && !decalTex);
  const showPicture = picture !== null && showModel;

  useEffect(() => {
    uniforms.uHeight.value = height;
    uniforms.uMode.value = showMask || showPicture ? 1 : overlay ? 2 : 0;
    uniforms.uMask.value = decalTex ? fullMask : (maskTexture ?? fullMask);
    uniforms.uPat.value = patTexture ?? fullMask;
    uniforms.uOthers.value = overlay?.others ?? fullMask;
    uniforms.uSel.value = overlay?.sel ?? fullMask;
    invalidate();
  }, [
    uniforms,
    height,
    showMask,
    showPicture,
    decalTex,
    maskTexture,
    patTexture,
    overlay,
    fullMask,
    invalidate,
  ]);

  // ---- painting
  const cursor = useRef<Mesh>(null);
  const cursorMaterial = useMemo(() => createBrushCursorMaterial(), []);
  useEffect(() => () => cursorMaterial.dispose(), [cursorMaterial]);
  useEffect(() => {
    const u = cursorMaterial.uniforms;
    // decals are placed, not painted: a plain disc
    u.uEdge.value = placing ? 0.98 : Math.min(0.98, Math.max(0, paint.hardness / 100));
    u.uOpacity.value = placing ? 1 : paint.opacity / 100;
    (u.uColor.value as Color).set(paint.erase ? '#ff7a6b' : '#5aa9ff');
    invalidate();
  }, [cursorMaterial, placing, paint.hardness, paint.opacity, paint.erase, invalidate]);
  const stroking = useRef(false);

  const stamp = (p: Vector3) => {
    const { textureId, erase, radius, hardness, opacity } = useUiStore.getState().paint;
    if (!textureId) return;
    if (placing) return; // placing is handled by the pointer events below
    const target = useMaskStore.getState().ensure(textureId, erase ? 255 : 0);
    stroke.current ??= new Stroke(target);
    stroke.current.stamp(p.x, p.y, p.z, height, {
      radius,
      hardness: hardness / 100,
      opacity: opacity / 100,
      erase,
    });
    const tex = useMaskStore.getState().masks[textureId];
    if (tex === target && maskTexture) maskTexture.needsUpdate = true;
    // re-slice while dragging (throttled) so the print preview follows the brush
    const now = performance.now();
    if (now - lastCommit.current > LIVE_COMMIT_MS) {
      lastCommit.current = now;
      useMaskStore.getState().commit();
    }
    invalidate();
  };

  useEffect(() => {
    const end = () => {
      if (!stroking.current) return;
      stroking.current = false;
      stroke.current = null;
      useMaskStore.getState().commit();
    };
    window.addEventListener('pointerup', end);
    return () => window.removeEventListener('pointerup', end);
  }, []);

  /** where a decal / image goes for a point on the surface: angle around Z and height */
  const placeAt = (p: Vector3) =>
    [Math.round((Math.atan2(p.y, p.x) * 180) / Math.PI), Math.round(p.z)] as const;

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.button !== 0) return;
    e.stopPropagation();
    if (placing) {
      applyPlacing(...placeAt(e.point)); // a click places it and ends placing
      return;
    }
    stroking.current = true;
    stroke.current = null;
    stamp(e.point);
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (placing) {
      // the picture itself follows the pointer (re-sliced in the preview, drawn on the model)
      previewPlacing(...placeAt(e.point));
      if (cursor.current) cursor.current.visible = false;
      invalidate();
      return;
    }
    const c = cursor.current;
    if (c) {
      c.visible = true;
      c.position.copy(e.point);
      // lie flat on the surface
      if (e.face) c.quaternion.setFromUnitVectors(UP, e.face.normal);
      c.scale.setScalar(useUiStore.getState().paint.radius);
    }
    if (stroking.current) stamp(e.point);
    else invalidate();
  };
  const onOut = () => {
    if (placing) unpreviewPlacing(); // off the model: back where it was until a click
    if (cursor.current) cursor.current.visible = false;
    invalidate();
  };

  return (
    <>
      <mesh
        geometry={geometry}
        material={material}
        visible={showModel}
        onPointerDown={interacting ? onDown : undefined}
        onPointerMove={interacting ? onMove : undefined}
        onPointerOut={interacting ? onOut : undefined}
      />
      {interacting && !showModel && (
        // the model is hidden behind the print preview, but still takes the brush
        <mesh
          geometry={geometry}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerOut={onOut}
        >
          <meshBasicMaterial colorWrite={false} depthWrite={false} />
        </mesh>
      )}
      {interacting && (
        <mesh
          ref={cursor}
          visible={false}
          raycast={() => null}
          material={cursorMaterial}
          renderOrder={10}
        >
          <circleGeometry args={[1, 48]} />
        </mesh>
      )}
    </>
  );
}
