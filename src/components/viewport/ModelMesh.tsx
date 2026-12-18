import { createShape, gridParams, shapeKey } from '../../core/textures/grid';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, Mesh, Vector3 } from 'three';
import { createBrushCursorMaterial } from './brushCursor';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { meshHeight } from '../../core/geometry/mesh';
import {
  isVolume,
  paintFrame,
  PaintStroke,
  ShapeStroke,
  shellFor,
  toSurfacePaint,
  type Shell,
} from '../../core/textures/paint';
import { centreTable } from '../../core/textures/maskOverlay';
import { useAllMasks } from './useAllMasks';
import { setSlot } from './patternShader';
import { usePatternSlot } from './usePatternSlot';
import { applyPlacing, previewPlacing, unpreviewPlacing } from '../../actions/placementActions';
import { useActiveProfile, useSliceSettings } from '../../hooks/useProfiles';
import { useImageStore } from '../../store/imageStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useMaskStore } from '../../store/maskStore';
import { pauseHistory } from '../../store/historyStore';
import { useUiStore } from '../../store/uiStore';
import { useEffectiveView } from './useEffectiveView';
import { getMatcap } from './matcap';
import {
  createCentreTexture,
  createFullMaskTexture,
  createFullVolumeTexture,
  createMaskTexture,
  createModelMaterial,
  createVolumeTexture,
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
  /** a Grid pattern's painted shapes (mask pattern, Offset pattern) */
  const maskShape = useMaskStore((s) =>
    paint.textureId ? s.masks[shapeKey(`${paint.textureId}~mask`)] : undefined,
  );
  const ownShape = useMaskStore((s) =>
    paint.textureId ? s.masks[shapeKey(`${paint.textureId}~pat`)] : undefined,
  );

  const paintTex = useSettingsStore((s) => s.textures.find((t) => t.id === paint.textureId));
  const subject = paintTex;
  /** pictures (image patterns) are positioned by clicking; masks are painted */
  const placing = paint.textureId !== null && paint.placeImage;
  const painting = paint.textureId !== null && !placing;
  /** the mask is shown while it is painted and while its image is placed */
  const showMask = painting || placing;
  const interacting = paint.textureId !== null;
  const stroke = useRef<PaintStroke | ShapeStroke | null>(null);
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
  const fullVolume = useMemo(() => createFullVolumeTexture(), []);
  const { material, uniforms } = useMemo(
    () => createModelMaterial(getMatcap(), fullMask, fullVolume),
    [fullMask, fullVolume],
  );
  useEffect(
    () => () => {
      material.dispose();
      fullMask.dispose();
      fullVolume.dispose();
    },
    [material, fullMask, fullVolume],
  );
  // painted on the surface (a volume), or an older unwrapped mask until it is painted on
  const maskTexture = useMemo(
    () => (!mask ? null : isVolume(mask) ? createVolumeTexture(mask) : createMaskTexture(mask)),
    [mask],
  );
  useEffect(() => () => maskTexture?.dispose(), [maskTexture]);
  // the voxels next to the surface and which way it faces there: worked out once per model,
  // when painting starts
  const shell = useRef<{ mesh: Float32Array; shell: Shell } | null>(null);
  const shellOf = () => {
    if (shell.current?.mesh !== mesh) shell.current = { mesh, shell: shellFor(mesh) };
    return shell.current.shell;
  };

  // shown with the paint: the painted mask times the mask pattern (noise, stripes, image,
  // curvature ...), and for an Offset texture times its own pattern too (what it pushes out);
  // computed per pixel in the shader (patternShader.ts), so they are as sharp as the screen
  const settings = useSliceSettings();
  const ownPat = showMask && subject?.type === 'offset' ? (subject.pattern ?? null) : null;
  const maskPat = showMask ? (subject?.maskPattern ?? null) : null;
  const ownImage = useImageStore((s) =>
    paint.textureId ? s.images[`${paint.textureId}~pat`] : undefined,
  );
  const maskImage = useImageStore((s) =>
    paint.textureId ? s.images[`${paint.textureId}~mask`] : undefined,
  );
  const maskSlot = usePatternSlot(maskPat, maskImage, false, mesh, settings, maskShape);
  const ownSlot = usePatternSlot(ownPat, ownImage, true, mesh, settings, ownShape);
  const anyPattern = maskSlot.mode !== 0 || ownSlot.mode !== 0;
  // pictures and patterns are placed around each layer's centre, like the slicer does
  const centreTexture = useMemo(
    () => (anyPattern ? createCentreTexture(centreTable(mesh, settings)) : null),
    // the layer centres depend on the mesh only
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesh, anyPattern],
  );
  useEffect(() => () => centreTexture?.dispose(), [centreTexture]);
  useEffect(() => {
    const [s0, s1] = uniforms.slots;
    const ext = paintFrame(mesh).ext;
    setSlot(s0, centreTexture ? maskSlot.mode : 0, maskSlot.pattern, maskSlot, fullMask, ext);
    setSlot(s1, centreTexture ? ownSlot.mode : 0, ownSlot.pattern, ownSlot, fullMask, ext);
    if (centreTexture) uniforms.uCentre.value = centreTexture;
    invalidate();
  });

  // "show masks" (view options): every texture's mask, the selected texture's in another colour
  const overlay = useAllMasks(mesh, settings, showModel && !showMask);

  useEffect(() => {
    uniforms.uHeight.value = height;
    const f = paintFrame(mesh);
    uniforms.uFrame.value.set(f.ext, f.H);
    uniforms.uMode.value = showMask ? 1 : overlay ? 2 : 0;
    const vol = mask !== undefined && isVolume(mask);
    uniforms.uPaintVol.value = vol ? 1 : 0;
    uniforms.uMask.value = (!vol && maskTexture) || fullMask;
    uniforms.uPaint.value = (vol && maskTexture) || fullVolume;
    uniforms.uOthers.value = overlay?.others ?? fullVolume;
    uniforms.uSel.value = overlay?.sel ?? fullVolume;
    invalidate();
  }, [
    uniforms,
    mesh,
    height,
    showMask,
    mask,
    maskTexture,
    overlay,
    fullMask,
    fullVolume,
    invalidate,
  ]);

  // ---- painting
  const cursor = useRef<Mesh>(null);
  const cursorMaterial = useMemo(() => createBrushCursorMaterial(), []);
  useEffect(() => () => cursorMaterial.dispose(), [cursorMaterial]);
  useEffect(() => {
    const u = cursorMaterial.uniforms;
    // pictures are placed, not painted: a plain disc
    u.uEdge.value = placing ? 0.98 : Math.min(0.98, Math.max(0, paint.hardness / 100));
    u.uOpacity.value = placing ? 1 : paint.opacity / 100;
    (u.uColor.value as Color).set(paint.erase ? '#ff7a6b' : '#5aa9ff');
    invalidate();
  }, [cursorMaterial, placing, paint.hardness, paint.opacity, paint.erase, invalidate]);
  const stroking = useRef(false);

  const stamp = (p: Vector3, n: Vector3) => {
    const { textureId, erase, radius, hardness, opacity } = useUiStore.getState().paint;
    if (!textureId) return;
    if (placing) return; // placing is handled by the pointer events below
    const store = useMaskStore.getState();
    const brush = { radius, hardness: hardness / 100, opacity: opacity / 100, erase };
    // a Grid pattern's shape: painted in one tile, shown in all
    const shapeOf = useUiStore.getState().paint.shape;
    const owner = useSettingsStore.getState().textures.find((t) => t.id === textureId);
    const pattern = shapeOf?.endsWith('~pat') ? owner?.pattern : owner?.maskPattern;
    if (shapeOf && pattern) {
      const key = shapeKey(shapeOf);
      let tile = store.masks[key];
      if (!tile) store.put(key, (tile = createShape()));
      if (!(stroke.current instanceof ShapeStroke))
        stroke.current = new ShapeStroke(tile, gridParams(pattern, paintFrame(mesh).ext));
      stroke.current.stamp(p.x, p.y, p.z, brush);
      const slot = shapeOf.endsWith('~pat') ? ownSlot : maskSlot;
      if (slot.pic) slot.pic.needsUpdate = true;
      const now = performance.now();
      if (now - lastCommit.current > LIVE_COMMIT_MS) {
        lastCommit.current = now;
        useMaskStore.getState().commit();
      }
      invalidate();
      return;
    }
    const sh = shellOf();
    let target = store.ensure(textureId, erase ? 255 : 0, sh.dims);
    const fits =
      isVolume(target) &&
      target.width === sh.dims.nx &&
      target.height === sh.dims.ny &&
      target.depth === sh.dims.nz;
    if (!fits) {
      // an older unwrapped mask (or one made for another model): onto this model's surface,
      // looking as it did
      target = toSurfacePaint(target, sh.frame, sh.dims);
      store.put(textureId, target);
      stroke.current = null;
    }
    if (!(stroke.current instanceof PaintStroke)) stroke.current = new PaintStroke(target, sh);
    stroke.current.stamp(p.x, p.y, p.z, n.x, n.y, n.z, brush);
    const tex = useMaskStore.getState().masks[textureId];
    if (tex === target && maskTexture && fits) maskTexture.needsUpdate = true;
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
      pauseHistory(false); // the stroke is one step (and its mask is copied once)
    };
    window.addEventListener('pointerup', end);
    return () => window.removeEventListener('pointerup', end);
  }, []);

  /** where a picture goes for a point on the surface: angle around Z and height */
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
    pauseHistory(true);
    if (e.face) stamp(e.point, e.face.normal);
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
    if (stroking.current && e.face) stamp(e.point, e.face.normal);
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
