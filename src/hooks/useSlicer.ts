import { useEffect } from 'react';
import { getSlicerClient } from '../core/worker/SlicerClient';
import type { SliceSettings } from '../core/types';
import { useSliceStore } from '../store/sliceStore';
import { useUiStore } from '../store/uiStore';

/**
 * No real debounce: a slice of a texture change takes a few tens of ms (the worker keeps the
 * contours and the floor), and while one runs only the newest request waits, so a dragged
 * slider or a brush stroke updates continuously instead of after it stops. The timeout only
 * merges changes made in the same moment.
 */
const MERGE_MS = 0;
/**
 * In the Model view the toolpath is not on screen (only the estimates): slice once the changes
 * have paused for this long instead of following every one.
 */
const MODEL_VIEW_MS = 700;

interface Job {
  seq: number;
  mesh: Float32Array;
  settings: SliceSettings;
}

/** The clay preview or the bead view of the layers is (or will be) on screen: let the worker build the bead mesh too. */
const wantsBeads = () => {
  const ui = useUiStore.getState();
  return (
    ui.view === 'preview' || ui.paint.textureId !== null || (ui.view === 'layers' && ui.showBeads)
  );
};

let seq = 0;
/** newest job whose result is on screen, and the last time the model was removed */
let shown = 0;
let clearedAt = 0;
let busy = false;
let queued: Job | null = null;

/**
 * One slice at a time; while one runs, only the newest waiting request is kept. A finished slice
 * is shown even if newer changes came in meanwhile (while painting or dragging a slider there
 * always are): it is still newer than what is on screen, and the newest request follows it.
 */
function submit(job: Job): void {
  if (busy) {
    queued = job;
    return;
  }
  busy = true;
  void getSlicerClient()
    .slice(job.mesh, job.settings, wantsBeads())
    .then((result) => {
      if (job.seq <= shown || job.seq <= clearedAt) return;
      shown = job.seq;
      const store = useSliceStore.getState();
      store.succeed(result, job.settings);
      if (queued) store.start(); // more is on its way
    })
    .catch((err: unknown) => {
      if (job.seq <= shown || job.seq <= clearedAt) return;
      shown = job.seq;
      useSliceStore.getState().fail(err instanceof Error ? err.message : String(err));
    })
    .finally(() => {
      busy = false;
      const next = queued;
      queued = null;
      if (next && next.seq > clearedAt) submit(next);
    });
}

/** What was last sent to the worker (switching views must not slice the same thing again). */
let sent: { mesh: Float32Array; settings: SliceSettings } | null = null;

/**
 * Re-slices (in a worker) whenever the mesh or any setting changes: right away while the toolpath
 * is on screen (Layers, Print preview), after a pause in the Model view.
 */
export function useSlicer(mesh: Float32Array | null, settings: SliceSettings): void {
  const live = useUiStore((s) => s.view !== 'model');
  useEffect(() => {
    const store = useSliceStore.getState();
    if (!mesh) {
      clearedAt = seq;
      queued = null;
      sent = null;
      store.reset();
      return;
    }
    if (sent && sent.mesh === mesh && sent.settings === settings) return; // nothing new
    store.start();
    const timer = setTimeout(
      () => {
        sent = { mesh, settings };
        submit({ seq: ++seq, mesh, settings });
      },
      live ? MERGE_MS : MODEL_VIEW_MS,
    );
    return () => clearTimeout(timer);
  }, [mesh, settings, live]);
}
