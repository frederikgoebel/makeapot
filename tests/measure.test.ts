import { describe, expect, it } from 'vitest';
import {
  distance,
  distanceLabel,
  dryFactor,
  radiusLabel,
  radiusOf,
} from '../src/core/geometry/measure';

describe('measure', () => {
  it('measures distances and radii at print and dried size', () => {
    expect(distance([0, 0, 0], [30, 40, 0])).toBe(50);
    expect(radiusOf([30, 40, 99])).toBe(50);
    expect(dryFactor(12)).toBeCloseTo(0.88);
    expect(distanceLabel(50, 12)).toEqual({ print: '50.0 mm', dried: '44.0 mm' });
    expect(radiusLabel(60, 10)).toEqual({
      print: 'R 60.0 · Ø 120.0 mm',
      dried: 'R 54.0 · Ø 108.0 mm',
    });
  });
});
