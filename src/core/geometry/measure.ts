/**
 * The measure tool's numbers. The model is shown at print size (the clay shrinks as it dries
 * and fires); the dried size is the print size times (1 - shrinkage).
 */
export type P3 = readonly [number, number, number];

export const dryFactor = (shrinkagePct: number): number => Math.max(0, 1 - shrinkagePct / 100);

export const distance = (a: P3, b: P3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Distance from the Z axis (the bed centre), at the point's height. */
export const radiusOf = (p: P3): number => Math.hypot(p[0], p[1]);

const mm = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

/** "123.4 mm" print, "108.6 mm" dried */
export function distanceLabel(d: number, shrinkagePct: number): { print: string; dried: string } {
  return { print: `${mm(d)} mm`, dried: `${mm(d * dryFactor(shrinkagePct))} mm` };
}

/** "R 60.0 · Ø 120.0 mm" print and dried */
export function radiusLabel(r: number, shrinkagePct: number): { print: string; dried: string } {
  const k = dryFactor(shrinkagePct);
  const f = (v: number) => `R ${mm(v)} · Ø ${mm(2 * v)} mm`;
  return { print: f(r), dried: f(r * k) };
}
