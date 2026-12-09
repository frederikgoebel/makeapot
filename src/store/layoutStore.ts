import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeJsonStorage } from './storage';

export type PanelId = 'project' | 'profiles' | 'model' | 'textures';
export type DockSide = 'left' | 'right' | 'bottom';
export const DOCK_SIDES: DockSide[] = ['left', 'right', 'bottom'];
export type Place = DockSide | 'float';

export interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PANEL_ORDER: PanelId[] = ['project', 'profiles', 'model', 'textures'];
export const PANEL_TITLES: Record<PanelId, string> = {
  project: 'Projects',
  profiles: 'Print Setup',
  model: 'STL or Design',
  textures: 'Textures',
};
export const MIN_DOCK = 240;
export const MAX_DOCK = 760;
/** the bottom dock's height, px */
export const MIN_BOTTOM = 160;
export const MAX_BOTTOM = 900;
export const MIN_FLOAT = { w: 260, h: 160 };

interface LayoutState {
  place: Record<PanelId, Place>;
  rect: Record<PanelId, FloatRect>;
  /** the tab shown in each dock */
  active: Record<DockSide, PanelId | null>;
  width: Record<'left' | 'right', number>;
  /** height of the bottom dock */
  height: number;
  /** stacking order of floating windows (last = on top) */
  stack: PanelId[];
  /** a dock folded to a thin strip at its side */
  folded: Record<DockSide, boolean>;
  /** floating windows folded to their title bar */
  shut: Partial<Record<PanelId, boolean>>;
  setFolded: (side: DockSide, folded: boolean) => void;
  setShut: (id: PanelId, shut: boolean) => void;
  /** Move a panel to a dock or into a floating window (optionally at a position). */
  setPlace: (id: PanelId, place: Place, rect?: Partial<FloatRect>) => void;
  /** Make sure a panel is visible: select its tab, or raise its window. */
  showPanel: (id: PanelId) => void;
  activate: (side: DockSide, id: PanelId) => void;
  setWidth: (side: 'left' | 'right', w: number) => void;
  setHeight: (h: number) => void;
  setRect: (id: PanelId, rect: Partial<FloatRect>) => void;
  raise: (id: PanelId) => void;
  reset: () => void;
}

const defaultRect = (i: number): FloatRect => ({ x: 120 + i * 36, y: 90 + i * 36, w: 360, h: 520 });

const initial = () => ({
  place: { project: 'left', profiles: 'left', model: 'left', textures: 'left' } as Record<
    PanelId,
    Place
  >,
  rect: Object.fromEntries(PANEL_ORDER.map((id, i) => [id, defaultRect(i)])) as Record<
    PanelId,
    FloatRect
  >,
  active: { left: 'model', right: null, bottom: null } as Record<DockSide, PanelId | null>,
  width: { left: 420, right: 420 },
  height: 360,
  stack: [] as PanelId[],
  folded: { left: false, right: false, bottom: false } as Record<DockSide, boolean>,
  shut: {} as Partial<Record<PanelId, boolean>>,
});

export const panelsIn = (place: Record<PanelId, Place>, side: Place): PanelId[] =>
  PANEL_ORDER.filter((id) => place[id] === side);

/** Keep each dock's active tab pointing at a panel that is actually docked there. */
function fixActive(
  place: Record<PanelId, Place>,
  active: Record<DockSide, PanelId | null>,
): Record<DockSide, PanelId | null> {
  const out = { ...active };
  for (const side of DOCK_SIDES) {
    const here = panelsIn(place, side);
    if (!out[side] || !here.includes(out[side] as PanelId)) out[side] = here[0] ?? null;
  }
  return out;
}

const clampW = (w: number) => Math.min(MAX_DOCK, Math.max(MIN_DOCK, Math.round(w)));
const clampH = (h: number) => Math.min(MAX_BOTTOM, Math.max(MIN_BOTTOM, Math.round(h)));

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      ...initial(),
      setPlace: (id, place, rect) =>
        set((s) => {
          const nextPlace = { ...s.place, [id]: place };
          const active = { ...s.active };
          if (place !== 'float') active[place] = id;
          return {
            place: nextPlace,
            active: fixActive(nextPlace, active),
            rect: rect ? { ...s.rect, [id]: { ...s.rect[id], ...rect } } : s.rect,
            stack:
              place === 'float'
                ? [...s.stack.filter((p) => p !== id), id]
                : s.stack.filter((p) => p !== id),
          };
        }),
      showPanel: (id) =>
        set((s) => {
          const place = s.place[id];
          if (place === 'float')
            return {
              stack: [...s.stack.filter((p) => p !== id), id],
              shut: { ...s.shut, [id]: false },
            };
          return { active: { ...s.active, [place]: id }, folded: { ...s.folded, [place]: false } };
        }),
      setFolded: (side, folded) => set((s) => ({ folded: { ...s.folded, [side]: folded } })),
      setShut: (id, shut) => set((s) => ({ shut: { ...s.shut, [id]: shut } })),
      activate: (side, id) => set((s) => ({ active: { ...s.active, [side]: id } })),
      setWidth: (side, w) => set((s) => ({ width: { ...s.width, [side]: clampW(w) } })),
      setHeight: (h) => set({ height: clampH(h) }),
      setRect: (id, rect) =>
        set((s) => ({ rect: { ...s.rect, [id]: { ...s.rect[id], ...rect } } })),
      raise: (id) => set((s) => ({ stack: [...s.stack.filter((p) => p !== id), id] })),
      reset: () => set(initial()),
    }),
    {
      name: 'clay-slicer-layout',
      version: 1,
      storage: safeJsonStorage(),
      partialize: (s) => ({
        place: s.place,
        rect: s.rect,
        active: s.active,
        width: s.width,
        height: s.height,
        stack: s.stack,
        folded: s.folded,
        shut: s.shut,
      }),
      // tolerate a layout saved by a different version: unknown panels are ignored, new ones default
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LayoutState>;
        const base = initial();
        const place = { ...base.place };
        const rect = { ...base.rect };
        for (const id of PANEL_ORDER) {
          const pl = p.place?.[id];
          if (pl === 'left' || pl === 'right' || pl === 'bottom' || pl === 'float') place[id] = pl;
          const r = p.rect?.[id];
          if (r && [r.x, r.y, r.w, r.h].every(Number.isFinite)) rect[id] = r;
        }
        return {
          ...current,
          place,
          rect,
          active: fixActive(place, { ...base.active, ...p.active }),
          width: { left: clampW(p.width?.left ?? 420), right: clampW(p.width?.right ?? 420) },
          height: clampH(p.height ?? 360),
          stack: (p.stack ?? []).filter((id) => PANEL_ORDER.includes(id) && place[id] === 'float'),
          folded: { left: !!p.folded?.left, right: !!p.folded?.right, bottom: !!p.folded?.bottom },
          shut: Object.fromEntries(PANEL_ORDER.map((id) => [id, !!p.shut?.[id]])),
        };
      },
    },
  ),
);

/** True while the "STL or Design" panel can be seen (active dock tab or floating window). */
export function useModelPanelVisible(): boolean {
  return useLayoutStore((s) => {
    const p = s.place.model;
    return p === 'float' ? !s.shut.model : s.active[p] === 'model' && !s.folded[p];
  });
}

/** True while the Textures panel can be seen (active dock tab or floating window). */
export function useTexturesPanelVisible(): boolean {
  return useLayoutStore((s) => {
    const p = s.place.textures;
    return p === 'float' ? !s.shut.textures : s.active[p] === 'textures' && !s.folded[p];
  });
}
