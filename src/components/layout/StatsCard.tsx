import { useMemo, useState } from 'react';
import { isMove, type ToolpathResult } from '../../core/types';
import { isBlockingWarning } from '../../core/toolpath/verify';
import { useActiveProfile } from '../../hooks/useProfiles';
import { useSliceStore } from '../../store/sliceStore';
import styles from './layout.module.css';

const KEY = 'clay-slicer-estimates-collapsed';
const loadCollapsed = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const LOW = 0.88;
const HIGH = 1.12;

const fmtTime = (s: number) => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
const fmtWeight = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${Math.round(g)} g`);

/** A footprint: its diameter when it is round, else its width and depth (axis-aligned). */
interface Extent {
  round: boolean;
  w: number;
  d: number;
}

function extentOf(xs: number[], ys: number[]): Extent | null {
  if (xs.length < 3) return null;
  // loops, not Math.min(...xs): tens of thousands of arguments overflow Safari's call stack
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    x0 = Math.min(x0, xs[i]);
    x1 = Math.max(x1, xs[i]);
    y0 = Math.min(y0, ys[i]);
    y1 = Math.max(y1, ys[i]);
  }
  const w = x1 - x0,
    d = y1 - y0;
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  // round: about as wide as deep, and the outline about the same distance from the middle all around
  let rMin = Infinity,
    rMax = 0;
  for (let i = 0; i < xs.length; i++) {
    const r = Math.hypot(xs[i] - cx, ys[i] - cy);
    rMax = Math.max(rMax, r);
    rMin = Math.min(rMin, r);
  }
  const square = Math.abs(w - d) <= 0.04 * Math.max(w, d);
  // the outline only: compare the outermost points of each direction, not the inner floor lines
  const round = square && rMax > 0 && outerRoundness(xs, ys, cx, cy) < 0.06;
  return { round, w, d };
}

/** How much the outer outline's distance from the middle varies around (0 = a circle). */
function outerRoundness(xs: number[], ys: number[], cx: number, cy: number): number {
  const SECTORS = 72;
  const outer = new Array<number>(SECTORS).fill(0);
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - cx,
      dy = ys[i] - cy;
    const k = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * SECTORS) % SECTORS;
    outer[k] = Math.max(outer[k], Math.hypot(dx, dy));
  }
  const filled = outer.filter((r) => r > 0);
  if (filled.length < SECTORS / 2) return 1;
  let max = 0;
  let min = Infinity;
  for (const r of filled) {
    max = Math.max(max, r);
    min = Math.min(min, r);
  }
  return (max - min) / max;
}

/** The printed footprint of the first layer and of the whole print (wet, from the path). */
function footprint(r: ToolpathResult, layerHeight: number) {
  const bx: number[] = [],
    by: number[] = [],
    mx: number[] = [],
    my: number[] = [];
  let zMin = Infinity;
  for (let i = 0; i < r.count; i++)
    if (!isMove(r.feature[i])) zMin = Math.min(zMin, r.xyz[3 * i + 2]);
  // every few points is plenty for a size in whole millimetres
  const step = Math.max(1, Math.floor(r.count / 60000));
  for (let i = 0; i < r.count; i += step) {
    if (isMove(r.feature[i])) continue;
    const x = r.xyz[3 * i],
      y = r.xyz[3 * i + 1];
    mx.push(x);
    my.push(y);
    if (r.xyz[3 * i + 2] <= zMin + layerHeight * 0.5) {
      bx.push(x);
      by.push(y);
    }
  }
  const base = extentOf(bx, by);
  const max = extentOf(mx, my);
  return base && max ? { base, max } : null;
}

/** "Ø180 mm" for round footprints, "180 × 150 mm" otherwise (scaled by k, e.g. the shrinkage). */
function sizeText(e: Extent, k: number): string {
  const w = e.w * k,
    d = e.d * k;
  return e.round ? `Ø${((w + d) / 2).toFixed(0)}` : `${w.toFixed(0)} × ${d.toFixed(0)}`;
}

export function StatsCard() {
  const { status, result, usedSettings, error } = useSliceStore();
  const fp = useMemo(
    () => (result && usedSettings ? footprint(result, usedSettings.layerHeight) : null),
    [result, usedSettings],
  );
  const clay = useActiveProfile('clay');
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? '0' : '1');
      } catch {
        /* private window: the choice is just not remembered */
      }
      return !c;
    });

  if (status === 'error' && error) {
    return (
      <div className={styles.card}>
        <h3>Cannot slice</h3>
        <p className={`${styles.warn} ${styles.bad}`}>{error}</p>
      </div>
    );
  }
  if (!result || !usedSettings) return null;

  const st = result.stats;
  const shrink = 1 - clay.shrinkagePct / 100;
  const rows: [string, string][] = [
    ['Base (wet)', fp ? `${sizeText(fp.base, 1)} mm` : '–'],
    ['Max size (wet)', fp ? `${sizeText(fp.max, 1)} × ${st.heightMm.toFixed(0)} mm` : '–'],
    [
      'After firing',
      fp ? `${sizeText(fp.max, shrink)} × ${(st.heightMm * shrink).toFixed(0)} mm` : '–',
    ],
    ['Layers', `${st.layers} (${result.count.toLocaleString()} points)`],
    ['Path length', `${(st.lengthMm / 1000).toFixed(1)} m`],
    [
      'Print time',
      `${fmtTime(st.timeS)} (${fmtTime(st.timeS * LOW)} – ${fmtTime(st.timeS * HIGH)})`,
    ],
    [
      'Clay volume',
      `${st.volumeCm3.toFixed(0)} cm³ (${(st.volumeCm3 * LOW).toFixed(0)} – ${(st.volumeCm3 * HIGH).toFixed(0)})`,
    ],
    ['Wet weight', fmtWeight(st.wetG)],
    ['Fired weight', `≈ ${fmtWeight(st.firedG)}`],
    [
      'Bead width (est.)',
      st.widthMax - st.widthMin < 0.05
        ? `${st.widthAvg.toFixed(1)} mm`
        : `${st.widthMin.toFixed(1)} – ${st.widthMax.toFixed(1)} mm`,
    ],
    [
      'Tank refills',
      st.refillZ.length
        ? `${st.refillZ.length} (z ≈ ${st.refillZ.map((z) => z.toFixed(0)).join(', ')} mm)`
        : 'none',
    ],
    [
      'Max overhang',
      `${st.maxOverhangDeg.toFixed(0)}° (limit ${usedSettings.overhangMax}°${st.maxOverhangDeg > 0 ? `, z ${st.maxOverhangZ.toFixed(0)} mm` : ''})`,
    ],
  ];

  return (
    <div className={styles.card}>
      <h3>
        <button
          type="button"
          className={styles.cardToggle}
          aria-expanded={!collapsed}
          onClick={toggle}
          title={collapsed ? 'Show the estimates' : 'Hide the estimates'}
        >
          <span className={styles.chev}>{collapsed ? '▸' : '▾'}</span> Estimates
        </button>
        <small>{collapsed ? fmtTime(st.timeS) : `${st.sliceMs.toFixed(0)} ms`}</small>
      </h3>
      {!collapsed && (
        <dl>
          {rows.flatMap(([k, v]) => [<dt key={`${k}-k`}>{k}</dt>, <dd key={`${k}-v`}>{v}</dd>])}
        </dl>
      )}
      {result.warnings.length > 0 && (
        <ul className={styles.warnings}>
          {result.warnings.map((w) => (
            <li key={w} className={`${styles.warn} ${isBlockingWarning(w) ? styles.bad : ''}`}>
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
