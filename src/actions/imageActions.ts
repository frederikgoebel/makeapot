import type { ImagePlacement } from '../core/textures/placement';
import type { Mask } from '../core/types';
import { confirmDialog } from '../store/confirmStore';
import { useImageStore } from '../store/imageStore';
import { useModelStore } from '../store/modelStore';

/**
 * Largest side a picture is kept at. A 100 mm picture at 2048 px has 0.05 mm per pixel: finer
 * than any path, and sharp in the model view up close (4 MB per picture at most).
 */
const MAX_SIDE = 2048;

/** The image-store key of a texture's mask picture. */
export const maskImageKey = (textureId: string) => `${textureId}~mask`;
/** The image-store key of an Offset texture's pattern picture. */
export const patternImageKey = (textureId: string) => `${textureId}~pat`;

/**
 * Load a picture into the image store under `key` (a mask or pattern picture): grayscale
 * (luminance x alpha), scaled to at most MAX_SIDE px. Bright = the pattern is full there.
 */
export async function loadImage(key: string, file: File): Promise<Mask | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * k));
    const h = Math.max(1, Math.round(bitmap.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas unavailable');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const lum = 0.2126 * rgba[4 * i] + 0.7152 * rgba[4 * i + 1] + 0.0722 * rgba[4 * i + 2];
      data[i] = Math.round((lum * rgba[4 * i + 3]) / 255);
    }
    const image: Mask = { width: w, height: h, data };
    useImageStore.getState().set(key, image);
    return image;
  } catch (err) {
    useModelStore
      .getState()
      .setError(`Could not read image: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * A picture replaced by one of another shape: ask whether its size on the model should follow
 * the new picture (the width stays, the height fits its proportions) or stay as it was
 * (stretched). Returns the new placement, or null to leave it.
 */
export async function askFitPlacement(
  place: ImagePlacement,
  image: Mask,
): Promise<ImagePlacement | null> {
  const hgt = (place.width * image.height) / image.width;
  if (!(hgt > 0) || Math.abs(hgt - place.hgt) < 0.05) return null; // same shape
  const mm = (v: number) => `${Math.round(v * 10) / 10}`;
  const fit = await confirmDialog({
    title: 'Fit to the new image?',
    message: [
      `The new image (${image.width} × ${image.height} px) has other proportions than the size it is placed at.`,
      `Fit: ${mm(place.width)} × ${mm(hgt)} mm, the width stays and the height follows the image. Keep: ${mm(place.width)} × ${mm(place.hgt)} mm as before, the image is stretched.`,
    ],
    confirmLabel: 'Fit to new image',
    cancelLabel: 'Keep size',
  });
  return fit ? { ...place, hgt } : null;
}
