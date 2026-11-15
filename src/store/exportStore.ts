import { create } from 'zustand';

/** The "Download preview model" dialog: which project it is for (null = closed). */
interface ExportState {
  projectId: string | null;
  open: (id: string) => void;
  close: () => void;
}

export const useExportStore = create<ExportState>((set) => ({
  projectId: null,
  open: (projectId) => set({ projectId }),
  close: () => set({ projectId: null }),
}));
