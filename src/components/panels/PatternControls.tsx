import { useId } from 'react';
import { askFitPlacement, loadImage } from '../../actions/imageActions';
import {
  DEFAULT_PATTERN,
  gradientStops,
  MAX_STOPS,
  OFFSET_PATTERN_KINDS,
  PATTERN_KINDS,
} from '../../core/textures/noise';
import { DEFAULT_PLACEMENT } from '../../core/textures/placement';
import { GRID_DEFAULTS, shapeKey } from '../../core/textures/grid';
import type { GridShape, MaskPattern, PatternKind } from '../../core/types';
import { useUiStore } from '../../store/uiStore';
import { PaintTools } from './PaintTools';
import { useImageStore } from '../../store/imageStore';
import { Button, SelectField, Toggle } from '../ui/controls';
import { GradientEditor } from '../ui/GradientEditor';
import { Slider } from '../ui/Slider';
import { ImageThumb } from './ImageThumb';
import { PlacementControls } from './PlacementControls';
import styles from './panels.module.css';

const NOISE_KINDS: PatternKind[] = ['simplex', 'billow', 'ridged'];

/**
 * The settings of a pattern (noise, stripes, gradient, picture, curvature ...): for a texture's
 * mask pattern, an Offset texture's own pattern, or a Pattern node.
 */
export function PatternControls({
  pattern: p,
  onChange,
  imageKey,
  own,
  label,
  placing,
  onPlace,
  allowNone = !own,
}: {
  pattern: MaskPattern | null;
  onChange: (p: MaskPattern | null) => void;
  /** where its picture is kept in the image store */
  imageKey: string;
  /** what an Offset texture pushes out (no "None", offset pattern kinds) */
  own: boolean;
  /** the kind field's label */
  label: string;
  /** its picture follows the pointer over the model right now */
  placing: boolean;
  /** start (true) or cancel (false) placing the picture on the model */
  onPlace: (start: boolean) => void;
  /** offer "None" (no pattern) */
  allowNone?: boolean;
}) {
  const fileId = useId();
  const hasImage = useImageStore((s) => Boolean(s.images[imageKey]));
  const placingImage = placing;
  const set = (v: Partial<MaskPattern>) => onChange({ ...DEFAULT_PATTERN, ...(p ?? {}), ...v });
  return (
    <>
      <div className={styles.maskRow}>
        <label className={styles.label} htmlFor={`${fileId}-kind`}>
          {label}
        </label>
        <select
          id={`${fileId}-kind`}
          aria-label={own ? 'Offset pattern' : 'Mask pattern'}
          value={p?.kind ?? 'none'}
          onChange={(e) =>
            e.target.value === 'none'
              ? onChange(null)
              : set({ kind: e.target.value as PatternKind })
          }
        >
          {allowNone && <option value="none">None</option>}
          {(own ? OFFSET_PATTERN_KINDS : PATTERN_KINDS).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {p && p.kind === 'image' && (
        <div className={styles.maskRow}>
          <span className={hasImage ? styles.imgLoaded : styles.hint}>
            <ImageThumb imageKey={imageKey} />
            {hasImage ? (own ? 'Bright = moved most' : 'Bright = texture') : 'No image yet'}
          </span>
          <label className={styles.fileBtn} htmlFor={fileId}>
            {hasImage ? 'Replace…' : 'Load image…'}
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const replacing = hasImage;
              void loadImage(imageKey, file).then(async (image) => {
                if (!replacing || !image || p?.kind !== 'image') return;
                const place = await askFitPlacement(p.place ?? DEFAULT_PLACEMENT, image);
                if (place) set({ place });
              });
            }}
          />
        </div>
      )}
      {p && p.kind === 'image' && (
        <>
          <PlacementControls
            value={p.place ?? DEFAULT_PLACEMENT}
            onChange={(v) => set({ place: { ...(p.place ?? DEFAULT_PLACEMENT), ...v } })}
          />
          <div className={styles.maskRow}>
            <span className={styles.hint}>
              {placingImage ? 'Point at the model, click to place' : 'Or place it by clicking'}
            </span>
            <Button
              small
              variant={placingImage ? 'primary' : 'default'}
              title={
                placingImage
                  ? 'Leave placing; the image stays where it was'
                  : 'The image follows the pointer over the model; a click places it'
              }
              onClick={() => onPlace(!placingImage)}
            >
              {placingImage ? 'Cancel placing' : 'Place on model'}
            </Button>
          </div>
        </>
      )}
      {p && p.kind === 'grid' && <GridControls p={p} set={set} imageKey={imageKey} />}
      {p && p.kind === 'curvature' && (
        <>
          <div className={styles.maskRow}>
            <label className={styles.label} htmlFor={`${fileId}-where`}>
              Where
            </label>
            <select
              id={`${fileId}-where`}
              aria-label="Curvature where"
              value={p.curvature ?? 'either'}
              onChange={(e) =>
                set({ curvature: e.target.value as 'convex' | 'concave' | 'either' })
              }
            >
              <option value="convex">Outward corners (convex)</option>
              <option value="concave">Inward corners (concave)</option>
              <option value="either">Both</option>
            </select>
          </div>
          <Slider
            label="Corner radius"
            value={p.scale}
            min={2}
            max={200}
            step={1}
            unit="mm"
            hint="Where the outline bends tighter than this radius the texture applies. Use Invert for flatter areas."
            onChange={(scale) => set({ scale })}
          />
          <Slider
            label="Soft edge"
            value={p.softness}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="How gradually the pattern fades from inside to outside, instead of a hard edge."
            onChange={(softness) => set({ softness })}
          />
        </>
      )}
      {p &&
        p.kind !== 'image' &&
        p.kind !== 'curvature' &&
        p.kind !== 'everywhere' &&
        p.kind !== 'grid' && (
          <>
            {p.kind !== 'gradient' && (
              <Slider
                label="Size"
                value={p.scale}
                min={2}
                max={150}
                step={1}
                unit="mm"
                hint="Size of the features on the surface"
                onChange={(scale) => set({ scale })}
              />
            )}
            {NOISE_KINDS.includes(p.kind) && (
              <Slider
                label="Detail"
                value={p.detail}
                min={1}
                max={6}
                step={1}
                unit="×"
                hint="Layers of finer noise added on top"
                onChange={(detail) => set({ detail })}
              />
            )}
            {p.kind !== 'gradient' && (
              <Slider
                label="Stretch in height"
                value={p.stretch}
                min={0.2}
                max={5}
                step={0.1}
                unit="×"
                hint="1 = same size around and in height; above 1 = taller features"
                onChange={(stretch) => set({ stretch })}
              />
            )}
            {(p.kind === 'stripes' || p.kind === 'checker' || p.kind === 'gradient') && (
              <Slider
                label="Direction"
                value={p.rotate}
                min={-90}
                max={90}
                step={1}
                unit="°"
                hint={
                  p.kind === 'gradient'
                    ? '0 = bottom to top · 90 = from one side round to the opposite side · negative = the other way'
                    : '0 = rings around the object (stripes) · 90 = vertical lines'
                }
                onChange={(rotate) => set({ rotate })}
              />
            )}
            <Slider
              label="Warp"
              value={p.warp}
              min={0}
              max={100}
              step={1}
              unit="%"
              hint="Bends the pattern with a second noise, for organic edges"
              onChange={(warp) => set({ warp })}
            />
            {p.kind === 'gradient' ? (
              <GradientEditor
                label="Gradient"
                stops={p.stops && p.stops.length >= 2 ? p.stops : gradientStops(p)}
                onChange={(stops) => set({ stops })}
                max={MAX_STOPS}
                startLabel={Math.abs(p.rotate) < 45 ? 'Bottom' : 'One side'}
                endLabel={Math.abs(p.rotate) < 45 ? 'Top' : 'Opposite side'}
              />
            ) : (
              <>
                <Slider
                  label="Coverage"
                  value={p.coverage}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  hint="How much of the surface the texture covers"
                  onChange={(coverage) => set({ coverage })}
                />
                <Slider
                  label="Soft edge"
                  value={p.softness}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  hint="How gradually the pattern fades from inside to outside, instead of a hard edge."
                  onChange={(softness) => set({ softness })}
                />
              </>
            )}
            {p.kind !== 'gradient' && (
              <Slider
                label="Seed"
                value={p.seed}
                min={0}
                max={999}
                step={1}
                hint="Another random arrangement of the same pattern."
                onChange={(seed) => set({ seed })}
              />
            )}
          </>
        )}
      {p && (
        <Toggle label="Invert pattern" checked={p.invert} onChange={(invert) => set({ invert })} />
      )}
    </>
  );
}

const GRID_SHAPES: readonly (readonly [GridShape, string])[] = [
  ['circles', 'Circles'],
  ['squares', 'Squares'],
  ['triangles', 'Triangles'],
  ['painted', 'Painted shape'],
];

/**
 * A Grid pattern: the shape (or painting one), its size, the space between the shapes and the
 * shift of every other row and column.
 */
function GridControls({
  p,
  set,
  imageKey,
}: {
  p: MaskPattern;
  set: (patch: Partial<MaskPattern>) => void;
  imageKey: string;
}) {
  const texId = imageKey.split('~')[0];
  const painting = useUiStore((s) => s.paint.textureId === texId && s.paint.shape === imageKey);
  const setPaintTexture = useUiStore((s) => s.setPaintTexture);
  const shape = p.gridShape ?? GRID_DEFAULTS.gridShape;
  const num = (v: number | undefined, d: number) => v ?? d;
  const mm = (
    key: 'gridW' | 'gridH' | 'gridSpaceU' | 'gridSpaceV',
    label: string,
    min: number,
    hint: string,
  ) => (
    <Slider
      label={label}
      value={num(p[key], GRID_DEFAULTS[key])}
      min={min}
      max={150}
      step={0.5}
      unit="mm"
      hint={hint}
      onChange={(v) => set({ [key]: v })}
    />
  );
  return (
    <>
      <SelectField
        label="Shape"
        value={shape}
        options={GRID_SHAPES}
        onChange={(gridShape: GridShape) => {
          if (gridShape !== 'painted' && painting) setPaintTexture(null);
          set({ gridShape });
        }}
      />
      {shape === 'painted' && (
        <>
          <div className={styles.paintBox}>
            <span>
              {painting
                ? 'Paint the shape on the model: what you paint in one tile shows in all.'
                : 'Paint the shape in any tile; it repeats in all of them.'}
            </span>
            <button
              type="button"
              className={styles.paintBtn}
              aria-pressed={painting}
              onClick={() => setPaintTexture(painting ? null : texId, false, imageKey)}
            >
              {painting ? 'Stop painting' : 'Paint shape'}
            </button>
          </div>
          {painting && <PaintTools id={shapeKey(imageKey)} shape />}
        </>
      )}
      {mm('gridW', 'Width', 0.5, 'Width of each shape (at the model’s widest), mm.')}
      {mm('gridH', 'Height', 0.5, 'Height of each shape, mm.')}
      {mm(
        'gridSpaceU',
        'Space around',
        0,
        'Space between the shapes around the model (at its widest), mm. Rounded so a whole number of shapes fits around.',
      )}
      {mm('gridSpaceV', 'Space up', 0, 'Space between the rows of shapes, mm.')}
      <Slider
        label="Shift rows"
        value={num(p.gridShiftRow, 0)}
        min={0}
        max={100}
        step={1}
        unit="%"
        hint="Every other row moves around by this share of a tile (50 % = brick pattern)."
        onChange={(gridShiftRow) => set({ gridShiftRow })}
      />
      <Slider
        label="Shift columns"
        value={num(p.gridShiftCol, 0)}
        min={0}
        max={100}
        step={1}
        unit="%"
        hint="Every other column moves up by this share of a tile."
        onChange={(gridShiftCol) => set({ gridShiftCol })}
      />
      <Slider
        label="Shift around"
        value={num(p.gridOffsetU, 0)}
        min={-100}
        max={100}
        step={0.5}
        unit="mm"
        hint="Moves the whole grid around the model (mm at its widest)."
        onChange={(gridOffsetU) => set({ gridOffsetU })}
      />
      <Slider
        label="Shift up/down"
        value={num(p.gridOffsetV, 0)}
        min={-100}
        max={100}
        step={0.5}
        unit="mm"
        hint="Moves the whole grid up (or down, negative)."
        onChange={(gridOffsetV) => set({ gridOffsetV })}
      />
    </>
  );
}
