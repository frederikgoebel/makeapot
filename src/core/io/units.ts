import { footprintFit, footprintFits, type BedSize } from '../bed';
/** STL files carry no units. This guesses them from the size of the model. */
export interface UnitOption {
  id: 'mm' | 'cm' | 'in' | 'm';
  label: string;
  /** multiply the coordinates by this to get millimetres */
  factor: number;
}

export interface UnitGuess {
  /** the size looks wrong for millimetres, so the user should be asked */
  ask: boolean;
  guess: UnitOption;
  /** size in mm of the largest dimension for each option */
  options: { option: UnitOption; size: number }[];
}

const FIXED: UnitOption[] = [
  { id: 'mm', label: 'Millimetres', factor: 1 },
  { id: 'cm', label: 'Centimetres', factor: 10 },
  { id: 'in', label: 'Inches', factor: 25.4 },
  { id: 'm', label: 'Metres', factor: 1000 },
];

export interface Bounds {
  x: number;
  y: number;
  z: number;
}

export function boundsOf(pos: Float32Array): Bounds {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    const a = i % 3;
    if (pos[i] < lo[a]) lo[a] = pos[i];
    if (pos[i] > hi[a]) hi[a] = pos[i];
  }
  return { x: hi[0] - lo[0], y: hi[1] - lo[1], z: hi[2] - lo[2] };
}

/** Does a model of this size (mm) fit the printer? */
export function fitsPrinter(b: Bounds, bed: BedSize, buildHeight: number): boolean {
  return footprintFits(bed, b.x, b.y) && b.z <= buildHeight;
}

/**
 * Ask when, taken as millimetres, the model is tiny (< 10 mm) or does not fit the printer.
 * The guess is the unit that gives a size near a typical pot (~120 mm), preferring units in
 * which it fits the printer (scaling to fit is asked afterwards).
 */
export function guessUnits(b: Bounds, bed: BedSize, buildHeight: number): UnitGuess {
  const fits = (f: number) => fitsPrinter({ x: b.x * f, y: b.y * f, z: b.z * f }, bed, buildHeight);
  const maxDim = Math.max(b.x, b.y, b.z);
  const options = FIXED.map((option) => ({ option, size: maxDim * option.factor }));
  const ask = maxDim < 10 || !fits(1);
  const score = (o: UnitOption) => {
    const size = maxDim * o.factor;
    if (size < 20) return Infinity;
    return Math.abs(Math.log(size / 120)) + (fits(o.factor) ? 0 : 100);
  };
  let best: UnitOption = FIXED[0];
  for (const o of FIXED) if (score(o) < score(best)) best = o;
  return { ask, guess: best, options };
}

/**
 * The Scale (%) offered for a model (mm) too big for the printer: 90 % of the largest scale
 * that fits, rounded down to a whole percent. Null when it already fits.
 */
export function fitScalePct(b: Bounds, bed: BedSize, buildHeight: number): number | null {
  if (fitsPrinter(b, bed, buildHeight)) return null;
  const max = Math.min(footprintFit(bed, b.x, b.y), buildHeight / b.z);
  return Math.max(1, Math.floor(max * 90));
}

export function scaleMesh(pos: Float32Array, factor: number): Float32Array {
  if (factor === 1) return pos;
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i++) out[i] = pos[i] * factor;
  return out;
}
