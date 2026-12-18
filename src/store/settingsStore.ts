import { moveSubtree, ordered, stepSubtree, subtree, ungroup } from '../core/textures/tree';
import { create } from 'zustand';
import { decalToOffset, isDecal } from '../domain/legacyDecal';
import { scaleTextureLengths } from '../core/textures/scaleTextures';
import { beadArea, mm3SToCm3Min } from '../core/toolpath/bead';
import { persist } from 'zustand/middleware';
import type { TextureLayer, TextureType } from '../core/types';
import {
  cleanPrint,
  DEFAULT_PRINT,
  migrateGridTexture,
  newTexture,
  uid,
  type PrintSettings,
} from '../domain/print';
import {
  BUILTIN_PROFILES,
  DEFAULT_SELECTION,
  PROFILE_KINDS,
  isHexColor,
  applyProfilePlan,
  mergeProfiles,
  planProfile,
  type ProfileKind,
  type ProfileLists,
  type ProfileMap,
} from '../domain/profiles';
import { safeJsonStorage } from './storage';

type Editable<K extends ProfileKind> = Partial<Omit<ProfileMap[K], 'id' | 'builtin'>>;

interface SettingsState {
  profiles: ProfileLists;
  selected: Record<ProfileKind, string>;
  print: PrintSettings;
  textures: TextureLayer[];

  setPrint: (patch: Partial<PrintSettings>) => void;
  /** Set the model scale; with `scaleTextures` the textures' sizes are scaled along (one edit). */
  setScale: (scalePct: number) => void;
  selectProfile: (kind: ProfileKind, id: string) => void;
  /** Edit the active profile. Editing a built-in forks it into a user copy first. */
  patchProfile: <K extends ProfileKind>(kind: K, patch: Editable<K>) => void;
  duplicateProfile: (kind: ProfileKind) => void;
  deleteProfile: (kind: ProfileKind) => void;
  /** Add a texture (or group) at the end of the stack, or of a group. */
  addTexture: (type: TextureType, parent?: string) => string;
  patchTexture: (id: string, patch: Partial<Omit<TextureLayer, 'id' | 'type'>>) => void;
  /** Remove a texture; a group goes with everything inside it. */
  removeTexture: (id: string) => void;
  /** Put a texture (a group with its contents) into a group (none: the top), before a sibling. */
  moveTextureInto: (id: string, parent: string | undefined, before: string | null) => void;
  /** Dissolve a group: its contents stay where it was. */
  ungroupTexture: (id: string) => void;
  /** Insert ready-made layers (new ids, groups before their contents) into a group, before a sibling. */
  insertTextures: (
    layers: TextureLayer[],
    parent: string | undefined,
    before: string | null,
  ) => void;
  /** Move a texture up (-1) or down (+1) among the textures of its group (or the top). */
  moveTexture: (id: string, dir: -1 | 1) => void;
  resetPrint: () => void;
  /** Add a new profile (from the "Add …" assistant) and select it. */
  addProfile: <K extends ProfileKind>(kind: K, profile: ProfileMap[K]) => void;
  /** Back to a fresh install: built-in profiles only, default print settings, no textures. */
  resetAll: () => void;
  /** Merge imported profiles into the lists; returns the id each imported profile ended up with. */
  importProfiles: (incoming: Partial<ProfileLists>) => {
    [K in ProfileKind]?: Record<string, string>;
  };
  /** Apply a loaded project: embed its profiles, select them, replace print settings + textures. */
  loadProject: (
    profiles: { [K in ProfileKind]: ProfileMap[K] },
    print: PrintSettings,
    textures: TextureLayer[],
    /** 'import': add or replace the profiles that differ (see planProfile); 'skip': keep the current selection */
    mode?: 'import' | 'skip',
  ) => void;
}

const freshProfiles = (): ProfileLists => ({
  printer: [...BUILTIN_PROFILES.printer],
  nozzle: [...BUILTIN_PROFILES.nozzle],
  clay: [...BUILTIN_PROFILES.clay],
});

/** Pure helper (also used by tests): the profile list entry that is currently selected. */
export function activeProfile<K extends ProfileKind>(
  s: Pick<SettingsState, 'profiles' | 'selected'>,
  kind: K,
): ProfileMap[K] {
  const list = s.profiles[kind] as ProfileMap[K][];
  return list.find((p) => p.id === s.selected[kind]) ?? list[0];
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      profiles: freshProfiles(),
      selected: { ...DEFAULT_SELECTION },
      print: { ...DEFAULT_PRINT },
      textures: [],

      setPrint: (patch) => set((s) => ({ print: { ...s.print, ...patch } })),
      setScale: (scalePct) =>
        set((s) => {
          const k = scalePct / s.print.scalePct;
          const scale = s.print.scaleTextures && k !== 1 && Number.isFinite(k);
          return {
            print: { ...s.print, scalePct },
            textures: scale ? s.textures.map((t) => scaleTextureLengths(t, k)) : s.textures,
          };
        }),

      selectProfile: (kind, id) => set((s) => ({ selected: { ...s.selected, [kind]: id } })),

      patchProfile: (kind, patch) =>
        set((s) => {
          const list = s.profiles[kind] as ProfileMap[typeof kind][];
          const cur = activeProfile(s, kind);
          if (cur.builtin) {
            const copy = {
              ...cur,
              ...patch,
              id: uid(),
              builtin: false,
              name: patch.name ?? `${cur.name} (edited)`,
            };
            return {
              profiles: { ...s.profiles, [kind]: [...list, copy] },
              selected: { ...s.selected, [kind]: copy.id },
            };
          }
          return {
            profiles: {
              ...s.profiles,
              [kind]: list.map((p) => (p.id === cur.id ? { ...p, ...patch } : p)),
            },
          };
        }),

      duplicateProfile: (kind) =>
        set((s) => {
          const cur = activeProfile(s, kind);
          const copy = { ...cur, id: uid(), builtin: false, name: `${cur.name} copy` };
          const list = s.profiles[kind] as ProfileMap[typeof kind][];
          return {
            profiles: { ...s.profiles, [kind]: [...list, copy] },
            selected: { ...s.selected, [kind]: copy.id },
          };
        }),

      deleteProfile: (kind) =>
        set((s) => {
          const cur = activeProfile(s, kind);
          if (cur.builtin) return s;
          const list = (s.profiles[kind] as ProfileMap[typeof kind][]).filter(
            (p) => p.id !== cur.id,
          );
          return {
            profiles: { ...s.profiles, [kind]: list },
            selected: { ...s.selected, [kind]: DEFAULT_SELECTION[kind] },
          };
        }),

      addTexture: (type, parent) => {
        const t = newTexture(type);
        set((s) => ({ textures: moveSubtree([...s.textures, t], t.id, parent, null) }));
        return t.id;
      },
      patchTexture: (id, patch) =>
        set((s) => ({ textures: s.textures.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      insertTextures: (layers, parent, before) =>
        set((s) => {
          const textures = [...s.textures];
          let at = before ? textures.findIndex((t) => t.id === before) : -1;
          if (at < 0) {
            const inside = parent ? subtree(textures, parent) : [];
            at = inside.length ? textures.indexOf(inside[inside.length - 1]) + 1 : textures.length;
          }
          textures.splice(at, 0, ...layers);
          return { textures: ordered(textures) };
        }),
      removeTexture: (id) =>
        set((s) => {
          const gone = new Set(subtree(s.textures, id).map((t) => t.id));
          return { textures: s.textures.filter((t) => !gone.has(t.id)) };
        }),
      moveTextureInto: (id, parent, before) =>
        set((s) => ({ textures: moveSubtree(s.textures, id, parent, before) })),
      ungroupTexture: (id) => set((s) => ({ textures: ungroup(s.textures, id) })),
      moveTexture: (id, dir) => set((s) => ({ textures: stepSubtree(s.textures, id, dir) })),
      resetPrint: () => set({ print: { ...DEFAULT_PRINT }, textures: [] }),
      addProfile: (kind, profile) =>
        set((s) => ({
          profiles: {
            ...s.profiles,
            [kind]: [
              ...(s.profiles[kind] as ProfileMap[typeof kind][]),
              { ...profile, builtin: false },
            ],
          },
          selected: { ...s.selected, [kind]: profile.id },
        })),
      resetAll: () =>
        set({
          profiles: freshProfiles(),
          selected: { ...DEFAULT_SELECTION },
          print: { ...DEFAULT_PRINT },
          textures: [],
        }),
      importProfiles: (incoming) => {
        const maps: { [K in ProfileKind]?: Record<string, string> } = {};
        set((s) => {
          const profiles = { ...s.profiles };
          for (const kind of PROFILE_KINDS) {
            const inc = incoming[kind];
            if (!inc?.length) continue;
            const { list, idMap } = mergeProfiles(
              profiles[kind] as ProfileMap[typeof kind][],
              inc as ProfileMap[typeof kind][],
            );
            (profiles[kind] as ProfileMap[typeof kind][]) = list;
            maps[kind] = idMap;
          }
          return { profiles };
        });
        return maps;
      },
      loadProject: (embedded, print, textures, mode = 'import') =>
        set((s) => {
          const profiles = { ...s.profiles };
          const selected = { ...s.selected };
          for (const kind of mode === 'skip' ? [] : PROFILE_KINDS) {
            const list = profiles[kind] as ProfileMap[typeof kind][];
            const p = embedded[kind] as ProfileMap[typeof kind];
            const done = applyProfilePlan(list, p, planProfile(list, p));
            (profiles[kind] as ProfileMap[typeof kind][]) = done.list;
            selected[kind] = done.id;
          }
          return {
            profiles,
            selected,
            print: cleanPrint(print),
            textures: ordered(textures),
          };
        }),
    }),
    {
      name: 'clay-slicer-v2',
      version: 2,
      // v1 nozzle profiles stored a line width; v2 stores the extrusion rate it implies at 30 mm/s.
      migrate: (old) => {
        const o = (old ?? {}) as { profiles?: { nozzle?: Record<string, unknown>[] } };
        for (const n of o.profiles?.nozzle ?? []) {
          if (typeof n.lineWidth === 'number' && typeof n.extrusionRate !== 'number') {
            const h = typeof n.layerHeight === 'number' ? n.layerHeight : 1.8;
            n.extrusionRate = Math.round(mm3SToCm3Min(beadArea(n.lineWidth, h) * 30) * 10) / 10;
          }
          delete n.lineWidth;
        }
        return o as never;
      },
      storage: safeJsonStorage(),
      // Built-in profiles come from code so updates reach everyone; only user profiles persist.
      partialize: (s) => ({
        profiles: {
          printer: s.profiles.printer.filter((p) => !p.builtin),
          nozzle: s.profiles.nozzle.filter((p) => !p.builtin),
          clay: s.profiles.clay.filter((p) => !p.builtin),
        },
        selected: s.selected,
        print: s.print,
        textures: s.textures,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        const profiles = freshProfiles();
        for (const kind of PROFILE_KINDS) {
          const list = profiles[kind] as ProfileMap[typeof kind][];
          for (const q of (p.profiles?.[kind] ?? []) as ProfileMap[typeof kind][]) list.push(q);
        }
        // printer profiles saved before Z hop was part of them
        profiles.printer = profiles.printer.map((p) => ({
          ...BUILTIN_PROFILES.printer[0],
          ...p,
        }));
        // clay profiles saved before colours / retraction were part of them
        profiles.clay = profiles.clay.map((c) => ({
          ...BUILTIN_PROFILES.clay[0],
          ...c,
          color: isHexColor(c.color) ? c.color : BUILTIN_PROFILES.clay[0].color,
        }));
        const selected = { ...DEFAULT_SELECTION, ...p.selected };
        for (const kind of PROFILE_KINDS) {
          if (!profiles[kind].some((x) => x.id === selected[kind])) {
            selected[kind] = DEFAULT_SELECTION[kind];
          }
        }
        return {
          ...current,
          profiles,
          selected,
          print: cleanPrint(p.print),
          // old Decal textures become Offset textures with an image pattern
          textures: (p.textures ?? [])
            .map((t) => (isDecal(t) ? decalToOffset(t as unknown as Record<string, unknown>) : t))
            .map((t) => migrateGridTexture({ ...newTexture(t.type), ...t })),
        };
      },
    },
  ),
);
