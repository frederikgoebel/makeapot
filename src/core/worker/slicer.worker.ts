import { buildBeadArrays } from '../beadArrays';
import { runPipeline, type PipelineCache } from '../toolpath/pipeline';
import type { SliceSettings, ToolpathResult } from '../types';

export interface SliceRequest {
  id: number;
  /** the mesh, sent only when it changed since the last request (else the worker reuses it) */
  pos?: Float32Array;
  settings: SliceSettings;
  /** also build the swept bead mesh (the clay preview is showing) */
  beads?: boolean;
}
export type SliceResponse = { id: number; result: ToolpathResult } | { id: number; error: string };

const ctx = self as unknown as Worker;
/** contours and floor of the current mesh: texture changes only redo the wall */
const cache: PipelineCache = {};
let mesh: Float32Array | null = null;

ctx.onmessage = (e: MessageEvent<SliceRequest>) => {
  const { id, pos, settings, beads } = e.data;
  if (pos) mesh = pos;
  try {
    if (!mesh) throw new Error('No model to slice.');
    const result = runPipeline(mesh, settings, cache);
    if (beads) result.bead = buildBeadArrays(result, settings.layerHeight);
    const reply: SliceResponse = { id, result };
    const b = result.bead;
    ctx.postMessage(reply, [
      ...(b ? [b.pos.buffer, b.nor.buffer, b.uv.buffer, b.idx.buffer, b.cum.buffer] : []),
      result.xyz.buffer,
      result.feature.buffer,
      result.speed.buffer,
      result.width.buffer,
      result.overhang.buffer,
      result.dwell.buffer,
      result.lift.buffer,
      result.thick.buffer,
      result.flow.buffer,
    ]);
  } catch (err) {
    const reply: SliceResponse = { id, error: err instanceof Error ? err.message : String(err) };
    ctx.postMessage(reply);
  }
};
