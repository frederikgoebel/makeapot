import { describe, expect, it } from 'vitest';
import { createMask, EMPTY_MASK, paintedMask } from '../src/core/textures/mask';

describe('painted area only', () => {
  const m = createMask(255);
  it('older saves: limited when something was painted', () => {
    expect(paintedMask({}, m)).toBe(m);
    expect(paintedMask({}, undefined)).toBeNull();
  });
  it('everywhere in range ignores a painted mask (kept for switching back)', () => {
    expect(paintedMask({ paintOnly: false }, m)).toBeNull();
  });
  it('painted only, nothing painted yet: applies nowhere', () => {
    expect(paintedMask({ paintOnly: true }, undefined)).toBe(EMPTY_MASK);
    expect(paintedMask({ paintOnly: true }, m)).toBe(m);
  });
});
