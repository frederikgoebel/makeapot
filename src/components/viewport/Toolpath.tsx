import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  PointsMaterial,
  Points,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { ToolpathResult } from '../../core/types';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore, type ColorMode } from '../../store/uiStore';
import { buildBeadMesh } from './beadGeometry';
import { clipByLayerFrom, clipLinesByLayerFrom, useLayerFromClip } from './layerClip';
import { visiblePointCount } from './pathUtils';
import { useEffectiveView } from './useEffectiveView';
import { colorModesFor, pointColors } from './toolpathColors';

/** Round sprite for the pause dots (points are square by default). */
function dotTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(16, 16, 15, 0, 2 * Math.PI);
    g.fill();
  }
  return new CanvasTexture(c);
}

/** Crisp, unlit screen-space lines (px). */
const LINE_PX = 1.5;

/** One batch of unlit, screen-space lines: crisp at any zoom and not affected by lighting. */
function buildLines(
  res: ToolpathResult,
  mode: ColorMode,
  layerHeight: number,
  overhangLimit: number,
  ohLoad: boolean,
): { object: LineSegments2; material: LineMaterial } {
  const colors = pointColors(res, mode, layerHeight, overhangLimit, ohLoad);
  const segments = res.count - 1;
  const pos = new Float32Array(segments * 6);
  const col = new Float32Array(segments * 6);
  for (let i = 0; i < segments; i++) {
    for (let k = 0; k < 3; k++) {
      pos[6 * i + k] = res.xyz[3 * i + k];
      pos[6 * i + 3 + k] = res.xyz[3 * (i + 1) + k];
      col[6 * i + k] = col[6 * i + 3 + k] = colors[3 * (i + 1) + k];
    }
  }
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(pos);
  geometry.setColors(col);
  const material = new LineMaterial({
    vertexColors: true,
    linewidth: LINE_PX,
    alphaToCoverage: true,
  });
  clipLinesByLayerFrom(material);
  const object = new LineSegments2(geometry, material);
  object.frustumCulled = false;
  return { object, material };
}

export function Toolpath() {
  const { invalidate, size } = useThree();
  const result = useSliceStore((s) => s.result);
  const settings = useSliceStore((s) => s.usedSettings);
  const view = useEffectiveView();
  const picked = useUiStore((s) => s.colorMode);
  const layer = useUiStore((s) => s.layer);
  useLayerFromClip();
  const showBeads = useUiStore((s) => s.showBeads);
  const ohLoad = useUiStore((s) => s.ohLoad);

  const mode = useMemo(
    () => (result && colorModesFor(result).includes(picked) ? picked : 'height'),
    [result, picked],
  );
  const layerHeight = settings?.layerHeight ?? 1;
  const overhangLimit = settings?.overhangMax ?? 25;

  // only built while the layer view shows them (the clay preview has its own mesh)
  const shown = view === 'layers';
  const lines = useMemo(
    () => (result && shown ? buildLines(result, mode, layerHeight, overhangLimit, ohLoad) : null),
    [result, shown, mode, layerHeight, overhangLimit, ohLoad],
  );

  // real bead size: the same colours on swept bead geometry (unlit)
  const beads = useMemo(() => {
    if (!result || !showBeads || view !== 'layers') return null;
    const colors = pointColors(result, mode, layerHeight, overhangLimit, ohLoad);
    return buildBeadMesh(result, layerHeight, 0.2, colors);
  }, [result, showBeads, view, mode, layerHeight, overhangLimit, ohLoad]);
  const beadMaterial = useMemo(
    () => clipByLayerFrom(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })),
    [],
  );
  useEffect(() => () => beadMaterial.dispose(), [beadMaterial]);
  useEffect(() => () => beads?.geometry.dispose(), [beads]);
  useEffect(() => {
    if (!beads || !result) return;
    beads.geometry.setDrawRange(
      0,
      beads.indexCountForPoints(visiblePointCount(result, layer, layerHeight)),
    );
    invalidate();
  }, [beads, result, layer, layerHeight, invalidate]);

  // pauses (clay blobs): a bright dot at every point where the nozzle stands still extruding
  // (only with the Floor / wall colours, where the legend lists them)
  const pauses = useMemo(() => {
    if (!result || !shown || mode !== 'feature') return null;
    const idx: number[] = [];
    for (let i = 0; i < result.count; i++) if (result.dwell[i] > 0) idx.push(i);
    if (!idx.length) return null;
    const pos = new Float32Array(idx.length * 3);
    idx.forEach((i, n) => pos.set(result.xyz.subarray(3 * i, 3 * i + 3), 3 * n));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
    const material = new PointsMaterial({
      color: '#e8b24a',
      size: 7,
      sizeAttenuation: false,
      map: dotTexture(),
      alphaTest: 0.4,
      transparent: true,
    });
    clipByLayerFrom(material);
    const object = new Points(geometry, material);
    object.frustumCulled = false;
    return { object, geometry, material, idx };
  }, [result, shown, mode]);
  useEffect(
    () => () => {
      pauses?.geometry.dispose();
      pauses?.material.map?.dispose();
      pauses?.material.dispose();
    },
    [pauses],
  );
  useEffect(() => {
    if (!pauses || !result) return;
    const visible = visiblePointCount(result, layer, layerHeight);
    pauses.geometry.setDrawRange(0, pauses.idx.filter((i) => i < visible).length);
    invalidate();
  }, [pauses, result, layer, layerHeight, invalidate]);

  useEffect(
    () => () => {
      lines?.object.geometry.dispose();
      lines?.material.dispose();
    },
    [lines],
  );

  useEffect(() => {
    lines?.material.resolution.set(size.width, size.height);
    invalidate();
  }, [lines, size, invalidate]);

  // layer clipping: only draw segments that end at or below the chosen height
  useEffect(() => {
    if (!result || !lines) return;
    const points = visiblePointCount(result, layer, layerHeight);
    (lines.object.geometry as LineSegmentsGeometry).instanceCount = Math.max(0, points - 1);
    invalidate();
  }, [lines, result, layer, layerHeight, invalidate]);

  if (view !== 'layers' || !lines) return null;
  return (
    <>
      {beads ? (
        <mesh geometry={beads.geometry} material={beadMaterial} frustumCulled={false} />
      ) : (
        <primitive object={lines.object} />
      )}
      {pauses && <primitive object={pauses.object} />}
    </>
  );
}
