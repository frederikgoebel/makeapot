import wasmUrl from 'rhino3dm/rhino3dm.wasm?url';
import { FEATURE_LAYERS, type PathBlob, type PathCurve } from './curves';
import { blobMesh, type ExportGeometry } from './previewExport';

/** Layer colours (r, g, b) in the Rhino file. */
const COLORS: Record<string, [number, number, number]> = {
  Floor: [80, 140, 230],
  Wall: [214, 120, 80],
  Top: [240, 200, 90],
  Infill: [120, 190, 120],
  Blobs: [230, 80, 160],
  Beads: [214, 160, 120],
};

type Rhino = Awaited<ReturnType<typeof import('rhino3dm').default>>;
let loading: Promise<Rhino> | null = null;
/** rhino3dm (WebAssembly, ~2.6 MB) loads only when a .3dm is exported. */
function rhino(): Promise<Rhino> {
  loading ??= import('rhino3dm/rhino3dm.module.js').then((mod) =>
    (mod.default as unknown as (o: object) => Promise<Rhino>)({ locateFile: () => wasmUrl }),
  );
  return loading;
}

/** What goes into the .3dm: the toolpath as curves, or the printed beads as a mesh. */
export type Rhino3dmContent =
  | { kind: 'curves'; curves: PathCurve[]; blobs: PathBlob[] }
  | { kind: 'mesh'; geometry: ExportGeometry; blobsAs: 'spheres' | 'points' };

/**
 * A Rhino file (.3dm, mm, Z up) for Rhino / Grasshopper. Curves: polylines on the sub-layers
 * Toolpath::Floor / Wall / Top / Infill (one group per part) with print_layer, part and z_mm as
 * user text. Mesh: the printed beads as one mesh on "Preview mesh::Beads". Blobs: points
 * (dwell_s, volume_mm3, radius_mm, all in the group "Blobs") or sphere meshes on "…::Blobs".
 */
export async function write3dm(
  content: Rhino3dmContent,
  opts: { blobs: boolean; name: string },
): Promise<Uint8Array> {
  const rh = await rhino();
  const file = new rh.File3dm();
  file.settings().modelUnitSystem = rh.UnitSystem.Millimeters;
  file.strings().set('source', `clay slicer: ${opts.name}`);
  // one parent layer ("Toolpath" or "Preview mesh") with a sub-layer per part (Floor, Wall …,
  // Blobs), and per part one group, so a part is picked as a whole in Rhino / Grasshopper
  const parent = new rh.Layer();
  parent.name = content.kind === 'curves' ? 'Toolpath' : 'Preview mesh';
  const parentId = file.layers().get(file.layers().add(parent)).id;
  const layers = new Map<string, number>();
  const groups = new Map<string, number>();
  const layerIndex = (name: string) => {
    let i = layers.get(name);
    if (i === undefined) {
      const l = new rh.Layer();
      l.name = name;
      l.parentLayerId = parentId;
      const [r, g, b] = COLORS[name] ?? [200, 200, 200];
      l.color = { r, g, b, a: 255 };
      i = file.layers().add(l);
      layers.set(name, i);
    }
    return i;
  };
  const groupIndex = (name: string) => {
    let i = groups.get(name);
    if (i === undefined) {
      const g = new rh.Group();
      g.name = name;
      file.groups().add(g);
      i = file.groups().count - 1;
      groups.set(name, i);
    }
    return i;
  };
  const attrs = (layer: string) => {
    const at = new rh.ObjectAttributes();
    at.layerIndex = layerIndex(layer);
    at.addToGroup(groupIndex(layer));
    return at;
  };
  // three.js JSON is read as Y up and turned to Z up ((x, y, z) -> (x, -z, y)): hand it the
  // points turned the other way, so they arrive as they are
  const mesh = (pos: Float32Array, idx: Uint32Array) => {
    const yUp = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      yUp[i] = pos[i];
      yUp[i + 1] = pos[i + 2];
      yUp[i + 2] = -pos[i + 1];
    }
    return rh.Mesh.createFromThreejsJSON({
      data: {
        attributes: { position: { itemSize: 3, type: 'Float32Array', array: yUp } },
        index: { type: 'Uint32Array', array: idx },
      },
    });
  };

  if (content.kind === 'curves') {
    for (const k of content.curves) {
      const name = FEATURE_LAYERS[k.feature] ?? 'Other';
      const pl = new rh.Polyline(k.pts.length / 3);
      for (let i = 0; i < k.pts.length; i += 3) pl.add(k.pts[i], k.pts[i + 1], k.pts[i + 2]);
      const at = attrs(name);
      at.name = `${name} ${k.layer}`;
      at.setUserString('print_layer', String(k.layer));
      at.setUserString('part', name.toLowerCase());
      // (the first point is shared with the layer below: the height of the last one)
      at.setUserString('z_mm', k.pts[k.pts.length - 1].toFixed(3));
      file.objects().add(new rh.PolylineCurve(pl), at);
    }
    if (opts.blobs)
      for (const b of content.blobs) {
        const at = attrs('Blobs');
        at.setUserString('dwell_s', b.dwell.toFixed(3));
        at.setUserString('volume_mm3', b.volume.toFixed(1));
        at.setUserString('radius_mm', Math.cbrt((3 * b.volume) / (4 * Math.PI)).toFixed(2));
        file.objects().addPoint([b.x, b.y, b.z], at);
      }
  } else {
    const g = content.geometry;
    const at = attrs('Beads');
    at.name = 'beads';
    file.objects().add(mesh(g.beads.pos, g.beads.idx), at);
    const nb = g.blobs.radius.length;
    if (opts.blobs && nb) {
      if (content.blobsAs === 'spheres') {
        const b = blobMesh(g);
        const ba = attrs('Blobs');
        ba.name = 'blobs';
        file.objects().add(mesh(b.pos, b.idx), ba);
      } else
        for (let i = 0; i < nb; i++) {
          const ba = attrs('Blobs');
          ba.setUserString('radius_mm', g.blobs.radius[i].toFixed(2));
          file
            .objects()
            .addPoint(
              [g.blobs.centre[3 * i], g.blobs.centre[3 * i + 1], g.blobs.centre[3 * i + 2]],
              ba,
            );
        }
    }
  }
  return file.toByteArray();
}

/** Size estimate of a .3dm with the mesh (measured: ~43 bytes per mesh vertex). */
export function mesh3dmSize(
  g: ExportGeometry,
  blobs: boolean,
  blobsAs: 'spheres' | 'points',
): number {
  const nb = blobs ? g.blobs.radius.length : 0;
  const verts = g.beads.pos.length / 3 + (blobsAs === 'spheres' ? nb * 42 : 0);
  return 20000 + verts * 43 + (blobsAs === 'points' ? nb * 250 : 0);
}
