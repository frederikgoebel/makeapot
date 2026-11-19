import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * How the print preview is shaded (view options only; nothing else depends on them). A look is a
 * preset of the same settings: the effects on or off with their sliders, and the lights. Each
 * preset keeps the changes made to it until it is reset.
 */
export type Look = 'default' | 'dramatic' | 'relief' | 'sculpt';

export interface LookSettings {
  /** screen-space ambient occlusion (GTAO): % (up to 100 blends it in, above more contrast), mm */
  ao: boolean;
  aoStrength: number;
  aoRadius: number;
  /** cavity shading (darker grooves, lighter ridges): %, sample width in px */
  cavity: boolean;
  cavityStrength: number;
  cavityWidth: number;
  /** matcap: lit from a picture of a lit clay sphere, the lights below do nothing */
  matcap: boolean;
  /** the main (shadow-casting) light: degrees above the bed, degrees around from the view, % */
  height: number;
  dir: number;
  power: number;
  /** light from all sides (sky / ground and reflections) and the fill light, % of the studio setup */
  ambient: number;
  fill: number;
}

const BASE: LookSettings = {
  ao: false,
  aoStrength: 80,
  aoRadius: 8,
  cavity: false,
  cavityStrength: 60,
  cavityWidth: 1.5,
  matcap: false,
  height: 47,
  dir: 26,
  power: 100,
  ambient: 100,
  fill: 100,
};

/** Where each preset starts. */
export const PRESETS: Record<Look, LookSettings> = {
  default: BASE,
  dramatic: {
    ...BASE,
    ao: true,
    aoStrength: 100,
    aoRadius: 5,
    height: 60,
    dir: -60,
    power: 130,
    ambient: 15,
    fill: 0,
  },
  relief: { ...BASE, cavity: true },
  sculpt: { ...BASE, matcap: true },
};

interface LookState {
  look: Look;
  /** what was changed in each preset */
  changes: Partial<Record<Look, Partial<LookSettings>>>;
  /** the view settings card is open */
  open: boolean;
  /** quality (all looks): refine the picture when the view stands still (supersampling) */
  refine: boolean;
  set: (patch: Partial<Omit<LookState, 'set'>>) => void;
  /** change a setting of the current preset */
  change: (patch: Partial<LookSettings>) => void;
  /** put the current preset back to where it started */
  reset: () => void;
}

/** The settings of the current look (its changes over the preset). */
export const lookOf = (s: Pick<LookState, 'look' | 'changes'>): LookSettings => ({
  ...PRESETS[s.look],
  ...s.changes[s.look],
});

const LOOKS: Look[] = ['default', 'dramatic', 'relief', 'sculpt'];

export const useLookStore = create<LookState>()(
  persist(
    (set) => ({
      look: 'default',
      changes: {},
      open: false,
      refine: true,
      set: (patch) => set(patch),
      change: (patch) =>
        set((s) => ({ changes: { ...s.changes, [s.look]: { ...s.changes[s.look], ...patch } } })),
      reset: () =>
        set((s) => {
          const changes = { ...s.changes };
          delete changes[s.look];
          return { changes };
        }),
    }),
    {
      name: 'clay-slicer-look',
      version: 3,
      partialize: ({ set: _s, change: _c, reset: _r, ...rest }) => rest,
      // earlier versions: one look per effect, then "soft shadows" and "downward light"
      migrate: (old) => {
        const o = (old ?? {}) as Record<string, unknown>;
        const prev = String(o.look ?? (o.matcap ? 'sculpt' : o.cavity ? 'relief' : 'default'));
        const look: Look =
          prev === 'soft' ? 'dramatic' : LOOKS.includes(prev as Look) ? (prev as Look) : 'default';
        return { look, changes: {}, open: false } as unknown as LookState;
      },
    },
  ),
);
