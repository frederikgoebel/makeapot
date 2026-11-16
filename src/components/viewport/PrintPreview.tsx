import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  DirectionalLight,
  Euler,
  InstancedMesh,
  MeshMatcapMaterial,
  Matrix4,
  PMREMGenerator,
  ShadowMaterial,
  SphereGeometry,
} from 'three';
import { lookOf, useLookStore } from '../../store/lookStore';
import { useShallow } from 'zustand/react/shallow';
import { createMatcapTexture } from './clayMatcap';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { bedExtent, bedRadius } from '../../core/bed';
import { useActiveProfile } from '../../hooks/useProfiles';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore } from '../../store/uiStore';
import { buildBeadMesh } from './beadGeometry';
import { createClayMaterial, createGrainTexture } from './clayMaterial';
import { clipByLayerFrom } from './layerClip';
import { visiblePointCount } from './pathUtils';
import { useEffectiveView } from './useEffectiveView';

/** Soft studio light for the clay preview: image-based fill plus one shadow-casting key light. */
function StudioLighting({ radius }: { radius: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    scene.environmentRotation.x = Math.PI / 2; // the room is Y-up, this scene is Z-up
    invalidate();
    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose();
      pmrem.dispose();
      invalidate();
    };
  }, [gl, scene, invalidate]);

  const reach = Math.max(radius * 1.6, 60);
  const key = useRef<DirectionalLight>(null);
  const fill = useRef<DirectionalLight>(null);
  const camera = useThree((s) => s.camera);
  const light = useLookStore(useShallow(lookOf));
  const ambient = light.ambient / 100;

  useEffect(() => {
    scene.environmentIntensity = 0.3 * ambient;
    invalidate();
  }, [scene, ambient, invalidate]);

  // The lights travel with the camera (around the vertical axis), so whatever you look at is lit.
  useFrame(() => {
    const a = Math.atan2(camera.position.y, camera.position.x);
    const place = (l: DirectionalLight | null, da: number, up: number, r: number) =>
      l?.position.set(Math.cos(a + da) * r, Math.sin(a + da) * r, up);
    const dist = reach * 2.2;
    const e = (Math.min(88, Math.max(2, light.height)) * Math.PI) / 180;
    place(key.current, (light.dir * Math.PI) / 180, dist * Math.sin(e), dist * Math.cos(e));
    place(fill.current, -0.9, reach * 0.8, reach * 1.5);
    scene.environmentRotation.copy(
      new Euler().setFromRotationMatrix(
        new Matrix4()
          .makeRotationZ(a + Math.PI / 4)
          .multiply(new Matrix4().makeRotationX(Math.PI / 2)),
      ),
    );
  });

  useEffect(invalidate, [light.height, light.dir, light.power, invalidate]);

  return (
    <>
      <hemisphereLight args={['#fff4e8', '#3a2c24', 0.25 * ambient]} position={[0, 0, 1]} />
      <directionalLight
        ref={fill}
        position={[-reach, -reach, reach]}
        intensity={(1.1 * light.fill) / 100}
        color="#e9f0ff"
      />
      <directionalLight
        ref={key}
        position={[reach * 1.2, -reach * 1.4, reach * 2]}
        intensity={(3 * light.power) / 100}
        color="#fff1e0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={1}
        shadow-camera-far={reach * 8}
        shadow-bias={-0.0004}
        shadow-normalBias={0.25}
      />
    </>
  );
}

/** The print as real geometry: every bead swept along the toolpath, lit like clay. */
export function PrintPreview() {
  const view = useEffectiveView();
  const result = useSliceStore((s) => s.result);
  const settings = useSliceStore((s) => s.usedSettings);
  const layer = useUiStore((s) => s.layer);
  const invalidate = useThree((s) => s.invalidate);
  const printer = useActiveProfile('printer');
  const [bedW, bedD] = bedExtent(printer);
  const round = printer.bedShape !== 'rect';
  const clayColor = useActiveProfile('clay').color;
  const layerHeight = settings?.layerHeight ?? 1;

  const grain = useMemo(() => createGrainTexture(), []);
  const clay = useMemo(() => clipByLayerFrom(createClayMaterial(grain)), [grain]);
  // matcap look (view option): lit from a picture of a lit clay sphere instead of the lights
  const matcapOn = useLookStore((s) => lookOf(s).matcap);
  const matcap = useMemo(
    () => clipByLayerFrom(new MeshMatcapMaterial({ matcap: createMatcapTexture() })),
    [],
  );
  useEffect(
    () => () => {
      matcap.matcap?.dispose();
      matcap.dispose();
    },
    [matcap],
  );
  const material = matcapOn ? matcap : clay;
  useEffect(() => {
    clay.color.set(clayColor);
    matcap.color.set(clayColor);
    invalidate();
  }, [clay, matcap, clayColor, invalidate]);
  const shadowCatcher = useMemo(() => new ShadowMaterial({ opacity: 0.35 }), []);
  useEffect(
    () => () => {
      clay.dispose();
      grain.dispose();
      shadowCatcher.dispose();
    },
    [clay, grain, shadowCatcher],
  );

  // clay blobs: a sphere of the extruded volume at every dwell point
  const blobs = useMemo(() => {
    if (!result || !settings || view !== 'preview') return null;
    const points: number[] = [];
    for (let i = 0; i < result.count; i++) if (result.dwell[i] > 0) points.push(i);
    if (!points.length) return null;
    const geo = new SphereGeometry(1, 20, 14);
    const mesh = new InstancedMesh(geo, material, points.length);
    const m = new Matrix4();
    points.forEach((i, n) => {
      const vol = settings.extrusionRate * result.dwell[i];
      const rad = Math.max(layerHeight / 2, Math.cbrt((3 * vol) / (4 * Math.PI)));
      const z = result.xyz[3 * i + 2] - layerHeight / 2 + 0.3 * (rad - layerHeight / 2);
      m.makeScale(rad, rad, rad).setPosition(result.xyz[3 * i], result.xyz[3 * i + 1], z);
      mesh.setMatrixAt(n, m);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return { mesh, geo, points };
  }, [result, settings, view, material, layerHeight]);
  useEffect(
    () => () => {
      blobs?.geo.dispose();
      blobs?.mesh.dispose();
    },
    [blobs],
  );

  const bead = useMemo(
    () => (result && view === 'preview' ? buildBeadMesh(result, layerHeight) : null),
    [result, view, layerHeight],
  );
  useEffect(() => () => bead?.geometry.dispose(), [bead]);

  // layer slider: draw only the indices of the visible segments
  useEffect(() => {
    if (!bead || !result) return;
    bead.geometry.setDrawRange(
      0,
      bead.indexCountForPoints(visiblePointCount(result, layer, layerHeight)),
    );
    if (blobs) {
      const visible = visiblePointCount(result, layer, layerHeight);
      blobs.mesh.count = blobs.points.filter((i) => i < visible).length;
    }
    invalidate();
  }, [bead, blobs, result, layer, layerHeight, invalidate]);

  if (view !== 'preview' || !bead) return null;
  return (
    <>
      <StudioLighting radius={bedRadius(printer)} />
      <mesh
        geometry={bead.geometry}
        material={material}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      {blobs && <primitive object={blobs.mesh} />}
      <mesh position={[0, 0, 0.05]} receiveShadow material={shadowCatcher}>
        {round ? <circleGeometry args={[bedW / 2, 96]} /> : <planeGeometry args={[bedW, bedD]} />}
      </mesh>
    </>
  );
}
