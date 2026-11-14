import { describe, expect, it } from 'vitest';
import { useSectionStore } from '../src/store/sectionStore';

describe('section state', () => {
  it('remembers open and closed by title and ignores repeats', () => {
    const { setOpen } = useSectionStore.getState();
    expect(useSectionStore.getState().open.Floor).toBeUndefined(); // untouched: the section's default
    setOpen('Floor', true);
    setOpen('Print', false);
    const before = useSectionStore.getState().open;
    setOpen('Floor', true);
    expect(useSectionStore.getState().open).toBe(before); // no change, no new state
    expect(useSectionStore.getState().open).toEqual({ Floor: true, Print: false });
  });
});
