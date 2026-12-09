import { describe, expect, it } from 'vitest';
import { askFitPlacement } from '../src/actions/imageActions';
import { DEFAULT_PLACEMENT } from '../src/core/textures/placement';
import { useConfirmStore } from '../src/store/confirmStore';

const img = (width: number, height: number) => ({ width, height, data: new Uint8Array(0) });

describe('replacing a picture', () => {
  it('asks to fit the size to a picture of other proportions', async () => {
    const place = { ...DEFAULT_PLACEMENT, width: 60, hgt: 60 };
    const asked = askFitPlacement(place, img(400, 200));
    expect(useConfirmStore.getState().pending?.title).toBe('Fit to the new image?');
    useConfirmStore.getState().answer(true);
    expect(await asked).toMatchObject({ width: 60, hgt: 30 });
    const kept = askFitPlacement(place, img(400, 200));
    useConfirmStore.getState().answer(false);
    expect(await kept).toBeNull();
  });

  it('does not ask when the proportions are the same', async () => {
    const place = { ...DEFAULT_PLACEMENT, width: 60, hgt: 30 };
    expect(await askFitPlacement(place, img(800, 400))).toBeNull();
    expect(useConfirmStore.getState().pending).toBeNull();
  });
});
