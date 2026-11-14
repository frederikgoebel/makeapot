import { useEffect, useRef } from 'react';
import { useImageStore } from '../../store/imageStore';
import styles from './panels.module.css';

/** A small preview of a loaded picture (decal or image mask), as the slicer sees it: grayscale. */
export function ImageThumb({ imageKey }: { imageKey: string }) {
  const img = useImageStore((s) => s.images[imageKey]);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g || !img) return;
    c.width = img.width;
    c.height = img.height;
    const px = new ImageData(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) {
      const v = img.data[i];
      px.data[4 * i] = px.data[4 * i + 1] = px.data[4 * i + 2] = v;
      px.data[4 * i + 3] = 255;
    }
    g.putImageData(px, 0, 0);
  }, [img]);
  if (!img) return null;
  return (
    <canvas
      ref={ref}
      className={styles.imgThumb}
      role="img"
      aria-label="Loaded image"
      title={`${img.width} × ${img.height} px`}
    />
  );
}
