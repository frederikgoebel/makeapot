import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  MIN_BOTTOM,
  MIN_DOCK,
  PANEL_TITLES,
  panelsIn,
  useLayoutStore,
  type DockSide,
} from '../../store/layoutStore';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { startPanelDrag } from './dragStore';
import { PANEL_CONTENT } from './panelDefs';
import { PANEL_ICONS } from './panelIcons';
import tabStyles from '../ui/tabs.module.css';
import styles from './dock.module.css';

/** Dragging the edge this far below the smallest width folds the dock away. */
const FOLD_PAST = 60;

/**
 * A dock: folder tabs on top of one panel (the selected tab joins the panel), and a draggable
 * edge to resize it. When the names do not fit, the tabs show icons; dragging the edge past the
 * smallest width folds the dock. Tabs can be dragged out to float the panel or into the other
 * dock.
 */
export function Dock({ side }: { side: DockSide }) {
  const place = useLayoutStore((s) => s.place);
  const active = useLayoutStore((s) => s.active[side]);
  const bottom = side === 'bottom';
  // the bottom dock is sized by its height, the side docks by their width
  const size = useLayoutStore((s) => (side === 'bottom' ? s.height : s.width[side]));
  const activate = useLayoutStore((s) => s.activate);
  const setWidth = useLayoutStore((s) => s.setWidth);
  const setHeight = useLayoutStore((s) => s.setHeight);
  const setSize = (v: number) => (side === 'bottom' ? setHeight(v) : setWidth(side, v));
  const minSize = bottom ? MIN_BOTTOM : MIN_DOCK;
  const sideClass = side === 'left' ? styles.left : side === 'right' ? styles.right : styles.bottom;
  // which way folding / unfolding points
  const foldArrow = side === 'left' ? '«' : side === 'right' ? '»' : '⌄';
  const unfoldArrow = side === 'left' ? '»' : side === 'right' ? '«' : '⌃';
  const folded = useLayoutStore((s) => s.folded[side]);
  const setFolded = useLayoutStore((s) => s.setFolded);
  const grab = useRef(0);
  const ids = panelsIn(place, side);

  // icons instead of names while the names do not fit (measured, so it works for any font size)
  const barRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const namesWidth = useRef(0);
  const compactRef = useRef(false);
  const [compact, setCompact] = useState(false);
  const idsKey = ids.join();
  useLayoutEffect(() => {
    const bar = barRef.current;
    const list = listRef.current;
    if (!bar || !list) return;
    const set = (c: boolean) => {
      compactRef.current = c;
      setCompact(c);
    };
    const check = () => {
      if (!compactRef.current) {
        if (list.scrollWidth > list.clientWidth + 1) {
          namesWidth.current = list.scrollWidth;
          set(true);
        }
      } else {
        const fold = bar.lastElementChild as HTMLElement | null;
        const room = bar.clientWidth - (fold && fold !== list ? fold.offsetWidth + 6 : 0);
        if (room >= namesWidth.current) set(false);
      }
    };
    // other tabs (or a fresh mount): measure the names again
    set(false);
    const raf = requestAnimationFrame(check);
    const ro = new ResizeObserver(check);
    ro.observe(bar);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [folded, idsKey]);

  if (ids.length === 0 || !active) return null;

  // folded: a thin strip at the edge with the tab names, any of them opens the dock again
  if (folded)
    return (
      <aside
        className={`${styles.dock} ${styles.strip} ${sideClass}`}
        aria-label={`${side} panel (folded)`}
      >
        <button
          type="button"
          className={styles.foldBtn}
          title="Unfold the panel"
          aria-label={`Unfold ${side} panel`}
          onClick={() => setFolded(side, false)}
        >
          {unfoldArrow}
        </button>
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            className={`${styles.stripTab} ${id === active ? styles.stripTabOn : ''}`}
            title={`Show ${PANEL_TITLES[id]}`}
            onClick={() => {
              activate(side, id);
              setFolded(side, false);
            }}
          >
            {PANEL_TITLES[id]}
          </button>
        ))}
      </aside>
    );

  const foldBtn = (
    <button
      type="button"
      className={styles.foldBtn}
      title={bottom ? 'Fold the panel down' : `Fold the panel to the ${side}`}
      aria-label={`Fold ${side} panel`}
      onClick={() => setFolded(side, true)}
    >
      {foldArrow}
    </button>
  );
  const Content = PANEL_CONTENT[active];

  const resize = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = size;
    const move = (ev: globalThis.PointerEvent) => {
      const w =
        startW +
        (side === 'left'
          ? ev.clientX - startX
          : side === 'right'
            ? startX - ev.clientX
            : startY - ev.clientY);
      if (w < minSize - FOLD_PAST) {
        // dragged well past the smallest size: fold, keeping the size for unfolding
        setSize(startW);
        setFolded(side, true);
        up();
        return;
      }
      setSize(w);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = bottom ? 'row-resize' : 'col-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const keyResize = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 10;
    const grow =
      (side === 'left' && e.key === 'ArrowRight') ||
      (side === 'right' && e.key === 'ArrowLeft') ||
      (bottom && e.key === 'ArrowUp');
    const shrink =
      (side === 'left' && e.key === 'ArrowLeft') ||
      (side === 'right' && e.key === 'ArrowRight') ||
      (bottom && e.key === 'ArrowDown');
    if (grow) setSize(size + step);
    if (shrink) setSize(size - step);
    // at the smallest size, one more step towards the edge folds the dock
    if (shrink && size <= minSize) setFolded(side, true);
  };

  return (
    <aside
      className={`${styles.dock} ${sideClass}`}
      style={bottom ? { height: size } : { width: size }}
      aria-label={`${side} panel`}
    >
      <div className={styles.tabs} ref={barRef}>
        <div className={`${tabStyles.bar} ${styles.tabList}`} role="tablist" ref={listRef}>
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === active}
              className={`${tabStyles.tab} ${id === active ? tabStyles.on : ''}`}
              aria-label={PANEL_TITLES[id]}
              title={`${compact ? `${PANEL_TITLES[id]}. ` : ''}Click to show. Drag to float it or dock it elsewhere.`}
              onClick={() => activate(side, id)}
              onPointerDown={(e) => {
                grab.current = e.clientX - e.currentTarget.getBoundingClientRect().left;
                startPanelDrag(id, e, { x: grab.current, y: 14 });
              }}
            >
              {compact ? (
                <span className={styles.tabIcon}>{PANEL_ICONS[id]}</span>
              ) : (
                PANEL_TITLES[id]
              )}
            </button>
          ))}
        </div>
        {foldBtn}
      </div>
      <div className={styles.body} data-pane-body>
        <ErrorBoundary label={PANEL_TITLES[active]}>
          <Content />
        </ErrorBoundary>
      </div>
      <div
        className={`${styles.grip} ${
          side === 'left' ? styles.gripRight : side === 'right' ? styles.gripLeft : styles.gripTop
        }`}
        role="separator"
        aria-orientation={bottom ? 'horizontal' : 'vertical'}
        aria-label={`Resize ${side} panel`}
        aria-valuenow={size}
        aria-valuemin={minSize}
        tabIndex={0}
        onPointerDown={resize}
        onKeyDown={keyResize}
        onDoubleClick={() => setSize(bottom ? 360 : 420)}
        title="Drag to resize. Double-click to reset."
      />
    </aside>
  );
}
