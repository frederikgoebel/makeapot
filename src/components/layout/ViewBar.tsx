import { useMemo } from 'react';
import { colorModesFor, legendFor, type Legend } from '../viewport/toolpathColors';
import { TEXTURE_NAMES } from '../../domain/print';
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

/** What the colours mean in the Layers view (pause dots only with Floor / wall). */
function LegendView({ legend, pauses }: { legend: Legend; pauses: boolean }) {
  return (
    <div className={styles.legend}>
      {legend.kind === 'gradient' ? (
        <>
          <span
            className={styles.legendBar}
            style={{ background: `linear-gradient(90deg, ${legend.from}, ${legend.to})` }}
          />
          <span className={styles.legendEnds}>
            <span>{legend.lo}</span>
            <span>{legend.hi}</span>
          </span>
        </>
      ) : (
        legend.items.map((it) => (
          <span key={it.label} className={styles.inline}>
            <span className={styles.swatch} style={{ background: it.color }} /> {it.label}
          </span>
        ))
      )}
      {pauses && (
        <span
          className={styles.inline}
          title="The nozzle stands still here, extruding a clay blob (see the texture's dwell time)"
        >
          <span className={styles.pauseDot} /> Pauses
        </span>
      )}
    </div>
  );
}

/**
 * View selection with the options of the current view below it: analysis colours and bead size
 * for Layers, the mask overlay for Model.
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
  const overhangLimit = useSliceStore((s) => s.usedSettings?.overhangMax ?? 25);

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
            <span className={styles.optLabel}>Colour by</span>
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
            <Check
              label="Bead size"
              title="Draw every bead at its real width and layer height instead of thin lines"
              checked={ui.showBeads}
              onChange={ui.setShowBeads}
            />
            <LegendView
              legend={legendFor(result, mode, overhangLimit)}
              pauses={mode === 'feature' && result.dwell.some((d) => d > 0)}
            />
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
