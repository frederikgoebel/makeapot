import { useEffect, useMemo } from 'react';
import type { Texture } from 'three';
import { blurredImage } from '../../core/textures/mask';
import { OVERLAY_H, OVERLAY_W, patternTexture } from '../../core/textures/maskOverlay';
import type { Mask, MaskPattern, SliceSettings } from '../../core/types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { createMaskTexture, createPictureTexture, createShapeTexture } from './modelMaterial';
import { createNoiseTexture, slotMode, type SlotMode } from './patternShader';

export interface PatternSlot {
  mode: SlotMode;
  pattern: MaskPattern | null;
  raster: Texture | null;
  pic: Texture | null;
  noise: Texture | null;
}

/**
 * What one pattern slot of the model view's shader needs: noise and pictures are computed per
 * pixel (the noise tables of its seed, the blurred picture); only curvature is unwrapped into a
 * texture (it needs the sliced contour). `own`: an Offset texture's own pattern (no picture yet
 * = nothing pushed out).
 */
export function usePatternSlot(
  pattern: MaskPattern | null,
  image: Mask | undefined,
  own: boolean,
  mesh: Float32Array,
  settings: SliceSettings,
  /** a Grid pattern's painted shape */
  shape?: Mask,
): PatternSlot {
  const mode = slotMode(pattern, Boolean(image), own);

  // curvature: unwrapped from the sliced contour (debounced: it slices)
  const curved = useDebouncedValue(mode === 1 ? pattern : null, 60);
  const raster = useMemo(
    () =>
      curved
        ? createMaskTexture({
            width: OVERLAY_W,
            height: OVERLAY_H,
            data: patternTexture(mesh, settings, curved, null),
          })
        : null,
    // only the contours matter (settings.segLen), not every setting change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesh, curved, settings.segLen],
  );
  useEffect(() => () => raster?.dispose(), [raster]);

  const blur = pattern?.place?.blur ?? 0;
  const picImage = mode === 3 ? image : undefined;
  // a grid's painted shape goes where a picture would (strokes change its bytes: needsUpdate)
  const gridShape = mode === 5 && pattern?.gridShape === 'painted' ? shape : undefined;
  const pic = useMemo(
    () =>
      picImage
        ? createPictureTexture(blurredImage(picImage, blur))
        : gridShape
          ? createShapeTexture(gridShape)
          : null,
    [picImage, blur, gridShape],
  );
  useEffect(() => () => pic?.dispose(), [pic]);

  const seed = mode === 2 && pattern ? Math.round(pattern.seed) : null;
  const noise = useMemo(() => (seed === null ? null : createNoiseTexture(seed)), [seed]);
  useEffect(() => () => noise?.dispose(), [noise]);

  return { mode: mode === 1 && !raster ? 0 : mode, pattern, raster, pic, noise };
}
