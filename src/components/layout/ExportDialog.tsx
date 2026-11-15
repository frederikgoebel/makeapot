import { useEffect, useMemo, useState } from 'react';
import { slicePreviewProject } from '../../actions/projectManager';
import { safeName, saveBlob } from '../../actions/files';
import { curvesFileSize, curvesGlb, curvesObj, toolpathCurves } from '../../core/export/curves';
import {
  exportFile,
  exportGeometry,
  exportSize,
  exportTriangles,
  levelInfo,
  type ExportOptions,
} from '../../core/export/previewExport';
import { mesh3dmSize, write3dm } from '../../core/export/rhino';
import type { SliceSettings, ToolpathResult } from '../../core/types';
import { useExportStore } from '../../store/exportStore';
import { Modal } from '../ui/Modal';
import { Slider } from '../ui/Slider';
import { Button, Segmented, Toggle } from '../ui/controls';
import styles from './history.module.css';

type Content = 'mesh' | 'curves';
type Format = 'stl' | 'obj' | 'glb' | '3dm';

const CONTENTS = [
  ['mesh', 'Mesh (printed beads)'],
  ['curves', 'Curves (toolpath)'],
] as const satisfies readonly (readonly [Content, string])[];
const FORMATS = [
  ['stl', 'STL'],
  ['obj', 'OBJ'],
  ['glb', 'GLB'],
  ['3dm', '3DM'],
] as const satisfies readonly (readonly [Format, string])[];

const NOTE: Record<Content, Record<Format, string>> = {
  mesh: {
    stl: 'One mesh, in mm. Opens everywhere; no groups, so blobs are merged in as spheres.',
    obj: 'Objects “beads” and “blobs”, in mm (Z up). Opens in Blender, Rhino, most 3D tools.',
    glb: 'Binary glTF with nodes “beads” and “blobs” (in metres, Y up, with normals): the smallest mesh file.',
    '3dm':
      'Rhino file (mm, Z up): the beads as a mesh on the layer “Preview mesh::Beads”, blobs on “Preview mesh::Blobs” (grouped).',
  },
  curves: {
    stl: 'STL holds only triangles: no curves.',
    obj: 'Polylines (mm, Z up), one object per print layer and part (“Wall 12”), grouped by part; blobs as points. Rhino imports them as curves.',
    glb: 'Line strips in nodes per part (Floor, Wall …), blobs as a point cloud (metres, Y up).',
    '3dm':
      'Rhino file for Grasshopper: polylines (mm, Z up), one per print layer, on the sub-layers Toolpath::Floor / Wall / Top / Infill, each part one group, with the print layer as user text; blobs as points in the group and layer “Blobs” with their dwell time and volume.',
  },
};
const MIME: Record<Format, string> = {
  stl: 'model/stl',
  obj: 'model/obj',
  glb: 'model/gltf-binary',
  '3dm': 'application/octet-stream',
};

const size = (b: number) =>
  b >= 1e6 ? `${(b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`;
const count = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : `${n}`;

type Sliced = { result: ToolpathResult; settings: SliceSettings; name: string };

/** Options for "Download preview model": mesh or curves, detail, blobs, file type, size. */
export function ExportDialog() {
  const id = useExportStore((s) => s.projectId);
  const close = useExportStore((s) => s.close);
  if (!id) return null;
  return <ExportDialogBody key={id} id={id} close={close} />;
}

function ExportDialogBody({ id, close }: { id: string; close: () => void }) {
  const [sliced, setSliced] = useState<Sliced | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState<Content>('mesh');
  const [format, setFormat] = useState<Format>('stl');
  const [detail, setDetail] = useState(3);
  const [blobsOn, setBlobsOn] = useState(true);
  const [blobsAs, setBlobsAs] = useState<'spheres' | 'points'>('spheres');

  useEffect(() => {
    let live = true;
    slicePreviewProject(id).then(
      (s) => live && setSliced(s),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const curvesMode = content === 'curves';
  const hasBlobs = !!sliced && sliced.result.dwell.some((d) => d > 0);
  const blobs = blobsOn && hasBlobs;
  // STL has no points: blobs are spheres there
  const blobShape = format === 'stl' ? 'spheres' : blobsAs;

  const geo = useMemo(
    () =>
      sliced?.result.bead && !curvesMode
        ? exportGeometry(
            sliced.result,
            sliced.result.bead,
            { detail, blobs },
            sliced.settings.extrusionRate,
            sliced.settings.layerHeight,
          )
        : null,
    [sliced, curvesMode, detail, blobs],
  );
  const curves = useMemo(
    () =>
      sliced && curvesMode
        ? toolpathCurves(sliced.result, sliced.settings.layerHeight, sliced.settings.extrusionRate)
        : null,
    [sliced, curvesMode],
  );
  const meshOpts = (f: Exclude<Format, '3dm'>): ExportOptions => ({
    detail,
    blobs,
    blobsAs: blobShape,
    format: f,
  });
  const info = levelInfo(detail);

  let estimate = '';
  if (curves && format !== 'stl')
    estimate = `≈ ${size(curvesFileSize(curves, blobs, format))} · ${count(curves.curves.length)} curves${blobs ? ` · ${count(curves.blobs.length)} blob points` : ''}`;
  else if (geo) {
    const tris = exportTriangles(geo, meshOpts(format === '3dm' ? 'glb' : format));
    const bytes =
      format === '3dm' ? mesh3dmSize(geo, blobs, blobShape) : exportSize(geo, meshOpts(format));
    estimate = `≈ ${size(bytes)} · ${count(tris)} triangles`;
  }
  const ready = !!sliced && (curvesMode ? !!curves && format !== 'stl' : !!geo);

  const download = async () => {
    if (!sliced || !ready) return;
    const name = safeName(sliced.name);
    const suffix = curvesMode ? 'toolpath' : 'preview';
    setBusy(true);
    try {
      let bytes: Uint8Array;
      if (format === '3dm')
        bytes = await write3dm(
          curves
            ? { kind: 'curves', curves: curves.curves, blobs: curves.blobs }
            : { kind: 'mesh', geometry: geo!, blobsAs: blobShape },
          { blobs, name: sliced.name },
        );
      else if (curves)
        bytes =
          format === 'obj'
            ? new TextEncoder().encode(curvesObj(curves, blobs))
            : curvesGlb(curves, blobs);
      else bytes = exportFile(geo!, meshOpts(format));
      saveBlob(bytes as Uint8Array<ArrayBuffer>, `${name}-${suffix}.${format}`, MIME[format]);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal title="Download preview model" onClose={close}>
      <p className={styles.note}>
        {curvesMode
          ? `The toolpath of “${sliced?.name ?? '…'}” as curves and points, e.g. for Rhino / Grasshopper.`
          : `The printed clay beads of “${sliced?.name ?? '…'}”, as the print preview shows them.`}
      </p>
      {error && <p className={styles.note}>Could not export: {error}</p>}
      {!sliced && !error && <p className={styles.note}>Slicing…</p>}
      {sliced && (
        <div className={styles.exportForm}>
          <span className={styles.exportLabel}>Content</span>
          <Segmented
            label="Content"
            value={content}
            options={CONTENTS}
            onChange={(c) => {
              setContent(c);
              if (c === 'curves' && format === 'stl') setFormat('3dm');
            }}
          />
          {!curvesMode && (
            <>
              <Slider
                label="Resolution"
                value={detail}
                min={1}
                max={5}
                step={1}
                unit=""
                hint="How detailed the beads are: sides of each bead's cross-section and how many path points are kept. Lower = smaller file."
                onChange={setDetail}
              />
              <p className={styles.exportDetail}>
                {info.sides}-sided beads,{' '}
                {info.step === 1 ? 'every' : info.step === 2 ? 'every 2nd' : `every ${info.step}th`}{' '}
                path point
              </p>
            </>
          )}
          <Toggle
            label={hasBlobs ? 'Include blobs' : 'Include blobs (this print has none)'}
            checked={blobs}
            onChange={setBlobsOn}
          />
          {blobs && !curvesMode && (
            <>
              <span className={styles.exportLabel}>Blobs as</span>
              <Segmented
                label="Blobs as"
                value={blobShape}
                options={[
                  ['spheres', 'Spheres'],
                  ['points', 'Points'],
                ]}
                disabled={(v) => v === 'points' && format === 'stl'}
                onChange={setBlobsAs}
              />
            </>
          )}
          <span className={styles.exportLabel}>File type</span>
          <Segmented
            label="File type"
            value={format}
            options={FORMATS}
            disabled={(v) => v === 'stl' && curvesMode}
            onChange={setFormat}
          />
          <p className={styles.exportDetail}>{NOTE[content][format]}</p>
          {estimate && <p className={styles.exportSize}>{estimate}</p>}
        </div>
      )}
      <div className={styles.exportButtons}>
        <Button variant="primary" disabled={!ready || busy} onClick={() => void download()}>
          {busy ? 'Preparing…' : 'Download'}
        </Button>
        <Button onClick={close}>Cancel</Button>
      </div>
    </Modal>
  );
}
