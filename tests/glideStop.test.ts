import { describe, expect, it } from 'vitest';
import { slowGlide, STOP_ANGLE, STOP_PAN } from '../src/components/viewport/GlideStop';

describe('glide stop', () => {
  it('stops a slow glide only', () => {
    expect(slowGlide(STOP_ANGLE / 2, 0)).toBe(true);
    expect(slowGlide(0, STOP_PAN / 2)).toBe(true);
    expect(slowGlide(STOP_ANGLE * 2, 0)).toBe(false);
    expect(slowGlide(0, STOP_PAN * 2)).toBe(false);
    // standing still: nothing to stop
    expect(slowGlide(0, 0)).toBe(false);
  });
});
