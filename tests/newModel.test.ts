import { beforeEach, describe, expect, it } from 'vitest';
import { confirmScale, confirmUnits, loadSample, switchSource } from '../src/actions/modelActions';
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
      pending: { step: 'units', raw, name: 'x', guess: null as never, dims: [60, 60, 60] },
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

describe('an imported STL', () => {
  const pend = (raw: Float32Array, dims: [number, number, number]) =>
    useUnitsStore.setState({
      pending: { step: 'units', raw, name: 'm', guess: null as never, dims },
    });
  const maxX = (mesh: Float32Array) => {
    let max = 0;
    for (let i = 0; i < mesh.length; i += 3) max = Math.max(max, mesh[i]);
    return max;
  };

  it('starts in Standard layers with 20 % infill and the top closed', () => {
    useSettingsStore.setState((s) => ({
      print: { ...s.print, mode: 'spiral', infillDensity: 0, topCurves: 'open' },
    }));
    pend(
      lathe(() => 30, 60, 10, 48),
      [60, 60, 60],
    );
    confirmUnits(1);
    const p = useSettingsStore.getState().print;
    expect([p.mode, p.infillDensity, p.topCurves]).toEqual(['normal', 20, 'closed']);
  });

  it('too big after the units: asks to scale it, as the Scale setting', () => {
    pend(
      lathe(() => 0.3, 0.2, 10, 48),
      [0.6, 0.6, 0.2],
    ); // metres: 600 x 600 x 200 mm
    confirmUnits(1000);
    const p = useUnitsStore.getState().pending;
    expect(p?.step).toBe('fit');
    expect(useModelStore.getState().raw === p?.raw).toBe(false);
    // the model is in mm (metres x 1000), not prescaled to fit
    expect(maxX(p!.raw)).toBeCloseTo(300, 0);
    if (p?.step === 'fit') expect(p.fitPct).toBeLessThan(100);
    confirmScale(55);
    expect(useUnitsStore.getState().pending).toBeNull();
    expect(useSettingsStore.getState().print.scalePct).toBe(55);
    expect(maxX(useModelStore.getState().raw!)).toBeCloseTo(300, 0);
  });

  it('"Original size" keeps it at 100 %', () => {
    pend(
      lathe(() => 0.3, 0.2, 10, 48),
      [0.6, 0.6, 0.2],
    );
    confirmUnits(1000);
    confirmScale(100);
    expect(useSettingsStore.getState().print.scalePct).toBe(100);
  });
});
