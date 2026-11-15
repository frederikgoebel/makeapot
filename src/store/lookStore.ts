import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * How the print preview is shaded (view options only; nothing else depends on them):
 *  - default: the studio lights and shadows
 *  - soft: + screen-space ambient occlusion (GTAO), costs graphics power every frame
 *  - relief: + cavity shading (darker grooves, lighter ridges), cheap
 *  - sculpt: matcap (lit from a picture of a lit clay sphere), no other shading
 * Each look keeps its own slider values.
 */
export type Look = 'default' | 'soft' | 'relief' | 'sculpt';

interface LookState {
  look: Look;
  /** soft shadows: % (up to 100 blends the AO in, above that more contrast) and radius mm */
  aoStrength: number;
  aoRadius: number;
  /** relief: % how much grooves darken / ridges lighten, and the sample width in px */
  cavityStrength: number;
  cavityWidth: number;
  set: (patch: Partial<Omit<LookState, 'set'>>) => void;
}

export const useLookStore = create<LookState>()(
  persist(
    (set) => ({
      look: 'default',
      aoStrength: 80,
      aoRadius: 8,
      cavityStrength: 60,
      cavityWidth: 1.5,
      set: (patch) => set(patch),
    }),
    {
      name: 'clay-slicer-look',
      version: 1,
      partialize: ({ set: _set, ...rest }) => rest,
      // the earlier on/off switches: matcap -> sculpt, cavity -> relief, ao -> soft shadows
      migrate: (old) => {
        const o = (old ?? {}) as Record<string, unknown>;
        const look: Look = o.matcap ? 'sculpt' : o.cavity ? 'relief' : o.ao ? 'soft' : 'default';
        return { ...o, look } as unknown as LookState;
      },
    },
  ),
);

/** What a look switches on. */
export const lookParts = (look: Look) => ({
  ao: look === 'soft',
  cavity: look === 'relief',
  matcap: look === 'sculpt',
});
