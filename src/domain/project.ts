import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { parseStl, writeStl } from '../core/io/stl';
import { coerceShape, type ShapeSpec } from '../core/shape/shape';
import { decodeMask, encodeMask } from '../core/textures/paint';
import type { Mask, TextureLayer } from '../core/types';
import type { SavedHistory } from './history';
import { decalToOffset, isDecal, moveDecalImages } from './legacyDecal';
import { DEFAULT_PRINT, migrateGridTexture, newTexture, type PrintSettings } from './print';
import { coerceProfile, PROFILE_KINDS, type ProfileKind, type ProfileMap } from './profiles';

export const PROJECT_FORMAT = 'clay-slicer-project';

/** Everything that defines a print, independent of any UI state. */
export interface ProjectData {
  /** the project's name (file name, G-code name, title bar) */
  name: string;
  /** name of the model inside it; older files have none and use `name` */
  modelName?: string;
  raw: Float32Array | null;
  /** set when the model was drawn with the shape tool (raw is then just its mesh) */
  shape: ShapeSpec | null;
  /** The three active profiles (embedded in full so the project is self-contained). */
  profiles: { [K in ProfileKind]: ProfileMap[K] };
  print: PrintSettings;
  textures: TextureLayer[];
  /** painted masks by key (a layer's id, or a Painted node's mask key) */
  masks: Record<string, Mask>;
  /** pictures: of mask patterns by `<id>~mask`, of Offset patterns by `<id>~pat` */
  images: Record<string, Mask>;
  /** the undo history, when the file has one */
  history?: SavedHistory;
}

interface ProjectJson {
  format: typeof PROJECT_FORMAT;
  version: 1;
  name: string;
  modelName?: string;
  shape?: ShapeSpec;
  profiles: Record<ProfileKind, unknown>;
  print: PrintSettings;
  textures: TextureLayer[];
}

/** Keys of the painted masks and pictures a project uses (by its layers). */
export function usedKeys(p: Pick<ProjectData, 'textures'>): {
  masks: string[];
  images: string[];
} {
  const masks = new Set<string>();
  const images = new Set<string>();
  for (const t of p.textures) {
    // the painted mask, and the painted shapes of Grid patterns
    masks.add(t.id).add(`${t.id}~mask~shape`).add(`${t.id}~pat~shape`);
    images.add(`${t.id}~mask`).add(`${t.id}~pat`);
  }
  return { masks: [...masks], images: [...images] };
}

const IMAGE_DIRS: [suffix: string, dir: string][] = [
  ['~mask', 'maskimages'],
  ['~pat', 'patimages'],
];

/** Pack a project into a zip: project.json, model.stl, masks/<textureId>.bin, profiles/*.json. */
export function writeProject(p: ProjectData): Uint8Array {
  const json: ProjectJson = {
    format: PROJECT_FORMAT,
    version: 1,
    name: p.name,
    ...(p.modelName ? { modelName: p.modelName } : {}),
    ...(p.shape ? { shape: p.shape } : {}),
    profiles: p.profiles,
    print: p.print,
    textures: p.textures,
  };
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify(json, null, 2)),
  };
  if (p.raw) files['model.stl'] = new Uint8Array(writeStl(p.raw));
  for (const kind of PROFILE_KINDS)
    files[`profiles/${kind}-${p.profiles[kind].id}.json`] = strToU8(
      JSON.stringify(p.profiles[kind], null, 2),
    );
  const keys = usedKeys(p);
  for (const key of keys.masks) {
    const m = p.masks[key];
    if (m) files[`masks/${key}.bin`] = encodeMask(m);
  }
  // maskimages/<id>.bin, patimages/<id>.bin: width and height as uint16 LE, then the bytes
  for (const key of keys.images) {
    const im = p.images[key];
    const kind = IMAGE_DIRS.find(([suffix]) => key.endsWith(suffix));
    if (!im || !kind) continue;
    const buf = new Uint8Array(4 + im.data.length);
    new DataView(buf.buffer).setUint16(0, im.width, true);
    new DataView(buf.buffer).setUint16(2, im.height, true);
    buf.set(im.data, 4);
    files[`${kind[1]}/${key.slice(0, -kind[0].length)}.bin`] = buf;
  }
  if (p.history) {
    files['history.json'] = strToU8(JSON.stringify(p.history.json));
    p.history.blobs.forEach((b, i) => (files[`history/${i}.bin`] = b));
  }
  return zipSync(files, { level: 6 });
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Read a project zip. Throws a readable error for anything that is not one. */
export function readProject(bytes: Uint8Array): ProjectData {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('Not a valid zip file.');
  }
  if (!files['project.json']) throw new Error('Not a Makeapot project (project.json missing).');
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(files['project.json']));
  } catch {
    throw new Error('project.json is damaged.');
  }
  if (!isObj(json) || json.format !== PROJECT_FORMAT) throw new Error('Not a Makeapot project.');

  const src = isObj(json.profiles) ? json.profiles : {};
  const profiles = {
    printer: coerceProfile('printer', src.printer),
    nozzle: coerceProfile('nozzle', src.nozzle),
    clay: coerceProfile('clay', src.clay),
  };
  // keep the stored ids so selecting the embedded profiles after import is deterministic
  for (const kind of PROFILE_KINDS) {
    const id = isObj(src[kind]) ? (src[kind] as Record<string, unknown>).id : undefined;
    if (typeof id === 'string') profiles[kind].id = id;
  }
  // old Decal textures become Offset textures with an image pattern (legacyDecal.ts)
  const rawTextures = Array.isArray(json.textures)
    ? (json.textures as Record<string, unknown>[])
    : [];
  const decalIds = rawTextures.filter(isDecal).map((t) => String(t.id));
  const textures = rawTextures
    .map((t) => (isDecal(t) ? decalToOffset(t) : (t as unknown as TextureLayer)))
    .map((t) => migrateGridTexture({ ...newTexture(t.type), ...t }));
  const masks: Record<string, Mask> = {};
  for (const [name, d] of Object.entries(files)) {
    const m = /^masks\/(.+)\.bin$/.exec(name);
    const mask = m ? decodeMask(d) : null;
    if (m && mask) masks[m[1]] = mask;
  }
  const images = readImages(files);
  return {
    images: decalIds.length ? moveDecalImages(images, decalIds) : images,
    shape: isObj(json.shape) ? coerceShape(json.shape) : null,
    name: typeof json.name === 'string' ? json.name : 'project',
    modelName: typeof json.modelName === 'string' ? json.modelName : undefined,
    raw: files['model.stl'] ? parseStl(files['model.stl'].slice().buffer) : null,
    profiles,
    print: {
      ...DEFAULT_PRINT,
      ...(isObj(json.print) ? (json.print as Partial<PrintSettings>) : {}),
    },
    textures,
    masks,
    history: readHistory(files),
  };
}

function readHistory(files: Record<string, Uint8Array>): SavedHistory | undefined {
  if (!files['history.json']) return undefined;
  try {
    const text = strFromU8(files['history.json']);
    // steps with old Decal textures could bring one back on undo: such a history is dropped
    if (text.includes('"decal"')) return undefined;
    const blobs: Uint8Array[] = [];
    for (let i = 0; files[`history/${i}.bin`]; i++) blobs.push(files[`history/${i}.bin`]);
    return { json: JSON.parse(text), blobs };
  } catch {
    return undefined;
  }
}

function readImages(files: Record<string, Uint8Array>): Record<string, Mask> {
  const images: Record<string, Mask> = {};
  // old decal pictures (moved to `<id>~pat` when the decal is converted) under the bare id
  const dirs: [string, string][] = [['', 'decals'], ...IMAGE_DIRS];
  for (const [name, d] of Object.entries(files))
    for (const [suffix, dir] of dirs) {
      const m = new RegExp(`^${dir}/(.+)\\.bin$`).exec(name);
      if (!m) continue;
      const key = `${m[1]}${suffix}`;
      if (!d || d.length < 5) continue;
      const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const w = dv.getUint16(0, true);
      const h = dv.getUint16(2, true);
      if (w > 0 && h > 0 && d.length === 4 + w * h)
        images[key] = { width: w, height: h, data: Uint8Array.from(d.subarray(4)) };
    }
  return images;
}
