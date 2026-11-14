import { create } from 'zustand';

/** model: shaded STL; layers: unlit toolpath lines; preview: meshed clay beads. */
export type ViewMode = 'model' | 'layers' | 'preview';
export type ColorMode = 'height' | 'feature' | 'overhang' | 'speed' | 'width' | 'thickness';

interface PaintState {
  /** texture being painted, or null when the brush is off */
  textureId: string | null;
  erase: boolean;
  radius: number;
  /** 0..100: 0 = very soft edge, 100 = hard */
  hardness: number;
  /** 0..100: how strongly a stroke paints (like a grayscale brush) */
  opacity: number;
  /** clicking places the texture's image mask instead of painting */
  placeImage: boolean;
}

interface UiState {
  view: ViewMode;
  colorMode: ColorMode;
  /** Layers view: draw the real bead size (width x layer height) instead of hairlines */
  showBeads: boolean;
  setShowBeads: (v: boolean) => void;
  /** layer shown up to (fractional); null = everything */
  layer: number | null;
  playing: boolean;
  /** selected node of the drawn shape (shared by the viewport handles and the panel) */
  shapeSection: number;
  shapeVertex: number;
  showHandles: boolean;
  /** keep the shape handles visible in the Layers / Print preview views while designing */
  handlesInPreview: boolean;
  paint: PaintState;
  /** model view: show where the textures' masks apply */
  showMasks: boolean;
  setShowMasks: (v: boolean) => void;
  /** the texture card last clicked (its mask is highlighted when masks are shown) */
  selectedTex: string | null;
  setSelectedTex: (id: string | null) => void;
  /** texture cards that are folded up (by texture id) */
  collapsedTex: Record<string, boolean>;
  /** mirror edits of the section outline in the top view */
  symX: boolean;
  symY: boolean;
  setSym: (axis: 'x' | 'y', v: boolean) => void;

  setView: (v: ViewMode) => void;
  setColorMode: (v: ColorMode) => void;
  setLayer: (v: number | null) => void;
  setPlaying: (v: boolean) => void;
  setShapeSection: (i: number) => void;
  setShapeVertex: (i: number) => void;

  setShowHandles: (v: boolean) => void;
  setHandlesInPreview: (v: boolean) => void;
  setTexCollapsed: (id: string, collapsed: boolean) => void;
  /** Start/stop painting a texture. Painting needs the model visible. */
  /** brush on for a texture (or off with null); `placeImage` places its image mask instead */
  setPaintTexture: (id: string | null, placeImage?: boolean) => void;
  patchPaint: (patch: Partial<Omit<PaintState, 'textureId'>>) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  view: 'model',
  colorMode: 'height',
  showBeads: false,
  showMasks: false,
  setShowMasks: (showMasks) => set({ showMasks }),
  selectedTex: null,
  setSelectedTex: (selectedTex) => set({ selectedTex }),
  setShowBeads: (showBeads) => set({ showBeads }),
  layer: null,
  playing: false,
  shapeSection: 0,
  shapeVertex: 0,
  showHandles: true,
  handlesInPreview: true,
  paint: {
    textureId: null,
    erase: false,
    radius: 12,
    hardness: 55,
    opacity: 100,
    placeImage: false,
  },
  collapsedTex: {},
  symX: false,
  symY: false,
  setSym: (axis, v) => set(axis === 'x' ? { symX: v } : { symY: v }),

  setView: (view) => set({ view }),
  setColorMode: (colorMode) => set({ colorMode }),
  setLayer: (layer) => set({ layer, playing: false }),
  setPlaying: (playing) => set({ playing }),
  setShapeSection: (shapeSection) => set({ shapeSection, shapeVertex: 0 }),
  setShapeVertex: (shapeVertex) => set({ shapeVertex }),
  setShowHandles: (showHandles) => set({ showHandles }),
  setHandlesInPreview: (handlesInPreview) => set({ handlesInPreview }),
  setTexCollapsed: (id, collapsed) =>
    set((s) => ({ collapsedTex: { ...s.collapsedTex, [id]: collapsed } })),
  setPaintTexture: (textureId, placeImage = false) =>
    set((s) => ({
      paint: { ...s.paint, textureId, placeImage: textureId !== null && placeImage },
    })),
  patchPaint: (patch) => set((s) => ({ paint: { ...s.paint, ...patch } })),
}));
