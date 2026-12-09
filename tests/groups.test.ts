import { beforeEach, describe, expect, it } from 'vitest';
import { radialOffset, type TexCtx } from '../src/core/textures/textures';
import { moveSubtree, ordered, textureTree, ungroup } from '../src/core/textures/tree';
import { createMask } from '../src/core/textures/mask';
import type { TextureLayer } from '../src/core/types';
import { newTexture } from '../src/domain/print';
import { useSettingsStore } from '../src/store/settingsStore';

const ctx: TexCtx = {
  z: 50,
  H: 100,
  t: 0.125,
  arc: 0,
  zStart: 0,
  fadeIn: 0,
  lh: 2,
  u: 0.5,
  v: 0.5,
  ang: 0,
  rad: 30,
};
/** a texture that pushes out by `a` everywhere (an Offset with the "everywhere" pattern) */
const flat = (a: number, o: Partial<TextureLayer> = {}): TextureLayer => ({
  ...newTexture('offset'),
  amplitude: a,
  pattern: { ...newTexture('offset').pattern!, kind: 'everywhere' },
  ...o,
});
const group = (o: Partial<TextureLayer> = {}): TextureLayer => ({ ...newTexture('group'), ...o });
describe('texture groups', () => {
  it('blends a group like one layer: its contents first, then its own blend and mask', () => {
    const g = group({ blend: 'replace' });
    const layers = [flat(5), g, flat(1, { parent: g.id }), flat(2, { parent: g.id })];
    // the group's stack is 1 + 2 = 3, and it replaces the 5 above it
    expect(radialOffset(layers, ctx)).toBeCloseTo(3);
    // half masked: halfway between 5 and 3
    const half = [flat(5), { ...g, mask: createMask(128) }, ...layers.slice(2)];
    expect(radialOffset(half, ctx)).toBeCloseTo(5 + (3 - 5) * (128 / 255), 3);
  });

  it('lets the layers inside a group act on each other only', () => {
    const g = group();
    // "replace" inside the group replaces only what is inside it
    const layers = [
      flat(5),
      g,
      flat(1, { parent: g.id }),
      flat(2, { parent: g.id, blend: 'replace' }),
    ];
    expect(radialOffset(layers, ctx)).toBeCloseTo(7);
  });

  it('nests groups, and a switched off group switches off its contents', () => {
    const outer = group();
    const inner = group({ parent: outer.id, blend: 'max' });
    const layers = [outer, flat(1, { parent: outer.id }), inner, flat(4, { parent: inner.id })];
    expect(radialOffset(layers, ctx)).toBeCloseTo(4); // max(1, 4)
    expect(radialOffset([{ ...outer, enabled: false }, ...layers.slice(1)], ctx)).toBe(0);
    expect(radialOffset([layers[0], layers[1], { ...inner, enabled: false }, layers[3]], ctx)).toBe(
      1,
    );
  });

  it('keeps groups before their contents and never makes loops', () => {
    const g = group();
    const a = flat(1, { parent: g.id });
    // the child comes first in the list: put right after its group
    expect(ordered([a, g]).map((l) => l.id)).toEqual([g.id, a.id]);
    // a group inside itself (through another): back to the top
    const h = group({ parent: g.id });
    const loop = [{ ...g, parent: h.id }, h];
    expect(textureTree(ordered(loop)).length).toBeGreaterThan(0);
    // moving a group into its own contents does nothing
    const list = ordered([g, h]);
    expect(moveSubtree(list, g.id, h.id, null)).toBe(list);
  });

  it('ungroups in place', () => {
    const g = group();
    const a = flat(1, { parent: g.id });
    const b = flat(2);
    const out = ungroup([g, a, b], g.id);
    expect(out.map((l) => [l.id, l.parent])).toEqual([
      [a.id, undefined],
      [b.id, undefined],
    ]);
  });

  describe('in the store', () => {
    beforeEach(() => useSettingsStore.getState().resetPrint());
    it('adds into groups, moves groups with their contents and removes them together', () => {
      const st = useSettingsStore.getState();
      const g = st.addTexture('group');
      const a = st.addTexture('wave', g);
      const b = st.addTexture('ribs');
      const c = st.addTexture('fuzzy', g);
      const ids = () => useSettingsStore.getState().textures.map((t) => t.id);
      expect(ids()).toEqual([g, a, c, b]);
      useSettingsStore.getState().moveTexture(g, 1); // below b, contents along
      expect(ids()).toEqual([b, g, a, c]);
      useSettingsStore.getState().moveTextureInto(b, g, c); // into the group, before c
      expect(ids()).toEqual([g, a, b, c]);
      useSettingsStore.getState().removeTexture(g);
      expect(ids()).toEqual([]);
    });
  });
});
