const ROUND_400 = {
  bedShape: 'round' as const,
  buildDiameter: 400,
  buildWidth: 400,
  buildDepth: 400,
};
import { describe, expect, it } from 'vitest';
import { fitScalePct, fitsPrinter, guessUnits } from '../src/core/io/units';

describe('STL units', () => {
  const g = (x: number, y: number, z: number) => guessUnits({ x, y, z }, ROUND_400, 800);
  it('does not ask for a normal millimetre model', () => {
    expect(g(120, 120, 180).ask).toBe(false);
  });
  it('guesses metres for a 0.15 m object', () => {
    const r = g(0.15, 0.15, 0.2);
    expect(r.ask).toBe(true);
    expect(r.guess.id).toBe('m');
  });
  it('guesses inches for a 5 inch wide pot', () => {
    expect(g(5, 5, 7).guess.id).toBe('in');
  });
  it('guesses the likeliest unit for something too big in every unit', () => {
    const r = g(5000, 5000, 6000);
    expect(r.ask).toBe(true);
    expect(r.guess.id).toBe('mm');
  });
  it('offers a scale only when the model does not fit', () => {
    expect(fitScalePct({ x: 300, y: 300, z: 500 }, ROUND_400, 800)).toBeNull();
    const pct = fitScalePct({ x: 600, y: 600, z: 200 }, ROUND_400, 800)!;
    expect(pct).toBe(60); // 90 % of 66.7 %
    expect(fitsPrinter({ x: 6 * pct, y: 6 * pct, z: 2 * pct }, ROUND_400, 800)).toBe(true);
  });
});
