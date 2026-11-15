import { bedLabel, outside, type BedSize } from '../bed';
import { FEATURE_TRAVEL, type SliceSettings } from '../types';

/** Sanity checks on the final path, run before G-code download. */
export function verifyToolpath(
  xyz: Float32Array,
  s: BedSize & Pick<SliceSettings, 'buildHeight'>,
  feature?: Uint8Array,
): string[] {
  const out: string[] = [];
  let maxOut = -Infinity;
  let maxZ = 0;
  for (let i = 0; i < xyz.length; i += 3) {
    // travel hops may rise a little above the print; only the printed path is checked for height
    if (feature && feature[i / 3] === FEATURE_TRAVEL) continue;
    maxOut = Math.max(maxOut, outside(s, xyz[i], xyz[i + 1]));
    maxZ = Math.max(maxZ, xyz[i + 2]);
  }
  if (maxOut > 0)
    out.push(
      `Path leaves the build volume: ${maxOut.toFixed(1)} mm past the edge of the ${bedLabel(s)} bed. Scale the model down or pick another printer.`,
    );
  if (maxZ > s.buildHeight)
    out.push(`Path is taller than the build volume: ${maxZ.toFixed(1)} mm > ${s.buildHeight} mm.`);
  return out;
}

/** Warnings that make downloading risky (shown in a confirm dialog). */
export const isBlockingWarning = (w: string) => /^Path (leaves|is taller)/.test(w);
