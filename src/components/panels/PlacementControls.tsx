import {
  DEFAULT_PLACEMENT,
  type ImagePlacement,
  type RepeatMode,
} from '../../core/textures/placement';
import { Segmented } from '../ui/controls';
import { Slider } from '../ui/Slider';
import styles from './panels.module.css';

const REPEATS = [
  ['once', 'Once'],
  ['count', 'Repeat'],
  ['fill', 'Fill around'],
] as const satisfies readonly (readonly [RepeatMode, string])[];
const REPEATS_V = [
  ['once', 'Once'],
  ['count', 'Repeat'],
  ['fill', 'Fill height'],
] as const satisfies readonly (readonly [RepeatMode, string])[];

const LOCK_CLOSED = 'M5 7V5a3 3 0 0 1 6 0v2M4 7h8v6H4z';
const LOCK_OPEN = 'M5 7V5a3 3 0 0 1 6 0M4 7h8v6H4z';

/** Where a picture sits on the wall (image patterns of masks and Offset textures). */
export function PlacementControls({
  value: p,
  onChange,
}: {
  value: ImagePlacement;
  onChange: (patch: Partial<ImagePlacement>) => void;
}) {
  const locked = p.lockScale !== false;
  const repeat = p.repeat ?? 'once';
  const repeatV = p.repeatV ?? 'once';
  // with the lock on, the other side follows in proportion
  const setW = (width: number) =>
    onChange(locked && p.width > 0 ? { width, hgt: (p.hgt * width) / p.width } : { width });
  const setH = (hgt: number) =>
    onChange(locked && p.hgt > 0 ? { hgt, width: (p.width * hgt) / p.hgt } : { hgt });
  return (
    <>
      <Slider
        label="Around (centre)"
        value={p.angle}
        min={-180}
        max={180}
        step={1}
        unit="°"
        hint="Where the picture's centre sits around the object, in degrees."
        onChange={(angle) => onChange({ angle })}
      />
      <Slider
        label="Height (centre)"
        value={p.zc}
        min={0}
        max={400}
        step={1}
        unit="mm"
        hint="Height of the picture's centre above the bed, in mm."
        onChange={(zc) => onChange({ zc })}
      />
      <div className={styles.sizePair}>
        <div>
          <Slider
            label="Width"
            value={Math.round(p.width * 10) / 10}
            min={5}
            max={400}
            step={1}
            unit="mm"
            hint="Width of the picture on the wall, in mm."
            onChange={setW}
          />
          <Slider
            label="Height"
            value={Math.round(p.hgt * 10) / 10}
            min={5}
            max={400}
            step={1}
            unit="mm"
            hint="Height of the picture on the wall, in mm."
            onChange={setH}
          />
        </div>
        <div className={styles.lockCol}>
          <span className={styles.lockBracket} />
          <button
            type="button"
            className={locked ? `${styles.lockBtn} ${styles.lockOn}` : styles.lockBtn}
            aria-pressed={locked}
            aria-label="Uniform scaling"
            title={
              locked
                ? 'Uniform scaling: width and height change together (click to unlock)'
                : 'Width and height change separately (click to lock the proportions)'
            }
            onClick={() => onChange({ lockScale: !locked })}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path
                d={locked ? LOCK_CLOSED : LOCK_OPEN}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          </button>
          <span className={styles.lockBracket} />
        </div>
      </div>
      <Slider
        label="Rotation"
        value={p.rot}
        min={-180}
        max={180}
        step={1}
        unit="°"
        hint="Turns the picture on the wall, in degrees."
        onChange={(rot) => onChange({ rot })}
      />
      <Segmented
        label="Repeat around"
        value={repeat}
        options={REPEATS}
        onChange={(r) => onChange({ repeat: r })}
      />
      {repeat === 'count' && (
        <Slider
          label="Copies around"
          value={p.repeatCount ?? DEFAULT_PLACEMENT.repeatCount ?? 4}
          min={1}
          max={40}
          step={1}
          unit="×"
          hint="How many copies sit evenly spaced around the object."
          onChange={(repeatCount) => onChange({ repeatCount })}
        />
      )}
      {repeat === 'fill' && (
        <>
          <Slider
            label="Gap around"
            value={p.gapU ?? 0}
            min={0}
            max={200}
            step={1}
            unit="mm"
            hint="Space between copies side by side, in mm. With Repeat the copies are spread evenly around instead, so the gap follows from their number."
            onChange={(gapU) => onChange({ gapU })}
          />
          <p className={styles.hint}>
            As many copies as fit around with this gap (fewer where the object is narrower).
          </p>
        </>
      )}
      <Segmented
        label="Repeat up and down"
        value={repeatV}
        options={REPEATS_V}
        onChange={(r) => onChange({ repeatV: r })}
      />
      {repeatV === 'count' && (
        <Slider
          label="Copies upwards"
          value={p.repeatVCount ?? DEFAULT_PLACEMENT.repeatVCount ?? 3}
          min={1}
          max={40}
          step={1}
          unit="×"
          hint="How many copies are stacked: the first at the set height, the others above it."
          onChange={(repeatVCount) => onChange({ repeatVCount })}
        />
      )}
      {repeatV !== 'once' && (
        <Slider
          label="Gap up and down"
          value={p.gapV ?? 0}
          min={0}
          max={200}
          step={1}
          unit="mm"
          hint={
            repeatV === 'fill'
              ? 'Space between copies stacked up and down, in mm. Fill height repeats the picture above and below the set height over the whole object.'
              : 'Space between copies stacked up and down, in mm.'
          }
          onChange={(gapV) => onChange({ gapV })}
        />
      )}
      <Slider
        label="Blur"
        value={p.blur ?? 0}
        min={0}
        max={20}
        step={0.5}
        unit="%"
        hint="Softens the picture before it is used, in % of its size: hard edges become slopes (Offset) or soft transitions (masks)."
        onChange={(blur) => onChange({ blur })}
      />
    </>
  );
}
