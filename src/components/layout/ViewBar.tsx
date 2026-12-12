import { useMemo } from 'react';
import { colorModesFor, legendFor, type Legend } from '../viewport/toolpathColors';
import { TEXTURE_NAMES } from '../../domain/print';
import { useSettingsStore } from '../../store/settingsStore';
import { lookOf, useLookStore, type Look, type LookSettings } from '../../store/lookStore';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore, type ColorMode, type ViewMode } from '../../store/uiStore';
import { Segmented, Toggle } from '../ui/controls';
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

/** Print preview: how the clay is shaded. Presets of the same settings, in a card that folds. */
function LookOptions() {
  const store = useLookStore();
  const v = lookOf(store);
  const changed = !!store.changes[store.look] && Object.keys(store.changes[store.look]!).length > 0;
  const range = (
    label: string,
    key: keyof LookSettings,
    min: number,
    max: number,
    step: number,
    unit: string,
    title: string,
    disabled = false,
  ) => (
    <label className={`${styles.aoRange} ${disabled ? styles.dimmed : ''}`} title={title}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v[key] as number}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => store.change({ [key]: Number(e.target.value) })}
      />
      <span className={styles.aoValue}>
        {v[key] as number}
        {unit}
      </span>
    </label>
  );
  const toggle = (label: string, key: 'ao' | 'cavity' | 'matcap', title: string) => (
    <div className={styles.lookToggle}>
      <Toggle
        label={label}
        checked={v[key]}
        title={title}
        onChange={(on) => store.change({ [key]: on })}
      />
    </div>
  );
  return (
    <>
      <div className={styles.lookHead}>
        <button
          type="button"
          className={styles.cardToggle}
          aria-expanded={store.open}
          onClick={() => store.set({ open: !store.open })}
          title={`${store.open ? 'Hide' : 'Show'} how the print preview is shaded. Only changes the view, not the print or the G-code.`}
        >
          <span className={styles.chev}>{store.open ? '▾' : '▸'}</span>
          <span className={styles.optLabel}>View settings</span>
        </button>
        {store.open && (
          <button
            type="button"
            className={styles.lightReset}
            title="Put this preset back to its starting values"
            disabled={!changed}
            onClick={store.reset}
          >
            Reset
          </button>
        )}
      </div>
      {store.open && (
        <>
          <div className={styles.lookSeg}>
            <Segmented
              label="Look"
              value={store.look}
              options={LOOKS}
              onChange={(l: Look) => store.set({ look: l })}
              titles={LOOK_HINTS}
            />
          </div>
          {toggle(
            'Ambient occlusion',
            'ao',
            'Soft shading in creases and where the print stands. Uses more graphics power.',
          )}
          {v.ao && (
            <>
              {range(
                'Strength',
                'aoStrength',
                0,
                300,
                1,
                '%',
                'How strongly the creases darken: up to 100 % the shading is blended in, above that it gets more contrast',
              )}
              {range(
                'Radius',
                'aoRadius',
                1,
                40,
                1,
                ' mm',
                'How far around each point it looks for things that shade it: small = bead grooves, large = whole forms',
              )}
            </>
          )}
          {toggle('Cavity shading', 'cavity', 'Darker grooves, lighter bead ridges. Cheap.')}
          {v.cavity && (
            <>
              {range(
                'Strength',
                'cavityStrength',
                0,
                300,
                5,
                '%',
                'How much the grooves darken and the ridges lighten',
              )}
              {range(
                'Width',
                'cavityWidth',
                0.5,
                6,
                0.5,
                ' px',
                'How far apart (on screen) the curvature is measured: small = fine lines in every groove, large = broader shading',
              )}
            </>
          )}
          {toggle(
            'Matcap',
            'matcap',
            'Lit from a picture of a clay sphere, as in sculpting programs: the same from every side, no shadows. The lights below do nothing while it is on.',
          )}
          <div className={styles.lightHead}>
            <span title="The main light casts the shadows and turns with the view">Light</span>
          </div>
          {range(
            'Height',
            'height',
            3,
            85,
            1,
            '°',
            'How high the main light stands above the bed: low = long shadows that show every bead, high = even light from above',
            v.matcap,
          )}
          {range(
            'Direction',
            'dir',
            -180,
            180,
            5,
            '°',
            'Where the main light comes from, seen from the camera: 0° = from behind you, ±90° = from the side, 180° = from behind the print (backlight). It turns with the view.',
            v.matcap,
          )}
          {range('Intensity', 'power', 0, 300, 5, '%', 'How bright the main light is', v.matcap)}
          {range(
            'Ambient',
            'ambient',
            0,
            300,
            5,
            '%',
            'Light from all sides (sky, floor, room reflections): lower = darker shadows, higher = flatter',
            v.matcap,
          )}
          {range(
            'Fill',
            'fill',
            0,
            300,
            5,
            '%',
            'The second light, from the other side: lightens the shadows of the main light',
            v.matcap,
          )}
          <div className={styles.lightHead}>
            <span title="Against moiré (wavy patterns in the fine bead lines). For every look.">
              Quality
            </span>
          </div>
          <div className={styles.lookToggle}>
            <Toggle
              label="Reduce moiré"
              title="When the view stops moving, a few more frames are drawn, each moved by a fraction of a pixel, and averaged: a smoother picture without moiré. Costs a moment of graphics work after each change, nothing while you turn the view."
              checked={store.refine}
              onChange={(refine) => store.set({ refine })}
            />
          </div>
        </>
      )}
    </>
  );
}

const LOOKS = [
  ['default', 'Default'],
  ['dramatic', 'Dramatic'],
  ['relief', 'Relief'],
  ['sculpt', 'Sculpt'],
] as const satisfies readonly (readonly [Look, string])[];

const LOOK_HINTS: Record<Look, string> = {
  default: 'Studio lights and shadows',
  dramatic:
    'Ambient occlusion with one strong light from the side and little other light: deep shadows in every groove.',
  relief: 'Studio lights plus cavity shading: darker grooves, lighter bead ridges.',
  sculpt:
    'Lit from a picture of a clay sphere, as in sculpting programs: the same from every side, no shadows.',
};

const MEASURE_MODES = [
  ['distance', 'Distance'],
  ['radius', 'Radius'],
] as const;

/** The measure tool: on / off, distance or radius, the second point at the same height. */
function MeasureOptions() {
  const m = useUiStore((s) => s.measure);
  const set = useUiStore((s) => s.setMeasure);
  return (
    <div className={styles.viewOpts}>
      <Check
        label="Measure"
        title="Measure on the model, at print size and dried size (after shrinkage). Click two points for a distance, or one point for its radius around the bed centre. Esc clears."
        checked={m.on}
        onChange={(on) => set({ on })}
      />
      {m.on && (
        <>
          <Segmented
            label="Measure"
            value={m.mode}
            options={MEASURE_MODES}
            onChange={(mode) => set({ mode })}
          />
          {m.mode === 'distance' && (
            <Check
              label="Same height"
              title="The second point stays at the height of the first (in its horizontal plane)"
              checked={m.samePlane}
              onChange={(samePlane) => set({ samePlane })}
            />
          )}
          <span className={styles.dimmed}>
            {m.mode === 'distance' ? 'Click two points on the model' : 'Click a point on the model'}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * View selection with the options of the current view below it: analysis colours and bead size
 * for Layers, the look for the print preview, the mask overlay for Model.
 */
export function ViewBar() {
  const storedView = useUiStore((s) => s.view);
  const paintId = useUiStore((s) => s.paint.textureId);
  const painting = paintId !== null;
  const ui = useUiStore();
  const placing = paintId !== null && ui.paint.placeImage;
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
      <div className={styles.viewTabs}>
        <Segmented
          variant="tabs"
          label="View"
          value={view}
          options={VIEWS}
          onChange={ui.setView}
          disabled={(v) => (locked && v === 'layers') || (!result && v !== 'model')}
        />
      </div>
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
            {mode === 'overhang' && (
              <Check
                label="Count the weight above"
                title="Wet clay low in the print carries all the clay above it, so it can lean out less. On: the allowed angle shrinks with the height of clay above each point, from the full limit at the top to 60 % of it under 150 mm or more of clay. Off: the same limit everywhere."
                checked={ui.ohLoad}
                onChange={ui.setOhLoad}
              />
            )}
            <LegendView
              legend={legendFor(result, mode, overhangLimit, ui.ohLoad)}
              pauses={mode === 'feature' && result.dwell.some((d) => d > 0)}
            />
          </>
        )}
        {view === 'preview' && result && <LookOptions />}
        {view === 'model' && !painting && (
          <>
            <Check
              label="Show masks"
              title="Tint the model where the textures' masks (painted and pattern) apply. Click a texture card to see its mask in red."
              checked={ui.showMasks}
              onChange={ui.setShowMasks}
            />
            {ui.showMasks && (
              <span className={styles.inline}>
                <span className={styles.swatch} style={{ background: 'var(--paint)' }} /> other
                textures
                <span className={styles.swatch} style={{ background: 'var(--accent)' }} />
                {selTex ? TEXTURE_NAMES[selTex.type] : 'click a texture'}
              </span>
            )}
          </>
        )}
      </div>
      {!painting && <MeasureOptions />}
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
