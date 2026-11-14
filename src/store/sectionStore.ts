import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Which collapsible sections of the panels are open, by section title. Kept here (and in the
 * browser) so a section stays as you left it when you switch tabs or reload; a section that was
 * never touched uses its own default.
 */
interface SectionState {
  open: Record<string, boolean>;
  setOpen: (title: string, open: boolean) => void;
}

export const useSectionStore = create<SectionState>()(
  persist(
    (set) => ({
      open: {},
      setOpen: (title, open) =>
        set((s) => (s.open[title] === open ? s : { open: { ...s.open, [title]: open } })),
    }),
    { name: 'clay-slicer-sections', version: 1 },
  ),
);
