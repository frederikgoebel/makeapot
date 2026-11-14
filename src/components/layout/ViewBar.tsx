import { useMemo } from 'react';
import { colorModesFor, thicknessRange } from '../viewport/toolpathColors';
import { TEXTURE_NAMES } from '../../domain/print';
import { useModelStore } from '../../store/modelStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore, type ColorMode, type ViewMode } from '../../store/uiStore';
import { Segmented } from '../ui/controls';
import styles from './layout.module.css';

const VIEWS = [
  ['model', 'Model'],
  ['layers', 'Layers'],
  ['preview', 'Print preview'],
] as const satisfies readonly (readonly [ViewMode, string])[];

const COLORS: readonly (readonly [ColorMode, string, string])[] = [
  ['height', 'Height', 'Colour by height'],
  ['feature', 'Floor / wall', 'Floor, wall, top and travel moves in their own colours'],
  ['overhang', 'Overhang', 'How far each point leans past the layer below (red = above the limit)'],
  ['speed', 'Speed', 'Print speed along the path'],
  ['width', 'Bead width', 'Estimated bead width'],
  ['thickness', 'Layer height', 'Layer height (varies with Follow the top)'],
];

function Check({
  label,
  title,
  checked,
  onChange,
}: {
  label: string;
  title: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={styles.inline} title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/**
 * View selection with the options of the current view below it: analysis colours and bead size
 * for Layers, the mask overlay for Model, the shape handles for a drawn design.
 */
export function ViewBar() {
  const storedView = useUiStore((s) => s.view);
  const paintId = useUiStore((s) => s.paint.textureId);
  const painting = paintId !== null;
  const ui = useUiStore();
  const placing = useSettingsStore(
    (s) =>
      paintId !== null &&
      (ui.paint.placeImage || s.textures.find((t) => t.id === paintId)?.type === 'decal'),
  );
  const result = useSliceStore((s) => s.result);
  const design = useModelStore((s) => s.source === 'design' && s.shape !== null);
  const selTex = useSettingsStore((s) => s.textures.find((t) => t.id === ui.selectedTex));
  // while a mask is painted: the print preview (updating live) or the model with the mask on it;
  // the layer view is locked
  const locked = painting && result !== null;
  const view: ViewMode = !result
    ? 'model'
    : locked && storedView === 'layers'
      ? 'preview'
      : storedView;
  const modes = useMemo(() => (result ? colorModesFor(result) : []), [result]);
  const mode = modes.includes(ui.colorMode) ? ui.colorMode : 'height';
  const [t0, t1] = result ? thicknessRange(result) : [0, 0];

  return (
    <div className={styles.viewbar}>
      <Segmented
        label="View"
        value={view}
        options={VIEWS}
        onChange={ui.setView}
        disabled={(v) => (locked && v === 'layers') || (!result && v !== 'model')}
      />
      <div className={styles.viewOpts}>
        {view === 'layers' && result && (
          <>
            <div className={styles.colorModes} role="group" aria-label="Colour by">
              {COLORS.filter(([v]) => modes.includes(v)).map(([v, name, title]) => (
                <button
                  key={v}
                  type="button"
                  title={title}
                  aria-pressed={v === mode}
                  className={v === mode ? styles.modeOn : undefined}
                  onClick={() => ui.setColorMode(v)}
                >
                  {name}
                </button>
              ))}
            </div>
            {mode === 'thickness' && (
              <span className={styles.inline} title="blue = thinnest, yellow = thickest">
                {t0.toFixed(2)} – {t1.toFixed(2)} mm
              </span>
            )}
            <Check
              label="Bead size"
              title="Draw every bead at its real width and layer height instead of thin lines"
              checked={ui.showBeads}
              onChange={ui.setShowBeads}
            />
            {result.dwell.some((d) => d > 0) && (
              <span
                className={styles.inline}
                title="The nozzle stands still here, extruding a clay blob (see the texture's dwell time)"
              >
                <span className={styles.pauseDot} /> Pauses
              </span>
            )}
          </>
        )}
        {view === 'model' && !painting && (
          <>
            <Check
              label="Show masks"
              title="Tint the model where the textures' masks (painted and pattern) apply. Click a texture card to see its mask in orange."
              checked={ui.showMasks}
              onChange={ui.setShowMasks}
            />
            {ui.showMasks && (
              <span className={styles.inline}>
                <span className={styles.swatch} style={{ background: 'var(--paint)' }} /> other
                textures
                <span className={styles.swatch} style={{ background: '#ff8a4c' }} />
                {selTex ? TEXTURE_NAMES[selTex.type] : 'click a texture'}
              </span>
            )}
          </>
        )}
        {design && (
          <Check
            label="Shape handles"
            title={
              view === 'model'
                ? 'Handles to move, scale and rotate the sections of the drawn shape'
                : 'Also show the shape handles in the Layers and Print preview'
            }
            checked={view === 'model' ? ui.showHandles : ui.showHandles && ui.handlesInPreview}
            onChange={(v) =>
              view === 'model'
                ? ui.setShowHandles(v)
                : (ui.setHandlesInPreview(v), v && ui.setShowHandles(true))
            }
          />
        )}
      </div>
      {painting && (
        <div className={styles.paintBadge}>
          {placing
            ? 'Placing: point at the model, click to place it'
            : 'Painting mask: drag on the model'}
        </div>
      )}
    </div>
  );
}
