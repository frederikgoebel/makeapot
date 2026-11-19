import { useEffect, useMemo } from 'react';
import { BufferGeometry, Shape, ShapeGeometry, Vector2, Vector3 } from 'three';
import { bedExtent } from '../../core/bed';
import { useActiveProfile } from '../../hooks/useProfiles';
import { BedRuler } from './BedRuler';

/** The bed edge at height z: a circle, or the rectangle of a cartesian printer. */
function outline(round: boolean, w: number, d: number, z: number): Vector3[] {
  if (!round)
    return [
      new Vector3(-w / 2, -d / 2, z),
      new Vector3(w / 2, -d / 2, z),
      new Vector3(w / 2, d / 2, z),
      new Vector3(-w / 2, d / 2, z),
    ];
  const pts: Vector3[] = [];
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    pts.push(new Vector3((Math.cos(a) * w) / 2, (Math.sin(a) * w) / 2, z));
  }
  return pts;
}

/** Grid lines every `step` mm, clipped to the bed. */
function grid(round: boolean, w: number, d: number, step: number): Vector3[] {
  const pts: Vector3[] = [];
  const r = w / 2;
  for (let v = -Math.floor(w / 2 / step) * step; v <= w / 2; v += step) {
    const h = round ? Math.sqrt(Math.max(0, r * r - v * v)) : d / 2;
    pts.push(new Vector3(v, -h, 0), new Vector3(v, h, 0));
  }
  for (let v = -Math.floor(d / 2 / step) * step; v <= d / 2; v += step) {
    const h = round ? Math.sqrt(Math.max(0, r * r - v * v)) : w / 2;
    pts.push(new Vector3(-h, v, 0), new Vector3(h, v, 0));
  }
  return pts;
}

/** Build volume: bed plate, grid, outline at the bed and at the top, and corner posts. */
export function Bed() {
  const printer = useActiveProfile('printer');
  const { buildHeight } = printer;
  const round = printer.bedShape !== 'rect';
  const [w, d] = bedExtent(printer);
  const step = Math.max(w, d) > 600 ? 50 : 20;

  const geo = useMemo(() => {
    const plate = new ShapeGeometry(
      new Shape(outline(round, w, d, 0).map((p) => new Vector2(p.x, p.y))),
      24,
    );
    const floorRing = new BufferGeometry().setFromPoints(outline(round, w, d, 0));
    const topRing = new BufferGeometry().setFromPoints(outline(round, w, d, buildHeight));
    const corners = round
      ? [0, 1, 2, 3].map((i) => outline(true, w, d, 0)[i * 32])
      : outline(false, w, d, 0);
    const posts = new BufferGeometry().setFromPoints(
      corners.flatMap((p) => [p, new Vector3(p.x, p.y, buildHeight)]),
    );
    const lines = new BufferGeometry().setFromPoints(grid(round, w, d, step));
    return { plate, floorRing, topRing, posts, lines };
  }, [round, w, d, buildHeight, step]);
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);

  return (
    <group>
      <mesh position={[0, 0, -0.2]} geometry={geo.plate}>
        <meshBasicMaterial color="#202023" />
      </mesh>
      <lineSegments geometry={geo.lines}>
        <lineBasicMaterial color="#2a2a2e" />
      </lineSegments>
      <lineLoop geometry={geo.floorRing}>
        <lineBasicMaterial color="#5b5b62" />
      </lineLoop>
      <lineLoop geometry={geo.topRing}>
        <lineBasicMaterial color="#2e2e33" />
      </lineLoop>
      <BedRuler />
      <lineSegments geometry={geo.posts}>
        <lineBasicMaterial color="#2e2e33" />
      </lineSegments>
    </group>
  );
}
