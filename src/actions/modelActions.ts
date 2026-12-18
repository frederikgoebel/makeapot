import { unzlibSync } from 'fflate';
import { MASK_H, MASK_W } from '../core/textures/mask';
import type { Mask } from '../core/types';
import { useMaskStore } from '../store/maskStore';
import { useLayoutStore } from '../store/layoutStore';
import { parseStl } from '../core/io/stl';
import { SAMPLES } from '../core/samples';
import { boundsOf, fitScalePct, guessUnits, scaleMesh } from '../core/io/units';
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
 * Every model starts with the top closed (curves as sliced). A new model (`fresh`) also gets
 * the default scale, rotation and floor settings back (the textures keep their sizes).
 */
function startTop(fresh = true): void {
  const reset: Partial<PrintSettings> = {};
  if (fresh) for (const k of FRESH_KEYS) Object.assign(reset, { [k]: DEFAULT_PRINT[k] });
  useSettingsStore.setState((s) => ({ print: { ...s.print, ...reset, topCurves: 'closed' } }));
}

/** Settings an imported STL starts with: Standard layers with 20 % infill. */
const STL_START: Partial<PrintSettings> = { mode: 'normal', infillDensity: 20 };

export async function loadStlFile(file: File): Promise<void> {
  const { setError } = useModelStore.getState();
  try {
    const raw = parseStl(await file.arrayBuffer());
    const name = file.name.replace(/\.stl$/i, '');
    const printer = activeProfile(useSettingsStore.getState(), 'printer');
    const b = boundsOf(raw);
    const guess = guessUnits(b, printer, printer.buildHeight);
    // not plausible in millimetres: ask which units the file uses, suggesting the likeliest
    if (guess.ask)
      useUnitsStore.getState().ask({ step: 'units', raw, name, guess, dims: [b.x, b.y, b.z] });
    else toMillimetres(raw, name, 1);
  } catch (err) {
    setError(`Could not read STL: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Units known: too big for the printer → ask whether to scale it, otherwise load it. */
function toMillimetres(raw: Float32Array, name: string, factor: number): void {
  const mm = scaleMesh(raw, factor);
  const b = boundsOf(mm);
  const printer = activeProfile(useSettingsStore.getState(), 'printer');
  const fitPct = fitScalePct(b, printer, printer.buildHeight);
  if (fitPct === null) finishStl(mm, name, 100);
  else useUnitsStore.getState().ask({ step: 'fit', raw: mm, name, dims: [b.x, b.y, b.z], fitPct });
}

function finishStl(mm: Float32Array, name: string, scalePct: number): void {
  useUnitsStore.getState().clear();
  startTop();
  useSettingsStore.setState((s) => ({ print: { ...s.print, ...STL_START, scalePct } }));
  useModelStore.getState().setModel(mm, name);
}

/** The user picked the units of a pending STL (a factor to millimetres). */
export function confirmUnits(factor: number): void {
  const p = useUnitsStore.getState().pending;
  if (p?.step !== 'units') return;
  useUnitsStore.getState().clear();
  toMillimetres(p.raw, p.name, factor);
}

/** The user chose the Scale for a pending STL that is too big (100 = original size). */
export function confirmScale(scalePct: number): void {
  const p = useUnitsStore.getState().pending;
  if (p?.step !== 'fit') return;
  finishStl(p.raw, p.name, scalePct);
}

/** Switch to the design tool (creates a default design the first time). */
export function newShape(): void {
  // a new design (not back to the one already drawn)
  startTop(!useModelStore.getState().shape);
  useModelStore.getState().setSource('design');
  useLayoutStore.getState().showPanel('model');
}

export function loadSample(key: string): void {
  const sample = SAMPLES[key];
  if (!sample) return;
  if (!sample.design) {
    startTop();
    useModelStore.getState().setModel(sample.make(), sample.slug);
    return;
  }
  // a drawn shape: the textures come with it
  startTop();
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

/** Switch between the STL and the drawn shape (the same models as before: settings stay). */
export function switchSource(source: 'stl' | 'design'): void {
  if (useModelStore.getState().source === source) return;
  useModelStore.getState().setSource(source);
}
