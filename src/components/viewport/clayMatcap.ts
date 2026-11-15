import { CanvasTexture, SRGBColorSpace } from 'three';

/**
 * A grey "lit clay sphere" picture for the matcap look: a soft key light from the upper left,
 * a little wrap-around, darker towards the rim and a faint highlight. The clay colour tints it.
 */
export function createMatcapTexture(size = 256): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const img = g.createImageData(size, size);
    const L = [-0.45, 0.55, 0.7];
    const ll = Math.hypot(L[0], L[1], L[2]);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        const ny = 1 - ((y + 0.5) / size) * 2;
        const r2 = nx * nx + ny * ny;
        const nz = Math.sqrt(Math.max(0, 1 - r2));
        const ndl = (nx * L[0] + ny * L[1] + nz * L[2]) / ll;
        const diffuse = Math.max(0, ndl * 0.65 + 0.35); // soft wrap-around
        const rim = Math.pow(nz, 0.6); // darker towards the silhouette
        const spec = Math.pow(Math.max(0, ndl), 24) * 0.12;
        const v = Math.min(1, 0.18 + 1.0 * diffuse * (0.45 + 0.55 * rim) + spec);
        const i = 4 * (y * size + x);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * Math.pow(v, 1 / 1.2));
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
