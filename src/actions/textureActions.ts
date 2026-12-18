import { shapeKey } from '../core/textures/grid';
import type { Mask, TextureLayer } from '../core/types';
import { uid } from '../domain/print';
import { subtree, withParent } from '../core/textures/tree';
import { useImageStore } from '../store/imageStore';
import { useMaskStore } from '../store/maskStore';
import { useSettingsStore } from '../store/settingsStore';
import { useTextureClipboard, type TextureCopy } from '../store/textureClipboard';
import { maskImageKey, patternImageKey } from './imageActions';

const cloneMask = (m: Mask | null | undefined): Mask | null =>
  m ? { ...m, data: Uint8Array.from(m.data) } : null;

/** A texture with its own copies of its pictures (nothing shared with the original). */
export function copyOf(id: string): TextureCopy | null {
  const layer = useSettingsStore.getState().textures.find((t) => t.id === id);
  if (!layer) return null;
  const images = useImageStore.getState().images;
  return {
    layer: structuredClone({
      ...layer,
      mask: null,
      maskImage: null,
      patternImage: null,
      maskShape: null,
      patternShape: null,
    }),
    mask: cloneMask(useMaskStore.getState().masks[id]),
    maskShape: cloneMask(useMaskStore.getState().masks[shapeKey(`${id}~mask`)]),
    patternShape: cloneMask(useMaskStore.getState().masks[shapeKey(`${id}~pat`)]),
    maskImage: cloneMask(images[maskImageKey(id)]),
    patternImage: cloneMask(images[patternImageKey(id)]),
  };
}

/** Copies of a texture and (a group) everything inside it. */
const copiesOf = (id: string): TextureCopy[] =>
  subtree(useSettingsStore.getState().textures, id)
    .map((l) => copyOf(l.id))
    .filter((c): c is TextureCopy => c !== null);

/** Where something goes in after a texture: in the same group, right below it. */
function placeAfter(id: string | null): { parent: string | undefined; before: string | null } {
  const textures = useSettingsStore.getState().textures;
  const me = id ? textures.find((t) => t.id === id) : undefined;
  if (!me) return { parent: undefined, before: null };
  const sibs = textures.filter((t) => t.parent === me.parent);
  return { parent: me.parent, before: sibs[sibs.indexOf(me) + 1]?.id ?? null };
}

/**
 * Put copies into the stack as new textures (new ids) in the group `parent` (none: the top),
 * before `before` (null: at the end). Copies of a group's contents stay in the copied group;
 * returns the new ids.
 */
export function insertCopies(
  items: TextureCopy[],
  parent: string | undefined,
  before: string | null,
): string[] {
  const masks = { ...useMaskStore.getState().masks };
  const images = { ...useImageStore.getState().images };
  const newId = new Map(items.map((c) => [c.layer.id, uid()]));
  const layers: TextureLayer[] = items.map((c) => {
    const id = newId.get(c.layer.id)!;
    const m = cloneMask(c.mask);
    if (m) masks[id] = m;
    const ms = cloneMask(c.maskShape);
    if (ms) masks[shapeKey(`${id}~mask`)] = ms;
    const ps = cloneMask(c.patternShape);
    if (ps) masks[shapeKey(`${id}~pat`)] = ps;
    const mi = cloneMask(c.maskImage);
    if (mi) images[maskImageKey(id)] = mi;
    const pi = cloneMask(c.patternImage);
    if (pi) images[patternImageKey(id)] = pi;
    const layer = { ...c.layer, mask: null, maskImage: null, patternImage: null };
    const inCopy = c.layer.parent ? newId.get(c.layer.parent) : undefined;
    return withParent({ ...structuredClone(layer), id }, inCopy ?? parent);
  });
  useMaskStore.getState().replaceAll(masks);
  useImageStore.getState().replaceAll(images);
  useSettingsStore.getState().insertTextures(layers, parent, before);
  return layers.map((l) => l.id);
}

/** A copy right after the original (a group with copies of everything inside it). */
export function duplicateTexture(id: string): void {
  const items = copiesOf(id);
  const at = placeAfter(id);
  if (items.length) insertCopies(items, at.parent, at.before);
}

export function copyTexture(id: string): void {
  const items = copiesOf(id);
  if (items.length) useTextureClipboard.getState().set(items);
}

export function copyStack(): void {
  const ids = useSettingsStore.getState().textures.map((t) => t.id);
  const items = ids.map(copyOf).filter((c): c is TextureCopy => c !== null);
  if (items.length) useTextureClipboard.getState().set(items);
}

/** Paste what was copied after a texture (in its group), or at the end of the stack. */
export function pasteTextures(after: string | null = null): void {
  const items = useTextureClipboard.getState().items;
  const at = placeAfter(after);
  if (items.length) insertCopies(items, at.parent, at.before);
}
