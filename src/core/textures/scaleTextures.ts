import type { MaskPattern, TextureLayer } from '../types';
import type { ImagePlacement } from './placement';

/** Texture types whose strength (`amplitude`) is a length in mm; the others are °, s or %. */
const AMPLITUDE_MM: ReadonlySet<TextureLayer['type']> = new Set([
  'fuzzy',
  'wave',
  'zigzag',
  'ribs',
  'ledge',
  'sling',
  'offset',
]);

function scalePlace<T extends Partial<ImagePlacement>>(p: T, k: number): T {
  const out = { ...p };
  if (out.zc !== undefined) out.zc *= k;
  if (out.width !== undefined) out.width *= k;
  if (out.hgt !== undefined) out.hgt *= k;
  if (out.gapU !== undefined) out.gapU *= k;
  if (out.gapV !== undefined) out.gapV *= k;
  return out;
}

export function scalePattern(
  p: MaskPattern | null | undefined,
  k: number,
): MaskPattern | null | undefined {
  if (!p) return p;
  return { ...p, scale: p.scale * k, ...(p.place ? { place: scalePlace(p.place, k) } : {}) };
}

/**
 * A texture with every length (mm) multiplied by k, so it keeps its look when the model is scaled
 * by k: depth, wavelength / feature size, a sling's width, a picture's size, height and gaps, pattern
 * feature sizes, an outdent's lift, the reduce-overhangs spread. Counts, angles, percentages,
 * times and the height range (% of the model) stay; painted masks are relative already.
 */
export function scaleTextureLengths(t: TextureLayer, k: number): TextureLayer {
  if (!(k > 0) || k === 1) return t;
  const out: TextureLayer = { ...t, width: t.width * k };
  if (AMPLITUDE_MM.has(t.type)) out.amplitude = t.amplitude * k;
  out.wavelength = t.wavelength * k;
  if (t.lift !== undefined) out.lift = t.lift * k;
  if (t.ohSmooth !== undefined) out.ohSmooth = t.ohSmooth * k;
  if (t.maskPattern !== undefined) out.maskPattern = scalePattern(t.maskPattern, k);
  if (t.pattern !== undefined) out.pattern = scalePattern(t.pattern, k);
  return out;
}
