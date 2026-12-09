import { beforeEach, describe, expect, it } from 'vitest';
import { confirmUnits, loadSample, switchSource } from '../src/actions/modelActions';
import { lathe, SAMPLES } from '../src/core/samples';
import { DEFAULT_PRINT } from '../src/domain/print';
import { useModelStore } from '../src/store/modelStore';
import { useSettingsStore } from '../src/store/settingsStore';
import { useUnitsStore } from '../src/store/unitsStore';

const changed = {
  scalePct: 150,
  rotX: 90,
  rotZ: 45,
  floorLayers: 6,
  floorPattern: 'grid' as const,
  floorBelow: true,
  pauseAfterFloor: true,
  wallCount: 3,
};

describe('a new model', () => {
  beforeEach(() => {
    useSettingsStore.setState((s) => ({ print: { ...s.print, ...changed } }));
  });

  it('starts from the default scale and floor, other settings stay', () => {
    const raw = lathe(() => 30, 60, 10, 48);
    useUnitsStore.setState({
      pending: { raw, name: 'x', guess: null as never, dims: [60, 60, 60] },
    });
    confirmUnits(1);
    const p = useSettingsStore.getState().print;
    expect(p.scalePct).toBe(DEFAULT_PRINT.scalePct);
    expect([p.rotX, p.rotY, p.rotZ]).toEqual([0, 0, 0]);
    expect(p.floorLayers).toBe(DEFAULT_PRINT.floorLayers);
    expect(p.floorPattern).toBe(DEFAULT_PRINT.floorPattern);
    expect(p.floorBelow).toBe(DEFAULT_PRINT.floorBelow);
    expect(p.pauseAfterFloor).toBe(DEFAULT_PRINT.pauseAfterFloor);
    expect(p.wallCount).toBe(3);
  });

  it('also for an example', () => {
    loadSample(Object.keys(SAMPLES)[0]);
    expect(useSettingsStore.getState().print.scalePct).toBe(DEFAULT_PRINT.scalePct);
  });

  it('switching between the STL and the drawn shape keeps them', () => {
    const src = useModelStore.getState().source;
    switchSource(src === 'stl' ? 'design' : 'stl');
    expect(useSettingsStore.getState().print.scalePct).toBe(150);
    expect(useSettingsStore.getState().print.floorLayers).toBe(6);
    expect(useSettingsStore.getState().print.rotX).toBe(90);
  });
});

describe('scale to fit on import', () => {
  it('sets the Scale (on top of the nearest unit) instead of scaling the model itself', () => {
    const raw = lathe(() => 0.3, 0.2, 10, 48); // metres: 600 x 600 x 200 mm
    useUnitsStore.setState({
      pending: { raw, name: 'big', guess: null as never, dims: [0.6, 0.6, 0.2] },
    });
    confirmUnits({ id: 'fit', label: 'Scale to fit the printer', factor: 576 });
    expect(useSettingsStore.getState().print.scalePct).toBeCloseTo(57.6);
    // the model is in mm (metres x 1000), not prescaled to fit
    const mesh = useModelStore.getState().raw!;
    let max = 0;
    for (let i = 0; i < mesh.length; i += 3) max = Math.max(max, mesh[i]);
    expect(max).toBeCloseTo(300, 0);
  });
});
