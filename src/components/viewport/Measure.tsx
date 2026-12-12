import { useEffect, useMemo, useRef, useState } from 'react';
import { Html, Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import {
  distance,
  distanceLabel,
  radiusLabel,
  radiusOf,
  type P3,
} from '../../core/geometry/measure';
import { floorBelowLayers } from '../../core/toolpath/rings';
import { useMeshStore } from '../../store/meshStore';
import { useSliceStore } from '../../store/sliceStore';
import { useEffectiveView } from './useEffectiveView';
import { activeProfile, useSettingsStore } from '../../store/settingsStore';
import { useUiStore, type MeasureMode } from '../../store/uiStore';
import styles from './viewport.module.css';

const COLOR = '#ffd166';

/**
 * The measure tool: click two points on the model for the distance between them (optionally
 * the second at the height of the first), or one point for its radius around the Z axis (the
 * bed centre). Shown at print size and dried size. In the Layers view and the print preview only
 * the part between the layer slider's handles can be picked. A click that is a drag (turning the view)
 * does not count; Esc clears.
 */
export function Measure() {
  const on = useUiStore((s) => s.measure.on);
  const mode = useUiStore((s) => s.measure.mode);
  const samePlane = useUiStore((s) => s.measure.samePlane);
  const painting = useUiStore((s) => s.paint.textureId !== null);
  const mesh = useMeshStore((s) => s.mesh);
  if (!on || painting || !mesh) return null;
  return <MeasureTool key={`${mode}`} mesh={mesh} mode={mode} samePlane={samePlane} />;
}

/** The model as a hidden, fast-to-hit mesh (a bounding volume tree over its triangles). */
function useTarget(mesh: Float32Array): Mesh {
  const target = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(mesh, 3));
    g.boundsTree = new MeshBVH(g);
    const m = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
    m.raycast = acceleratedRaycast;
    return m;
  }, [mesh]);
  useEffect(
    () => () => {
      target.geometry.boundsTree = undefined;
      target.geometry.dispose();
      (target.material as MeshBasicMaterial).dispose();
    },
    [target],
  );
  return target;
}

function MeasureTool({
  mesh,
  mode,
  samePlane,
}: {
  mesh: Float32Array;
  mode: MeasureMode;
  samePlane: boolean;
}) {
  const { gl, camera } = useThree();
  const target = useTarget(mesh);
  const shrink = useSettingsStore((s) => activeProfile(s, 'clay').shrinkagePct);
  const range = useShownRange();
  const [pts, setPts] = useState<P3[]>([]);
  const [hover, setHover] = useState<P3 | null>(null);
  // the latest values for the event handlers below
  const live = useRef({ pts, samePlane, mode, range });
  useEffect(() => {
    live.current = { pts, samePlane, mode, range };
  }, [pts, samePlane, mode, range]);

  useEffect(() => {
    const el = gl.domElement;
    const ray = new Raycaster();
    const ndc = new Vector2();
    const hit = new Vector3();
    const pick = (e: PointerEvent): P3 | null => {
      const box = el.getBoundingClientRect();
      ndc.set(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        -((e.clientY - box.top) / box.height) * 2 + 1,
      );
      ray.setFromCamera(ndc, camera);
      const { pts: p, samePlane: flat, mode: m, range: zr } = live.current;
      // the second point of a distance at the height of the first: on that horizontal plane
      if (m === 'distance' && flat && p.length === 1) {
        const plane = new Plane(new Vector3(0, 0, 1), -p[0][2]);
        return ray.ray.intersectPlane(plane, hit) ? [hit.x, hit.y, hit.z] : null;
      }
      // the nearest hit on the part of the model that is shown (the layer slider cuts the
      // Layers view and the print preview: hits on the cut-away part are passed through)
      const h = ray
        .intersectObject(target, false)
        .find((i) => i.point.z >= zr[0] && i.point.z <= zr[1]);
      return h ? [h.point.x, h.point.y, h.point.z] : null;
    };
    let down: { x: number; y: number } | null = null;
    let frame = 0;
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0 || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 4) return; // turning the view
      const p = pick(e);
      if (!p) return;
      const { pts: cur, mode: m } = live.current;
      setPts(m === 'radius' || cur.length !== 1 ? [p] : [cur[0], p]);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setHover(pick(e)));
    };
    const onLeave = () => setHover(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPts([]);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKey);
    };
  }, [gl, camera, target]);

  if (mode === 'radius') {
    const p = pts[0] ?? hover;
    if (!p) return null;
    const r = radiusOf(p);
    const c: P3 = [0, 0, p[2]];
    const ring: P3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      ring.push([r * Math.cos(a), r * Math.sin(a), p[2]]);
    }
    return (
      <group>
        <Line points={ring as [number, number, number][]} {...LINE} lineWidth={1.5} />
        <Line points={[c, p] as [number, number, number][]} {...LINE} />
        <Dot p={p} />
        <Dot p={c} />
        <Label at={mid(c, p)} {...radiusLabel(r, shrink)} faded={!pts[0]} />
      </group>
    );
  }
  const a = pts[0];
  const b = pts[1] ?? (a ? hover : null);
  if (!a) return hover ? <Dot p={hover} /> : null;
  return (
    <group>
      <Dot p={a} />
      {b && (
        <>
          <Line points={[a, b] as [number, number, number][]} {...LINE} />
          <Dot p={b} />
          <Label at={mid(a, b)} {...distanceLabel(distance(a, b), shrink)} faded={!pts[1]} />
        </>
      )}
    </group>
  );
}

/**
 * The heights (model mm) the view shows: everything in the model view; in the Layers view and
 * the print preview, between the layer slider's handles (as those cut the path).
 */
function useShownRange(): [number, number] {
  const view = useEffectiveView();
  const layer = useUiStore((s) => s.layer);
  const from = useUiStore((s) => s.layerFrom);
  const used = useSliceStore((s) => s.usedSettings);
  return useMemo((): [number, number] => {
    if (view === 'model' || !used) return [-Infinity, Infinity];
    const h = used.layerHeight;
    // the path is printed above a floor below the model, if any
    const zOff = floorBelowLayers(used) * h;
    const lo = from > 0 ? (from + 0.5) * h - zOff : -Infinity;
    const hi = layer === null ? Infinity : (layer + 1) * h - zOff;
    return [lo, hi];
  }, [view, layer, from, used]);
}

const LINE = { color: COLOR, lineWidth: 2, depthTest: false, renderOrder: 10 } as const;

const mid = (a: P3, b: P3): P3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

function Dot({ p }: { p: P3 }) {
  return (
    <Html position={p as [number, number, number]} center zIndexRange={[20, 0]}>
      <div className={styles.measureDot} />
    </Html>
  );
}

function Label({
  at,
  print,
  dried,
  faded,
}: {
  at: P3;
  print: string;
  dried: string;
  faded: boolean;
}) {
  return (
    <Html position={at as [number, number, number]} center zIndexRange={[21, 0]}>
      <div
        className={faded ? `${styles.measureLabel} ${styles.measureFaded}` : styles.measureLabel}
      >
        <span>{print}</span>
        <small>dried {dried}</small>
      </div>
    </Html>
  );
}
