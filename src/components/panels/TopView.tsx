import { useState, type PointerEvent } from 'react';
import {
  cornerAt,
  insertVert,
  removeVert,
  sectionOutline,
  setCornerAt,
  MIN_VERTS,
  type ShapeSection,
  type Vec,
} from '../../core/shape/shape';
import { dragSymmetric } from '../../core/shape/symmetry';
import { bedExtent } from '../../core/bed';
import { useActiveProfile } from '../../hooks/useProfiles';
import { useModelStore } from '../../store/modelStore';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/controls';
import styles from './shape.module.css';

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
const niceCeil = (v: number, step: number) => Math.ceil(v / step) * step;
/** dragging codes besides point indices: circle centre / circle radius / corner radius */
const DRAG_CENTRE = -1;
const DRAG_RADIUS = -2;
const DRAG_CORNER = -3;

/**
 * The corner at point i: its inner bisector (unit), half the angle between the edges and the
 * largest radius that fits (as the fillet code clamps it); null for a straight point.
 */
function cornerFrame(verts: Vec[], i: number) {
  const n = verts.length;
  const c = verts[i];
  const p = verts[(i + n - 1) % n];
  const q = verts[(i + 1) % n];
  const ux = p[0] - c[0];
  const uy = p[1] - c[1];
  const wx = q[0] - c[0];
  const wy = q[1] - c[1];
  const lu = Math.hypot(ux, uy);
  const lw = Math.hypot(wx, wy);
  if (lu < 1e-6 || lw < 1e-6) return null;
  const theta = Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy) / (lu * lw))));
  if (theta > Math.PI - 0.02 || theta < 0.02) return null;
  let bx = ux / lu + wx / lw;
  let by = uy / lu + wy / lw;
  const bl = Math.hypot(bx, by) || 1;
  bx /= bl;
  by /= bl;
  const half = theta / 2;
  return { c, bx, by, sin: Math.sin(half), max: 0.5 * Math.min(lu, lw) * Math.tan(half) };
}

const path = (pts: Vec[]) =>
  pts.length
    ? 'M' + pts.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join(' L') + ' Z'
    : '';

/**
 * Top-down editor for the selected section: drag the points, click a "+" on an edge to add a
 * point, select a point and delete it. Neighbouring sections are drawn faintly for reference.
 */
export function TopView() {
  const shape = useModelStore((s) => s.shape);
  const update = useModelStore((s) => s.updateShape);
  const secIdx = useUiStore((s) => s.shapeSection);
  const vIdx = useUiStore((s) => s.shapeVertex);
  const setVertex = useUiStore((s) => s.setShapeVertex);
  const symX = useUiStore((s) => s.symX);
  const symY = useUiStore((s) => s.symY);
  const printer = useActiveProfile('printer');
  const [bedW, bedD] = bedExtent(printer);
  /** view half-size, frozen while a point is dragged so the point does not run from the cursor */
  const [frozen, setFrozen] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  if (!shape) return null;

  const secs = shape.sections;
  const si = Math.min(secIdx ?? 0, secs.length - 1);
  const sec = secs[si];
  const vi = Math.min(vIdx, sec.verts.length - 1);
  let ext = 40;
  for (const s of secs) {
    if (s.circle)
      ext = Math.max(ext, Math.abs(s.circle.cx) + s.circle.r, Math.abs(s.circle.cy) + s.circle.r);
    else for (const [x, y] of s.verts) ext = Math.max(ext, Math.abs(x), Math.abs(y));
  }
  const R = frozen ?? niceCeil(ext * 1.3, 25);
  const handleR = R / 26;
  /** the corner-radius handle sits this far past the arc centre (so it is never under the point) */
  const gap = handleR * 2.6;

  const setSection = (sec2: ShapeSection) =>
    update({ ...shape, sections: secs.map((s, k) => (k === si ? sec2 : s)) });
  const setVerts = (verts: Vec[]) => setSection({ ...sec, verts });

  // the selected point's corner radius handle: on the bisector, at the fillet arc's centre
  const frame = sec.circle ? null : cornerFrame(sec.verts, vi);
  const rSel = cornerAt(sec, vi);
  const cornerHandle = frame
    ? (() => {
        const d = Math.min(rSel, frame.max) / frame.sin + gap;
        return { x: frame.c[0] + frame.bx * d, y: frame.c[1] + frame.by * d };
      })()
    : null;

  const toMm = (e: PointerEvent): Vec | null => {
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, -p.y];
  };

  const move = (e: PointerEvent) => {
    if (dragging === null) return;
    const mm = toMm(e);
    if (!mm || !frozen) return;
    const lim = frozen * 0.98;
    if (dragging === DRAG_CORNER) {
      const f = cornerFrame(sec.verts, vi);
      if (!f) return;
      // distance along the bisector, past the small gap that keeps the handle off the point
      const t = (mm[0] - f.c[0]) * f.bx + (mm[1] - f.c[1]) * f.by - gap;
      const r = Math.min(f.max, Math.max(0, Math.round(Math.max(0, t) * f.sin * 2) / 2));
      update({
        ...shape,
        sections: secs.map((s, k) => (k === si ? setCornerAt(s, vi, r) : s)),
      });
      return;
    }
    if (sec.circle) {
      const c = sec.circle;
      const next =
        dragging === DRAG_CENTRE
          ? { ...c, cx: Math.round(mm[0]), cy: Math.round(mm[1]) }
          : {
              ...c,
              r: Math.min(lim, Math.max(1, Math.round(Math.hypot(mm[0] - c.cx, mm[1] - c.cy)))),
            };
      update({
        ...shape,
        sections: secs.map((s, k) => (k === si ? { ...s, circle: next } : s)),
      });
      return;
    }
    const to: Vec = [
      Math.max(-lim, Math.min(lim, Math.round(mm[0]))),
      Math.max(-lim, Math.min(lim, Math.round(mm[1]))),
    ];
    setVerts(
      dragSymmetric(sec.verts, dragging, to, { x: symX, y: symY }, Math.max(2, 0.04 * frozen)),
    );
  };

  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of sectionOutline(sec)) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const bbox = { w: x1 - x0, d: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };

  const neighbours = [secs[si - 1], secs[si + 1]].filter(Boolean);
  const gridStep = R > 150 ? 100 : R > 70 ? 50 : 25;
  const grid: number[] = [];
  for (let g = gridStep; g < R; g += gridStep) grid.push(g, -g);
  const n = sec.verts.length;

  return (
    <div>
      <svg
        ref={setSvg}
        className={styles.canvas}
        viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`}
        role="img"
        aria-label="Section top view"
        onPointerMove={move}
        onPointerUp={() => {
          setDragging(null);
          setFrozen(null);
        }}
        onPointerCancel={() => {
          setDragging(null);
          setFrozen(null);
        }}
      >
        {grid.map((g) => (
          <g key={g}>
            <line x1={g} x2={g} y1={-R} y2={R} className={styles.grid} />
            <line x1={-R} x2={R} y1={g} y2={g} className={styles.grid} />
          </g>
        ))}
        {grid.map((g) => (
          <g key={`t${g}`} className={styles.tick} fontSize={R / 20}>
            <text x={g} y={R / 14} textAnchor="middle">
              {g}
            </text>
            <text x={R / 70} y={-g + R / 60} textAnchor="start">
              {g}
            </text>
          </g>
        ))}
        <text x={R - R / 40} y={-R / 40} textAnchor="end" className={styles.tick} fontSize={R / 20}>
          mm
        </text>
        <line x1={-R} x2={R} y1={0} y2={0} className={styles.axis} />
        <line x1={0} x2={0} y1={-R} y2={R} className={styles.axis} />
        {printer.bedShape === 'rect'
          ? Math.min(bedW, bedD) / 2 < R && (
              <rect x={-bedW / 2} y={-bedD / 2} width={bedW} height={bedD} className={styles.bed} />
            )
          : bedW / 2 < R && <circle r={bedW / 2} className={styles.bed} />}
        {neighbours.map((s) => (
          <path key={s.z} d={path(sectionOutline(s))} className={styles.ghostShape} />
        ))}
        <path d={path(sectionOutline(sec))} className={styles.shape} />
        {sec.circle && (
          <>
            <circle
              cx={sec.circle.cx}
              cy={-sec.circle.cy}
              r={handleR}
              className={dragging === DRAG_CENTRE ? styles.nodeOn : styles.node}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                setFrozen(R);
                setDragging(DRAG_CENTRE);
              }}
            />
            <circle
              cx={sec.circle.cx + sec.circle.r}
              cy={-sec.circle.cy}
              r={handleR}
              className={dragging === DRAG_RADIUS ? styles.nodeOn : styles.node}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                setFrozen(R);
                setDragging(DRAG_RADIUS);
              }}
            />
          </>
        )}
        {!sec.circle && <path d={path(sec.verts)} className={styles.control} />}
        {!sec.circle &&
          sec.verts.map((v, i) => {
            const w = sec.verts[(i + 1) % n];
            const mx = (v[0] + w[0]) / 2;
            const my = (v[1] + w[1]) / 2;
            return (
              <g
                key={`m${i}`}
                className={styles.add}
                onClick={() => {
                  setSection(insertVert(sec, i, [Math.round(mx), Math.round(my)]));
                  setVertex(i + 1);
                }}
              >
                <circle cx={mx} cy={-my} r={handleR * 0.75} />
                <path
                  d={`M${mx - handleR * 0.4},${-my} H${mx + handleR * 0.4} M${mx},${-my - handleR * 0.4} V${-my + handleR * 0.4}`}
                />
              </g>
            );
          })}
        {!sec.circle &&
          sec.verts.map((v, i) => (
            <circle
              key={i}
              cx={v[0]}
              cy={-v[1]}
              r={handleR}
              className={i === vi ? styles.nodeOn : styles.node}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                setFrozen(R);
                setDragging(i);
                setVertex(i);
              }}
            />
          ))}
        {cornerHandle && frame && (
          <g className={styles.cornerHandle}>
            <line x1={frame.c[0]} y1={-frame.c[1]} x2={cornerHandle.x} y2={-cornerHandle.y} />
            <circle
              cx={cornerHandle.x}
              cy={-cornerHandle.y}
              r={handleR * 0.6}
              className={dragging === DRAG_CORNER ? styles.cornerOn : undefined}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                setFrozen(R);
                setDragging(DRAG_CORNER);
              }}
            >
              <title>Drag to round this corner</title>
            </circle>
            {(dragging === DRAG_CORNER || rSel !== sec.corner || sec.corners) && (
              <text
                x={cornerHandle.x + handleR}
                y={-cornerHandle.y - handleR}
                fontSize={R / 22}
                className={styles.cornerLabel}
              >
                R {fmt(rSel)}
              </text>
            )}
          </g>
        )}
      </svg>
      <p className={styles.measure}>
        {sec.circle ? (
          <>
            <strong>Ø {fmt(2 * sec.circle.r)} mm</strong> · centre {fmt(sec.circle.cx)},{' '}
            {fmt(sec.circle.cy)}
          </>
        ) : (
          <>
            <strong>
              {fmt(bbox.w)} × {fmt(bbox.d)} mm
            </strong>{' '}
            · centre {fmt(bbox.cx)}, {fmt(bbox.cy)}
          </>
        )}{' '}
        · height z = {fmt(sec.z)} mm
      </p>
      <div className={styles.rowBtns}>
        <Button
          small
          disabled={n <= MIN_VERTS || sec.circle !== null}
          onClick={() => {
            setSection(removeVert(sec, vi));
            setVertex(Math.max(0, vi - 1));
          }}
          title="Delete the selected point"
        >
          Delete point
        </Button>
      </div>
    </div>
  );
}
