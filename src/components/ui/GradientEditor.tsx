import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { GradientStop } from '../../core/types';
import { Slider } from './Slider';
import styles from './GradientEditor.module.css';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const grey = (v: number) => {
  const c = Math.round(28 + v * (236 - 28));
  return `rgb(${c}, ${c}, ${c})`;
};

/** The strength at t along stops sorted by position (straight between them). */
function valueAt(stops: GradientStop[], t: number): number {
  if (t <= stops[0].at) return stops[0].value;
  for (let i = 1; i < stops.length; i++)
    if (t <= stops[i].at) {
      const a = stops[i - 1];
      const b = stops[i];
      return b.at - a.at > 1e-9
        ? a.value + ((t - a.at) / (b.at - a.at)) * (b.value - a.value)
        : b.value;
    }
  return stops[stops.length - 1].value;
}

/**
 * A gradient editor: the bar shows the strength along the gradient (dark = 0, light = full).
 * Drag a stop to move it, click the bar to add one (up to `max`), select a stop to set its
 * strength and position below, Delete or the button removes it (at least two stay). The stops'
 * order in the list does not matter; they are shown and used by position.
 */
export function GradientEditor({
  label,
  stops,
  onChange,
  max,
  startLabel,
  endLabel,
}: {
  label: string;
  stops: GradientStop[];
  onChange: (s: GradientStop[]) => void;
  max: number;
  startLabel: string;
  endLabel: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState(0);
  const drag = useRef<number | null>(null);
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const cur = Math.min(sel, stops.length - 1);

  const posOf = (e: PointerEvent) => {
    const r = (bar.current as HTMLDivElement).getBoundingClientRect();
    return clamp01((e.clientX - r.left) / Math.max(1, r.width));
  };
  const setStop = (i: number, p: Partial<GradientStop>) =>
    onChange(stops.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const remove = (i: number) => {
    if (stops.length <= 2) return;
    onChange(stops.filter((_, k) => k !== i));
    setSel(Math.max(0, i - 1));
  };

  const addAt = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || stops.length >= max) return;
    const at = posOf(e);
    const next = [...stops, { at, value: valueAt(sorted, at) }];
    onChange(next);
    setSel(next.length - 1);
    drag.current = next.length - 1;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const css = `linear-gradient(to right, ${sorted
    .map((s) => `${grey(s.value)} ${(s.at * 100).toFixed(2)}%`)
    .join(', ')})`;

  const onKey = (i: number, e: KeyboardEvent) => {
    const d = e.shiftKey ? 0.1 : 0.01;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
      setStop(i, { at: clamp01(stops[i].at - d) });
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
      setStop(i, { at: clamp01(stops[i].at + d) });
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(i);
    else return;
    e.preventDefault();
  };

  return (
    <div className={styles.wrap} role="group" aria-label={label}>
      <div className={styles.label}>{label}</div>
      {/* the ends, over the bar */}
      <div className={styles.ends}>
        <span>{startLabel}</span>
        <span>{endLabel}</span>
      </div>
      <div
        ref={bar}
        className={styles.bar}
        style={{ backgroundImage: css }}
        title={stops.length < max ? 'Click to add a stop' : undefined}
        onPointerDown={addAt}
        onPointerMove={(e) => drag.current !== null && setStop(drag.current, { at: posOf(e) })}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {stops.map((s, i) => (
          <button
            type="button"
            key={i}
            className={`${styles.stop} ${i === cur ? styles.on : ''}`}
            style={{ left: `${s.at * 100}%`, background: grey(s.value) }}
            aria-label={`Stop at ${Math.round(s.at * 100)}%, strength ${Math.round(s.value * 100)}%`}
            onPointerDown={(e) => {
              e.stopPropagation();
              setSel(i);
              drag.current = i;
              (bar.current as HTMLDivElement).setPointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => onKey(i, e)}
            onFocus={() => setSel(i)}
          />
        ))}
      </div>
      {stops[cur] && (
        // the selected stop's settings, in a box tied to it: its number and swatch, and a notch
        // under the stop in the bar
        <div className={styles.selBox} style={{ ['--at' as string]: stops[cur].at }}>
          <div className={styles.selHead}>
            <span className={styles.swatch} style={{ background: grey(stops[cur].value) }} />
            <span>
              Selected stop {sorted.indexOf(stops[cur]) + 1} of {stops.length}
            </span>
            <button
              type="button"
              className={styles.remove}
              disabled={stops.length <= 2}
              title={stops.length <= 2 ? 'A gradient needs two stops' : 'Remove this stop (Delete)'}
              onClick={() => remove(cur)}
            >
              Remove
            </button>
          </div>
          <Slider
            label="Strength"
            value={Math.round(stops[cur].value * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="How strongly the texture applies at this stop"
            onChange={(v) => setStop(cur, { value: clamp01(v / 100) })}
          />
          <Slider
            label="Position"
            value={Math.round(stops[cur].at * 1000) / 10}
            min={0}
            max={100}
            step={0.5}
            unit="%"
            hint="Where along the gradient this stop sits"
            onChange={(v) => setStop(cur, { at: clamp01(v / 100) })}
          />
        </div>
      )}
    </div>
  );
}
