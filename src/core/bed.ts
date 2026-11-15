/** The printable footprint: a disc (delta printers) or a rectangle (cartesian printers), centred on 0,0. */
export interface BedSize {
  bedShape: 'round' | 'rect';
  buildDiameter: number;
  buildWidth: number;
  buildDepth: number;
}

/** X and Y extent of the bed (the diameter twice for a round bed). */
export const bedExtent = (b: BedSize): [number, number] =>
  b.bedShape === 'rect' ? [b.buildWidth, b.buildDepth] : [b.buildDiameter, b.buildDiameter];

/** Radius of the circle around the whole bed (for lights, cameras and view sizes). */
export const bedRadius = (b: BedSize): number => {
  const [w, d] = bedExtent(b);
  return b.bedShape === 'rect' ? Math.hypot(w, d) / 2 : w / 2;
};

/** Short description, e.g. "Ø 400 mm" or "300 × 200 mm". */
export const bedLabel = (b: BedSize): string =>
  b.bedShape === 'rect' ? `${b.buildWidth} × ${b.buildDepth} mm` : `Ø ${b.buildDiameter} mm`;

/** How far a point (bed centre at 0,0) is outside the bed, in mm; 0 or less = on the bed. */
export function outside(b: BedSize, x: number, y: number): number {
  if (b.bedShape === 'rect')
    return Math.max(Math.abs(x) - b.buildWidth / 2, Math.abs(y) - b.buildDepth / 2);
  return Math.hypot(x, y) - b.buildDiameter / 2;
}

/** Whether a footprint of this X/Y size (centred) fits on the bed. */
export function footprintFits(b: BedSize, x: number, y: number): boolean {
  if (b.bedShape === 'rect') return x <= b.buildWidth && y <= b.buildDepth;
  return Math.max(x, y) <= b.buildDiameter;
}

/** The scale that makes a footprint of this size just fit the bed. */
export function footprintFit(b: BedSize, x: number, y: number): number {
  if (b.bedShape === 'rect') return Math.min(b.buildWidth / x, b.buildDepth / y);
  return b.buildDiameter / Math.max(x, y);
}
