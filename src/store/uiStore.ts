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
  /** clicking places the decal's picture instead of painting (decals can also get a painted mask) */
  placeDecal: boolean;
}

interface UiState {
  view: ViewMode;
  colorMode: ColorMode;
  /** Layers view: draw the real bead size (width x layer height) instead of hairlines */
  showBeads: boolean;
  /** overhang colours count the weight of the clay above */
  ohLoad: boolean;
  setOhLoad: (v: boolean) => void;
  setShowBeads: (v: boolean) => void;
  /** layer shown up to (fractional); null = everything */
  layer: number | null;
  /** lowest layer shown (the second handle of the layer slider); 0 = from the bottom */
  layerFrom: number;
  setLayerFrom: (v: number) => void;
  playing: boolean;
  /** selected node of the drawn shape (shared by the viewport handles and the panel) */
  /** selected section of the drawn shape; null = none */
  shapeSection: number | null;
  shapeVertex: number;
  showHandles: boolean;
  /** keep the shape handles visible in the Layers / Print preview views while designing */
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
  setShapeSection: (i: number | null) => void;
  setShapeVertex: (i: number) => void;

  setShowHandles: (v: boolean) => void;
  setTexCollapsed: (id: string, collapsed: boolean) => void;
  /** Start/stop painting a texture. Painting needs the model visible. */
  /**
   * brush on for a texture (or off with null); `placeImage` places its image mask instead,
   * `placeDecal` the decal's picture
   */
  setPaintTexture: (id: string | null, placeImage?: boolean, placeDecal?: boolean) => void;
  patchPaint: (patch: Partial<Omit<PaintState, 'textureId'>>) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  view: 'model',
  colorMode: 'height',
  showBeads: false,
  ohLoad: true,
  setOhLoad: (ohLoad) => set({ ohLoad }),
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
  paint: {
    textureId: null,
    erase: false,
    radius: 12,
    hardness: 55,
    opacity: 100,
    placeImage: false,
    placeDecal: false,
  },
  collapsedTex: {},
  symX: false,
  symY: false,
  setSym: (axis, v) => set(axis === 'x' ? { symX: v } : { symY: v }),

  setView: (view) => set({ view }),
  setColorMode: (colorMode) => set({ colorMode }),
  setLayer: (layer) => set({ layer, playing: false }),
  layerFrom: 0,
  setLayerFrom: (layerFrom) => set({ layerFrom: Math.max(0, layerFrom) }),
  setPlaying: (playing) => set({ playing }),
  setShapeSection: (shapeSection) => set({ shapeSection, shapeVertex: 0 }),
  setShapeVertex: (shapeVertex) => set({ shapeVertex }),
  setShowHandles: (showHandles) => set({ showHandles }),
  setTexCollapsed: (id, collapsed) =>
    set((s) => ({ collapsedTex: { ...s.collapsedTex, [id]: collapsed } })),
  setPaintTexture: (textureId, placeImage = false, placeDecal = false) =>
    set((s) => ({
      paint: {
        ...s.paint,
        textureId,
        placeImage: textureId !== null && placeImage,
        placeDecal: textureId !== null && !placeImage && placeDecal,
      },
    })),
  patchPaint: (patch) => set((s) => ({ paint: { ...s.paint, ...patch } })),
}));
