import { useRef } from 'react';
import styles from './DualRange.module.css';

/**
 * A track with two handles (low and high); drag either one, or click the track to move the
 * nearer one. Keyboard: arrow keys move the focused handle.
 */
export function DualRange({
  min,
  max,
  step,
  low,
  high,
  disabled,
  labels,
  titles,
  onChange,
}: {
  min: number;
  max: number;
  step: number;
  low: number;
  high: number;
  disabled?: boolean;
  /** aria labels of the two handles */
  labels: [string, string];
  /** tooltips of the two handles */
  titles: [string, string];
  onChange: (low: number, high: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const span = Math.max(1e-9, max - min);
  const pct = (v: number) => ((v - min) / span) * 100;
  const snap = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return min;
    return snap(min + ((clientX - r.left) / r.width) * span);
  };
  const set = (which: 0 | 1, v: number) => {
    if (which === 0) onChange(Math.min(v, high), high);
    else onChange(low, Math.max(v, low));
  };

  const handle = (which: 0 | 1) => {
    const v = which === 0 ? low : high;
    return (
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={labels[which]}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(v * 100) / 100}
        aria-disabled={disabled}
        title={titles[which]}
        className={which === 0 ? `${styles.thumb} ${styles.low}` : styles.thumb}
        style={{ left: `${pct(v)}%` }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = which;
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const big = e.shiftKey ? 10 : 1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(which, snap(v + step * big * 20));
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
            set(which, snap(v - step * big * 20));
          else return;
          e.preventDefault();
        }}
      />
    );
  };

  return (
    <div
      ref={track}
      className={disabled ? `${styles.track} ${styles.disabled}` : styles.track}
      onPointerDown={(e) => {
        if (disabled) return;
        const v = at(e.clientX);
        const which = Math.abs(v - low) < Math.abs(v - high) || v < low ? 0 : 1;
        drag.current = which;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        set(which, v);
      }}
      onPointerMove={(e) => {
        if (drag.current !== null) set(drag.current, at(e.clientX));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div className={styles.rail} />
      <div
        className={styles.fill}
        style={{ left: `${pct(low)}%`, width: `${pct(high) - pct(low)}%` }}
      />
      {handle(0)}
      {handle(1)}
    </div>
  );
}
