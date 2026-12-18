import { describe, expect, it } from 'vitest';
import { createMask, paintedMask } from '../src/core/textures/mask';

describe('painted mask', () => {
  const m = createMask(255);
  it('applies everywhere until something is painted, then only there', () => {
    expect(paintedMask({}, undefined)).toBeNull();
    expect(paintedMask({}, m)).toBe(m);
    expect(paintedMask({ paintOnly: true }, undefined)).toBeNull();
  });
  it('older saves could switch a painted mask off', () => {
    expect(paintedMask({ paintOnly: false }, m)).toBeNull();
  });
});
