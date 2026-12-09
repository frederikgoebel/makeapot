import { unzlibSync } from 'fflate';
import { MASK_H, MASK_W } from '../core/textures/mask';
import type { Mask } from '../core/types';
import { useMaskStore } from '../store/maskStore';
import { useLayoutStore } from '../store/layoutStore';
import { parseStl } from '../core/io/stl';
import { SAMPLES } from '../core/samples';
import { boundsOf, guessUnits, scaleMesh, unitsAndScale, type UnitOption } from '../core/io/units';
import { activeProfile, useSettingsStore } from '../store/settingsStore';
import { DEFAULT_PRINT, newTexture, uid, type PrintSettings } from '../domain/print';
import { useUnitsStore } from '../store/unitsStore';
import { useModelStore } from '../store/modelStore';

/** Settings a new model starts from again: its scale, rotation and the whole Floor section. */
const FRESH_KEYS = [
  'scalePct',
  'rotX',
  'rotY',
  'rotZ',
  'floorLayers',
  'floorSpacingPct',
  'floorPattern',
  'floorAngle',
  'floorBelow',
  'pauseAfterFloor',
  'pauseSeconds',
  'pauseLift',
  'pauseLiftSpeed',
] as const satisfies readonly (keyof PrintSettings)[];

/**
 * The top a model starts with: open lines for an STL (its top is often not flat), closed
 * curves (as sliced) for drawn shapes and the examples. A new model (`fresh`) also gets the
 * default scale, rotation and floor settings back (the textures keep their sizes).
 */
function startTop(source: 'stl' | 'design', fresh = true): void {
  const topCurves = source === 'stl' ? 'open' : 'closed';
  const reset: Partial<PrintSettings> = {};
  if (fresh) for (const k of FRESH_KEYS) Object.assign(reset, { [k]: DEFAULT_PRINT[k] });
  useSettingsStore.setState((s) => ({ print: { ...s.print, ...reset, topCurves } }));
}

export async function loadStlFile(file: File): Promise<void> {
  const { setModel, setError } = useModelStore.getState();
  try {
    const raw = parseStl(await file.arrayBuffer());
    const name = file.name.replace(/\.stl$/i, '');
    const printer = activeProfile(useSettingsStore.getState(), 'printer');
    const b = boundsOf(raw);
    const guess = guessUnits(b, printer, printer.buildHeight);
    // not plausible in millimetres: ask which units the file uses, suggesting the likeliest
    if (guess.ask) useUnitsStore.getState().ask({ raw, name, guess, dims: [b.x, b.y, b.z] });
    else {
      startTop('stl');
      setModel(raw, name);
    }
  } catch (err) {
    setError(`Could not read STL: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Switch to the design tool (creates a default design the first time). */
export function newShape(): void {
  // a new design (not back to the one already drawn)
  startTop('design', !useModelStore.getState().shape);
  useModelStore.getState().setSource('design');
  useLayoutStore.getState().showPanel('model');
}

/**
 * The user picked the units of a pending STL (an option, or a plain factor to millimetres).
 * Units go into the model; "Scale to fit" sets the Scale (on top of the nearest unit).
 */
export function confirmUnits(pick: UnitOption | number): void {
  const p = useUnitsStore.getState().pending;
  if (!p) return;
  useUnitsStore.getState().clear();
  startTop('stl');
  const { factor, scalePct } =
    typeof pick === 'number' ? { factor: pick, scalePct: 100 } : unitsAndScale(pick);
  useSettingsStore.setState((s) => ({ print: { ...s.print, scalePct } }));
  useModelStore.getState().setModel(scaleMesh(p.raw, factor), p.name);
}

export function loadSample(key: string): void {
  const sample = SAMPLES[key];
  if (!sample) return;
  if (!sample.design) {
    startTop('design'); // the examples are drawn shapes: closed curves
    useModelStore.getState().setModel(sample.make(), sample.slug);
    return;
  }
  // a drawn shape: the textures come with it
  startTop('design');
  useModelStore.getState().setShape(sample.design.shape, sample.slug);
  const textures = sample.design.textures.map((t) => ({ ...newTexture(t.type), ...t, id: uid() }));
  useSettingsStore.setState((s) => ({
    textures,
    // examples start with the top as sliced (closed curves) unless the example says otherwise
    print: { ...s.print, topCurves: 'closed', ...sample.design?.print },
  }));
  // painted masks that belong to the sample
  const masks: Record<string, Mask> = {};
  for (const [index, b64] of Object.entries(sample.design.masks ?? {})) {
    const id = textures[Number(index)]?.id;
    const data = unzlibSync(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)));
    if (id && data.length === MASK_W * MASK_H) masks[id] = { width: MASK_W, height: MASK_H, data };
  }
  useMaskStore.getState().replaceAll(masks);
}

/** Switch between the STL and the drawn shape; the top setting follows the source. */
export function switchSource(source: 'stl' | 'design'): void {
  if (useModelStore.getState().source === source) return;
  startTop(source, false); // the same models as before: their scale and floor stay
  useModelStore.getState().setSource(source);
}
