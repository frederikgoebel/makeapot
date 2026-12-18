import { describe, expect, it } from 'vitest';
import { confirmUnits, loadSample, newShape, switchSource } from '../src/actions/modelActions';
import { SAMPLES } from '../src/core/samples';
import { lathe } from '../src/core/samples';
import { useSettingsStore } from '../src/store/settingsStore';
import { useUnitsStore } from '../src/store/unitsStore';

const top = () => useSettingsStore.getState().print.topCurves;
const setTop = (topCurves: 'open' | 'closed' | 'follow') =>
  useSettingsStore.setState((s) => ({ print: { ...s.print, topCurves } }));

describe('top curves follow the kind of model', () => {
  it('closes the curves for every example', () => {
    for (const key of Object.keys(SAMPLES)) {
      setTop('open');
      loadSample(key);
      expect(top(), key).toBe('closed');
    }
  });

  it('closes them for a new drawn shape and an STL too, switching keeps the choice', () => {
    setTop('open');
    newShape();
    expect(top()).toBe('closed');
    setTop('open');
    useUnitsStore.getState().ask({
      step: 'units',
      raw: lathe(() => 20, 40),
      name: 'cup',
      guess: { guess: { factor: 1 } } as never,
      dims: [40, 40, 40],
    });
    confirmUnits(1);
    expect(top()).toBe('closed');
    setTop('open');
    switchSource('design');
    expect(top()).toBe('open');
  });
});

describe('the Sculpture example', () => {
  it('brings its shape, four textures and only floor settings', () => {
    const d = SAMPLES.sculpture.design!;
    expect(SAMPLES.sculpture.name).toBe('Sculpture');
    expect(d.textures.map((t) => t.type)).toEqual(['fuzzy', 'zigzag', 'wave', 'blobs']);
    expect(Object.keys(d.print ?? {}).every((k) => /^(floor|pause)/.test(k))).toBe(true);
    expect(SAMPLES.sculpture.make().length).toBeGreaterThan(1000);
  });
});
