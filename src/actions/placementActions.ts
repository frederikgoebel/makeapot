import { DEFAULT_PLACEMENT } from '../core/textures/placement';
import { pauseHistory } from '../store/historyStore';
import { useSettingsStore } from '../store/settingsStore';
import { useUiStore } from '../store/uiStore';
import type { TextureLayer } from '../core/types';

/**
 * Placing a decal or an image mask: while the pointer is over the model the picture follows it
 * (the print preview re-slices, the model shows it), a click puts it there, and leaving placing
 * any other way (the button, another panel ...) puts it back where it was.
 */
interface Pending {
  id: string;
  image: boolean;
  angle: number;
  zc: number;
}
let pending: Pending | null = null;

/** The pattern whose picture is placed: an Offset texture's own pattern, else the mask pattern. */
const placedField = (t: TextureLayer) => (t.type === 'offset' ? 'pattern' : 'maskPattern');

function where(id: string, image: boolean): { angle: number; zc: number } | null {
  const t = useSettingsStore.getState().textures.find((x) => x.id === id);
  if (!t) return null;
  const p = image ? (t[placedField(t)]?.place ?? DEFAULT_PLACEMENT) : t;
  return { angle: p.angle, zc: p.zc };
}

function moveTo(id: string, image: boolean, angle: number, zc: number): void {
  const st = useSettingsStore.getState();
  const t = st.textures.find((x) => x.id === id);
  if (!t) return;
  const cur = where(id, image);
  if (cur && cur.angle === angle && cur.zc === zc) return;
  const pat = t[placedField(t)];
  if (image && pat)
    st.patchTexture(id, {
      [placedField(t)]: { ...pat, place: { ...(pat.place ?? DEFAULT_PLACEMENT), angle, zc } },
    });
  else if (!image) st.patchTexture(id, { angle, zc });
}

/** Start placing (the picture keeps its place until the pointer is over the model). */
export function startPlacing(id: string, image: boolean): void {
  cancelPlacing();
  const at = where(id, image);
  if (!at) return;
  pending = { id, image, ...at };
  pauseHistory(true);
  // without `image` it is a decal's own picture that is placed
  useUiStore.getState().setPaintTexture(id, image, !image);
}

/** The pointer is over the model at this angle (degrees) and height (mm): preview it there. */
export function previewPlacing(angle: number, zc: number): void {
  if (pending) moveTo(pending.id, pending.image, angle, zc);
}

/** The pointer left the model: back to where it was. */
export function unpreviewPlacing(): void {
  if (pending) moveTo(pending.id, pending.image, pending.angle, pending.zc);
}

/** Click: keep it here and stop placing (one undo step). */
export function applyPlacing(angle: number, zc: number): void {
  if (!pending) return;
  moveTo(pending.id, pending.image, angle, zc);
  pending = null;
  pauseHistory(false);
  useUiStore.getState().setPaintTexture(null);
}

/** Stop placing without changing anything. */
export function cancelPlacing(): void {
  if (!pending) return;
  const p = pending;
  pending = null;
  moveTo(p.id, p.image, p.angle, p.zc);
  pauseHistory(false);
  if (useUiStore.getState().paint.textureId === p.id) useUiStore.getState().setPaintTexture(null);
}

export const isPlacing = (id: string) => pending?.id === id;

// placing ended some other way (another panel, the card folded or removed ...): put it back
useUiStore.subscribe((s) => {
  if (pending && s.paint.textureId !== pending.id) cancelPlacing();
});
