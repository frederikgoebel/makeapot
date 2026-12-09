import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readProject, writeProject } from '../src/domain/project';
import { BUILTIN_PROFILES } from '../src/domain/profiles';
import { DEFAULT_PRINT, newTexture } from '../src/domain/print';
import { useSettingsStore } from '../src/store/settingsStore';

/** A project file as saved when the Decal texture still existed. */
function oldProjectWithDecal(history?: string): Uint8Array {
  const decal = {
    ...newTexture('ribs'),
    id: 'd1',
    type: 'decal',
    amplitude: -2.5,
    blend: 'max',
    angle: 30,
    zc: 45,
    width: 50,
    hgt: 25,
    rot: 10,
    invert: true,
    blur: 12,
    repeat: 'count',
    repeatCount: 3,
  };
  const json = {
    format: 'clay-slicer-project',
    version: 1,
    name: 'old',
    profiles: {
      printer: BUILTIN_PROFILES.printer[0],
      nozzle: BUILTIN_PROFILES.nozzle[0],
      clay: BUILTIN_PROFILES.clay[0],
    },
    print: DEFAULT_PRINT,
    textures: [newTexture('wave'), decal],
  };
  const pic = new Uint8Array([2, 0, 1, 0, 10, 200]);
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify(json)),
    'decals/d1.bin': pic,
  };
  if (history) files['history.json'] = strToU8(history);
  return zipSync(files);
}

describe('old Decal textures', () => {
  it('open as Offset textures with an image pattern, same placement and picture', () => {
    const p = readProject(oldProjectWithDecal());
    const t = p.textures[1];
    expect(t.type).toBe('offset');
    expect(t.id).toBe('d1');
    expect([t.amplitude, t.blend]).toEqual([-2.5, 'max']);
    expect(t.pattern?.kind).toBe('image');
    expect(t.pattern?.invert).toBe(true);
    expect(t.pattern?.place).toMatchObject({
      angle: 30,
      zc: 45,
      width: 50,
      hgt: 25,
      rot: 10,
      blur: 12,
      repeat: 'count',
      repeatCount: 3,
    });
    expect('angle' in t || 'invert' in t || 'zc' in t).toBe(false);
    expect(p.images['d1~pat']?.data).toEqual(new Uint8Array([10, 200]));
    expect(p.images.d1).toBeUndefined();
    // saved again: the picture goes with the Offset pattern
    const files = unzipSync(writeProject(p));
    expect(files['patimages/d1.bin']).toBeDefined();
    expect(files['decals/d1.bin']).toBeUndefined();
    expect(strFromU8(files['project.json'])).not.toContain('"decal"');
  });

  it('drop an undo history that has decal steps', () => {
    const h = JSON.stringify({ entries: [{ changes: [['texture.d1.type', 'decal']] }] });
    expect(readProject(oldProjectWithDecal(h)).history).toBeUndefined();
  });

  it('in the stored settings become Offset textures too', () => {
    const merge = useSettingsStore.persist.getOptions().merge!;
    const st = merge(
      { textures: [{ ...newTexture('wave'), id: 'x', type: 'decal', zc: 12, invert: false }] },
      useSettingsStore.getState(),
    ) as ReturnType<typeof useSettingsStore.getState>;
    expect(st.textures[0].type).toBe('offset');
    expect(st.textures[0].pattern?.place?.zc).toBe(12);
  });
});
