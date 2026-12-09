import type { TextureLayer } from '../types';

/**
 * Texture groups. The stack is kept as one flat list (saving, undo, copy and paste stay simple);
 * a texture or group inside a group names it in `parent`. The list is in display order: a group
 * comes right before everything inside it (see `ordered`).
 */
export interface TexNode {
  l: TextureLayer;
  /** a group's textures and groups, in order (null for a texture) */
  kids: TexNode[] | null;
}

export const isGroup = (l: Pick<TextureLayer, 'type'>): boolean => l.type === 'group';

const trees = new WeakMap<readonly TextureLayer[], TexNode[]>();

/**
 * The stack as a tree: the top level, each group with its contents. A layer whose group is not
 * before it in the list (or is no group) sits at the top level, so there are never loops.
 */
export function textureTree(layers: readonly TextureLayer[]): TexNode[] {
  const hit = trees.get(layers);
  if (hit) return hit;
  const roots: TexNode[] = [];
  const byId = new Map<string, TexNode>();
  for (const l of layers) {
    const node: TexNode = { l, kids: isGroup(l) ? [] : null };
    const p = l.parent ? byId.get(l.parent) : undefined;
    (p?.kids ?? roots).push(node);
    byId.set(l.id, node);
  }
  trees.set(layers, roots);
  return roots;
}

/** Every texture and group that is switched on, together with all groups around it. */
export function activeLayers(layers: readonly TextureLayer[]): TextureLayer[] {
  const out: TextureLayer[] = [];
  const walk = (nodes: TexNode[]) => {
    for (const n of nodes) {
      if (!n.l.enabled) continue;
      out.push(n.l);
      if (n.kids) walk(n.kids);
    }
  };
  walk(textureTree(layers));
  return out;
}

/**
 * The list in display order (every group followed by its contents, pre-order), with parents
 * that do not exist (or are no group) cleared. Order among siblings is kept.
 */
export function ordered(layers: readonly TextureLayer[]): TextureLayer[] {
  const ids = new Map(layers.map((l) => [l.id, l]));
  // a parent that is missing, not a group, or would make a loop: top level
  const parentOf = (l: TextureLayer): string | undefined => {
    const p = l.parent ? ids.get(l.parent) : undefined;
    if (!p || !isGroup(p)) return undefined;
    const seen = new Set([l.id]);
    for (let q: TextureLayer | undefined = p; q; q = q.parent ? ids.get(q.parent) : undefined) {
      if (seen.has(q.id)) return undefined;
      seen.add(q.id);
    }
    return p.id;
  };
  const kids = new Map<string | undefined, TextureLayer[]>();
  const fixed = layers.map((l) => {
    const p = parentOf(l);
    return p === l.parent ? l : { ...l, parent: p };
  });
  for (const l of fixed) {
    const k = l.parent;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k)!.push(l);
  }
  const out: TextureLayer[] = [];
  const walk = (p: string | undefined) => {
    for (const l of kids.get(p) ?? []) {
      out.push(l);
      if (isGroup(l)) walk(l.id);
    }
  };
  walk(undefined);
  return out.length === layers.length && out.every((l, i) => l === layers[i])
    ? (layers as TextureLayer[])
    : out;
}

/** A group with everything inside it (the group first), in list order. */
export function subtree(layers: readonly TextureLayer[], id: string): TextureLayer[] {
  const inside = new Set([id]);
  const out: TextureLayer[] = [];
  for (const l of layers)
    if (l.id === id || (l.parent && inside.has(l.parent))) {
      inside.add(l.id);
      out.push(l);
    }
  return out;
}

/** A layer in the group `parent` (none: the top of the stack). */
export function withParent(l: TextureLayer, parent: string | undefined): TextureLayer {
  if (l.parent === parent) return l;
  const out = { ...l };
  if (parent) out.parent = parent;
  else delete out.parent;
  return out;
}

/**
 * Move a texture (a group with everything inside it) into `parent` (none: the top), before the
 * sibling `before` (null: at the end of that group). Not into itself.
 */
export function moveSubtree(
  layers: readonly TextureLayer[],
  id: string,
  parent: string | undefined,
  before: string | null,
): TextureLayer[] {
  const sub = subtree(layers, id);
  if (!sub.length) return layers as TextureLayer[];
  const ids = new Set(sub.map((l) => l.id));
  if ((parent && ids.has(parent)) || (before && ids.has(before))) return layers as TextureLayer[];
  const rest = layers.filter((l) => !ids.has(l.id));
  const moved = sub.map((l, i) => (i === 0 ? withParent(l, parent) : l));
  let at = before ? rest.findIndex((l) => l.id === before) : -1;
  if (at < 0) {
    if (parent) {
      const inside = subtree(rest, parent);
      at = inside.length ? rest.indexOf(inside[inside.length - 1]) + 1 : rest.length;
    } else at = rest.length;
  }
  rest.splice(at, 0, ...moved);
  return ordered(rest);
}

/** Move a texture (with its contents) one place up (-1) or down (+1) among its siblings. */
export function stepSubtree(
  layers: readonly TextureLayer[],
  id: string,
  dir: -1 | 1,
): TextureLayer[] {
  const me = layers.find((l) => l.id === id);
  if (!me) return layers as TextureLayer[];
  const sibs = layers.filter((l) => l.parent === me.parent);
  const i = sibs.indexOf(me);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return layers as TextureLayer[];
  const before = dir < 0 ? sibs[j].id : (sibs[j + 1]?.id ?? null);
  return moveSubtree(layers, id, me.parent, before);
}

/** Take the contents out of a group (into the group around it, where the group was) and drop it. */
export function ungroup(layers: readonly TextureLayer[], id: string): TextureLayer[] {
  const g = layers.find((l) => l.id === id);
  if (!g || !isGroup(g)) return layers as TextureLayer[];
  return ordered(
    layers.filter((l) => l.id !== id).map((l) => (l.parent === id ? withParent(l, g.parent) : l)),
  );
}
