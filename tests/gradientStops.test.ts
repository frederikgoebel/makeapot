import { describe, expect, it } from 'vitest';
import { DEFAULT_PATTERN, evalStops, gradientStops, patternMask } from '../src/core/textures/noise';
import type { MaskPattern } from '../src/core/types';

const at = (v: number) => ({ ang: 0, rad: 20, z: v * 100, H: 100, u: 0.5, v });

describe('gradient stops', () => {
  it('straight between the stops, the end values outside', () => {
    const s = [
      { at: 0.2, value: 0 },
      { at: 0.5, value: 1 },
      { at: 0.8, value: 0.25 },
    ];
    expect(evalStops(s, 0)).toBe(0);
    expect(evalStops(s, 0.35)).toBeCloseTo(0.5);
    expect(evalStops(s, 0.5)).toBeCloseTo(1);
    expect(evalStops(s, 0.65)).toBeCloseTo(0.625);
    expect(evalStops(s, 1)).toBeCloseTo(0.25);
  });

  it('a bottom-to-top gradient with three stops: low, high in the middle, low', () => {
    const p: MaskPattern = {
      ...DEFAULT_PATTERN,
      kind: 'gradient',
      rotate: 0,
      warp: 0,
      // given out of order: they are used by position
      stops: [
        { at: 1, value: 0 },
        { at: 0, value: 0 },
        { at: 0.5, value: 1 },
      ],
    };
    expect(patternMask(p, at(0.05))).toBeCloseTo(0.1, 2);
    expect(patternMask(p, at(0.5))).toBeCloseTo(1, 2);
    expect(patternMask(p, at(0.75))).toBeCloseTo(0.5, 2);
    expect(patternMask({ ...p, invert: true }, at(0.5))).toBeCloseTo(0, 2);
  });

  it('older gradients without stops keep coverage and soft edge', () => {
    const p: MaskPattern = { ...DEFAULT_PATTERN, kind: 'gradient', coverage: 50, softness: 0 };
    expect(patternMask(p, at(0.2))).toBeCloseTo(0, 2);
    expect(patternMask(p, at(0.8))).toBeCloseTo(1, 2);
    // and the editor starts from two stops around that step
    const s = gradientStops(p);
    expect(s).toHaveLength(2);
    expect(s[0].value).toBe(0);
    expect(s[1].value).toBe(1);
    expect(s[0].at).toBeCloseTo(0.5, 2);
  });
});
