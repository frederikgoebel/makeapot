import type { SliceSettings, ToolpathResult } from '../types';
import type { SliceRequest, SliceResponse } from './slicer.worker';

/** Promise-based wrapper around the slicing worker. */
export class SlicerClient {
  private worker = new Worker(new URL('./slicer.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  /** the mesh the worker holds (sent again only when a different one is sliced) */
  private sentMesh: Float32Array | null = null;
  private pending = new Map<
    number,
    { resolve: (r: ToolpathResult) => void; reject: (e: Error) => void }
  >();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<SliceResponse>) => {
      const m = e.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if ('error' in m) p.reject(new Error(m.error));
      else p.resolve(m.result);
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(`Worker error: ${e.message}`));
      this.sentMesh = null;
      this.pending.clear();
    };
  }

  /** Slice `mesh` (copied to the worker the first time it is seen, then kept there). */
  slice(mesh: Float32Array, settings: SliceSettings, beads = false): Promise<ToolpathResult> {
    const id = ++this.seq;
    const fresh = mesh !== this.sentMesh;
    const pos = fresh ? mesh.slice() : undefined;
    this.sentMesh = mesh;
    const req: SliceRequest = { id, pos, settings, beads };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage(req, pos ? [pos.buffer] : []);
    });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
  }
}

let shared: SlicerClient | null = null;
export const getSlicerClient = (): SlicerClient => (shared ??= new SlicerClient());
