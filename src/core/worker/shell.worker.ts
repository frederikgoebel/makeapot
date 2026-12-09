import { shellFor, type Shell } from '../textures/paint';

/** Works out a mesh's paint shell (paint.ts) off the main thread. */
export interface ShellRequest {
  id: number;
  mesh: Float32Array;
}
export interface ShellResponse {
  id: number;
  shell: Shell;
}

self.onmessage = (e: MessageEvent<ShellRequest>) => {
  const { id, mesh } = e.data;
  const shell = shellFor(mesh);
  const msg: ShellResponse = { id, shell };
  (self as unknown as Worker).postMessage(msg, [shell.list.buffer, shell.normal.buffer]);
};
