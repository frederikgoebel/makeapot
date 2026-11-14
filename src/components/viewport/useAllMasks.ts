import { useEffect, useMemo } from 'react';
import type { DataTexture } from 'three';
import {
  effectiveMask,
  hasMask,
  OVERLAY_H as MASK_H,
  OVERLAY_W as MASK_W,
} from '../../core/textures/maskOverlay';
import type { SliceSettings } from '../../core/types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useImageStore } from '../../store/imageStore';
import { useMaskStore } from '../../store/maskStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useUiStore } from '../../store/uiStore';
import { createMaskTexture } from './modelMaterial';

/** Textures that can carry a mask (not twists and decals). */
const maskable = (type: string) => type !== 'twist' && type !== 'decal';

/**
 * The "show masks" overlay: every enabled texture that has a mask (painted and / or pattern),
 * merged into one texture, and the selected texture's mask in a second one (shown even when it
 * applies everywhere). Null when the overlay is off.
 */
export function useAllMasks(
  mesh: Float32Array,
  settings: SliceSettings,
  visible: boolean,
): { others: DataTexture; sel: DataTexture } | null {
  const on = useUiStore((s) => s.showMasks) && visible;
  const selected = useUiStore((s) => s.selectedTex);
  const textures = useDebouncedValue(
    useSettingsStore((s) => s.textures),
    80,
  );
  const masks = useMaskStore((s) => s.masks);
  const version = useMaskStore((s) => s.version);
  const images = useImageStore((s) => s.images);

  const out = useMemo(() => {
    if (!on) return null;
    const n = MASK_W * MASK_H;
    const others = new Uint8Array(n);
    const sel = new Uint8Array(n);
    for (const t of textures) {
      if (!t.enabled || !maskable(t.type)) continue;
      const isSel = t.id === selected;
      if (!isSel && !hasMask(t, masks[t.id])) continue;
      const m = effectiveMask(mesh, settings, t, masks[t.id], images[`${t.id}~mask`]);
      const into = isSel ? sel : others;
      for (let i = 0; i < n; i++) if (m[i] > into[i]) into[i] = m[i];
    }
    const tex = (data: Uint8Array) => createMaskTexture({ width: MASK_W, height: MASK_H, data });
    return { others: tex(others), sel: tex(sel) };
    // version: painted masks change in place; segLen: the contours the patterns are read on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, mesh, textures, selected, masks, version, images, settings.segLen]);

  useEffect(
    () => () => {
      out?.others.dispose();
      out?.sel.dispose();
    },
    [out],
  );
  return out;
}
