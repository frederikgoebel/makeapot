import { shapeKey } from '../../core/textures/grid';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Data3DTexture } from 'three';
import { effectiveVolume, hasMask } from '../../core/textures/maskOverlay';
import { onShell, readyShell } from '../../core/textures/paint';
import type { SliceSettings } from '../../core/types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useImageStore } from '../../store/imageStore';
import { useMaskStore } from '../../store/maskStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useUiStore } from '../../store/uiStore';
import { createVolumeTexture } from './modelMaterial';

/** Textures that can carry a mask (not twists). */
const maskable = (type: string) => type !== 'twist';

/**
 * The "show masks" overlay: every enabled texture that has a mask (painted and / or pattern;
 * an Offset texture's own pattern counts too),
 * merged into one volume, and the selected texture's mask in a second one (shown even when it
 * applies everywhere). Null when the overlay is off.
 */
export function useAllMasks(
  mesh: Float32Array,
  settings: SliceSettings,
  visible: boolean,
): { others: Data3DTexture; sel: Data3DTexture } | null {
  const on = useUiStore((s) => s.showMasks) && visible;
  const selected = useUiStore((s) => s.selectedTex);
  const textures = useDebouncedValue(
    useSettingsStore((s) => s.textures),
    80,
  );
  const masks = useMaskStore((s) => s.masks);
  const version = useMaskStore((s) => s.version);
  const images = useImageStore((s) => s.images);

  // drawn once the background work on the model (prepareShell) is done, never waited for here
  const shell = useSyncExternalStore(onShell, () => readyShell(mesh));
  const out = useMemo(() => {
    if (!on || !shell) return null;
    const { dims } = shell;
    const n = dims.nx * dims.ny * dims.nz;
    const others = new Uint8Array(n);
    const sel = new Uint8Array(n);
    for (const t of textures) {
      if (!t.enabled || !maskable(t.type)) continue;
      const isSel = t.id === selected;
      if (!isSel && !hasMask(t, masks[t.id])) continue;
      const m = effectiveVolume(
        mesh,
        settings,
        {
          ...t,
          maskShape: masks[shapeKey(`${t.id}~mask`)],
          patternShape: masks[shapeKey(`${t.id}~pat`)],
        },
        masks[t.id],
        images[`${t.id}~mask`],
        images[`${t.id}~pat`],
      );
      const into = isSel ? sel : others;
      for (let i = 0; i < n; i++) if (m[i] > into[i]) into[i] = m[i];
    }
    const tex = (data: Uint8Array) =>
      createVolumeTexture({ width: dims.nx, height: dims.ny, depth: dims.nz, data });
    return { others: tex(others), sel: tex(sel) };
    // version: painted masks change in place; segLen: the contours the patterns are read on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, shell, mesh, textures, selected, masks, version, images, settings.segLen]);

  useEffect(
    () => () => {
      out?.others.dispose();
      out?.sel.dispose();
    },
    [out],
  );
  return out;
}
