import { useMemo } from 'react';
import { colorModesFor, legendFor, type Legend } from '../viewport/toolpathColors';
import { TEXTURE_NAMES } from '../../domain/print';
import { useSettingsStore } from '../../store/settingsStore';
import { useLookStore, type Look } from '../../store/lookStore';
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

/** Print preview: how the clay is shaded (each option can be removed on its own). */
function LookOptions() {
  const look = useLookStore();
  const range = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    unit: string,
    title: string,
    onChange: (v: number) => void,
  ) => (
    <label className={styles.aoRange} title={title}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className={styles.aoValue}>
        {value}
        {unit}
      </span>
    </label>
  );
  return (
    <>
      <span
        className={styles.optLabel}
        title="How the print preview is shaded. Only changes the view, not the print or the G-code."
      >
        View settings
      </span>
      <div className={styles.lookSeg}>
        <Segmented
          label="Look"
          value={look.look}
          options={LOOKS}
          onChange={(l: Look) => look.set({ look: l })}
          titles={LOOK_HINTS}
        />
      </div>
      {look.look === 'soft' && (
        <>
          {range(
            'Strength',
            look.aoStrength,
            0,
            300,
            1,
            '%',
            'How strongly the creases darken: up to 100 % the shading is blended in, above that it gets more contrast',
            (aoStrength) => look.set({ aoStrength }),
          )}
          {range(
            'Radius',
            look.aoRadius,
            1,
            40,
            1,
            ' mm',
            'How far around each point it looks for things that shade it: small = bead grooves, large = whole forms',
            (aoRadius) => look.set({ aoRadius }),
          )}
        </>
      )}
      {look.look === 'relief' && (
        <>
          {range(
            'Strength',
            look.cavityStrength,
            0,
            300,
            5,
            '%',
            'How much the grooves darken and the ridges lighten',
            (cavityStrength) => look.set({ cavityStrength }),
          )}
          {range(
            'Width',
            look.cavityWidth,
            0.5,
            6,
            0.5,
            ' px',
            'How far apart (on screen) the curvature is measured: small = fine lines in every groove, large = broader shading',
            (cavityWidth) => look.set({ cavityWidth }),
          )}
        </>
      )}
    </>
  );
}

const LOOKS = [
  ['default', 'Default'],
  ['soft', 'Soft Shadows'],
  ['relief', 'Relief'],
  ['sculpt', 'Sculpt'],
] as const satisfies readonly (readonly [Look, string])[];

const LOOK_HINTS: Record<Look, string> = {
  default: 'Studio lights and shadows',
  soft: 'Studio lights plus ambient occlusion: soft shading in creases and where the print stands. Uses more graphics power.',
  relief: 'Studio lights plus cavity shading: darker grooves, lighter bead ridges.',
  sculpt:
    'Lit from a picture of a clay sphere, as in sculpting programs: the same from every side, no shadows.',
};

/**
 * View selection with the options of the current view below it: analysis colours and bead size
 * for Layers, the look for the print preview, the mask overlay for Model.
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
        {view === 'preview' && result && <LookOptions />}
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
