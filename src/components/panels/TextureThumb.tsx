import { useEffect, useRef } from 'react';
import { hexRgb, previewRings } from '../../core/textures/preview';
import { renderTextureThumb } from '../../core/textures/thumb';
import type { TextureLayer } from '../../core/types';
import { useActiveProfile, useSliceSettings } from '../../hooks/useProfiles';
import { useImageStore } from '../../store/imageStore';
import { useMaskStore } from '../../store/maskStore';
import { useMeshStore } from '../../store/meshStore';
import styles from './panels.module.css';

const W = 112;
const H = 112;

/** The model with only this texture applied, as a small picture. */
export function TextureThumb({ tex }: { tex: TextureLayer }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mesh = useMeshStore((s) => s.mesh);
  const settings = useSliceSettings();
  const clay = useActiveProfile('clay');
  const mask = useMaskStore((s) => s.masks[tex.id]);
  // painting another texture's mask does not change this preview
  const version = useMaskStore((s) => (s.masks[tex.id] ? s.version : 0));
  const image = useImageStore((s) => s.images[tex.id]);
  const maskImage = useImageStore((s) => s.images[`${tex.id}~mask`]);
  const patternImage = useImageStore((s) => s.images[`${tex.id}~pat`]);
  const { layerHeight, textureFadeIn } = settings;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const timer = setTimeout(() => {
      ctx.clearRect(0, 0, W, H);
      if (!mesh) return;
      const prev = previewRings(mesh, settings);
      if (!prev) return;
      const pixels = renderTextureThumb(
        prev.set,
        {
          ...tex,
          mask: mask ?? null,
          image: image ?? null,
          maskImage: maskImage ?? null,
          patternImage: patternImage ?? null,
        },
        {
          width: W,
          height: H,
          rowH: prev.rowH,
          lh: layerHeight,
          fadeIn: textureFadeIn,
          color: hexRgb(clay.color),
        },
      );
      ctx.putImageData(new ImageData(pixels, W, H), 0, 0);
    }, 120);
    return () => clearTimeout(timer);
    // `settings` only feeds the one-off coarse slice; the values that matter are listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mesh,
    tex,
    mask,
    image,
    maskImage,
    patternImage,
    version,
    layerHeight,
    textureFadeIn,
    clay.color,
  ]);

  return (
    <canvas
      ref={ref}
      className={tex.enabled ? styles.thumb : `${styles.thumb} ${styles.thumbOff}`}
      width={W}
      height={H}
      role="img"
      aria-label="Preview of this texture on the model"
    />
  );
}
