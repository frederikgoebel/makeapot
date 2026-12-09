import { adoptShell, readyShell } from '../textures/paint';
import type { ShellRequest, ShellResponse } from './shell.worker';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, Float32Array>();

/**
 * Work out the paint shell of a freshly loaded (or re-placed) mesh in the background, so painting
 * and "Show masks" do not wait for it later. Only the newest mesh is kept waiting for.
 */
export function prepareShell(mesh: Float32Array): void {
  if (readyShell(mesh) || typeof Worker === 'undefined') return;
  if ([...waiting.values()].includes(mesh)) return;
  if (!worker) {
    worker = new Worker(new URL('./shell.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<ShellResponse>) => {
      const m = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (m) adoptShell(m, e.data.shell);
    };
    worker.onerror = () => waiting.clear();
  }
  // an older mesh still waiting is no longer needed
  waiting.clear();
  const id = ++seq;
  waiting.set(id, mesh);
  const copy = mesh.slice();
  const msg: ShellRequest = { id, mesh: copy };
  worker.postMessage(msg, [copy.buffer]);
}
