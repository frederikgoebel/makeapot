import { DEFAULT_PATTERN } from '../core/textures/noise';
import { DEFAULT_PLACEMENT, type ImagePlacement } from '../core/textures/placement';
import type { Mask, TextureLayer } from '../core/types';

/** Where an old decal's picture sat: these fields of the texture itself. */
const PLACE_KEYS = [
  'angle',
  'zc',
  'width',
  'hgt',
  'rot',
  'lockScale',
  'repeat',
  'repeatCount',
  'gapU',
  'repeatV',
  'repeatVCount',
  'gapV',
  'blur',
] as const;

/** Fields only decals had (moved into the pattern's placement or dropped). */
const DECAL_ONLY = ['angle', 'zc', 'hgt', 'rot', 'invert', 'image', ...PLACE_KEYS.slice(5)];

export const isDecal = (t: unknown): boolean =>
  typeof t === 'object' && t !== null && (t as { type?: unknown }).type === 'decal';

/**
 * The Decal texture is gone: an Offset texture with an image pattern does the same (the picture
 * 0..1 times the strength, placed on the wall the same way). An old decal becomes one with the
 * same picture placement, blur, invert, strength, height range, blend and masks. Its picture
 * moves from the image key `<id>` to `<id>~pat` (see `moveDecalImages`).
 */
export function decalToOffset(raw: Record<string, unknown>): TextureLayer {
  const place: ImagePlacement = { ...DEFAULT_PLACEMENT };
  for (const k of PLACE_KEYS)
    if (raw[k] !== undefined) (place as unknown as Record<string, unknown>)[k] = raw[k];
  const rest: Record<string, unknown> = { ...raw };
  for (const k of DECAL_ONLY) delete rest[k];
  return {
    ...(rest as unknown as TextureLayer),
    type: 'offset',
    pattern: { ...DEFAULT_PATTERN, kind: 'image', invert: raw.invert === true, place },
  };
}

/** The converted decals' pictures under the Offset key; anything left under a bare id is dropped. */
export function moveDecalImages(
  images: Record<string, Mask>,
  decalIds: string[],
): Record<string, Mask> {
  const out: Record<string, Mask> = {};
  for (const [k, v] of Object.entries(images)) if (k.includes('~')) out[k] = v;
  for (const id of decalIds) if (images[id] && !out[`${id}~pat`]) out[`${id}~pat`] = images[id];
  return out;
}
