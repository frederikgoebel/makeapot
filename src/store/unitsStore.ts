import { create } from 'zustand';
import type { UnitGuess } from '../core/io/units';

/**
 * A loaded STL waiting for the user: first its units (when millimetres look wrong), then, if
 * it is too big for the printer, whether to scale it down.
 */
export type PendingStl =
  | {
      step: 'units';
      raw: Float32Array;
      name: string;
      guess: UnitGuess;
      /** size in the file's own units */
      dims: [number, number, number];
    }
  | {
      step: 'fit';
      /** already in millimetres */
      raw: Float32Array;
      name: string;
      /** size in mm */
      dims: [number, number, number];
      /** the Scale (%) offered: fits with a little room */
      fitPct: number;
    };

interface UnitsState {
  pending: PendingStl | null;
  ask: (p: PendingStl) => void;
  clear: () => void;
}

export const useUnitsStore = create<UnitsState>()((set) => ({
  pending: null,
  ask: (pending) => set({ pending }),
  clear: () => set({ pending: null }),
}));
