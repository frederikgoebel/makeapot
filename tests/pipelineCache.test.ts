import { describe, expect, it } from 'vitest';
import { newTexture } from '../src/domain/print';
import { runPipeline, type PipelineCache } from '../src/core/toolpath/pipeline';
import type { SliceSettings, ToolpathResult } from '../src/core/types';
import { cylinder, testSettings } from './helpers';

const same = (a: ToolpathResult, b: ToolpathResult) => {
  expect(a.count).toBe(b.count);
  expect(Array.from(a.xyz)).toEqual(Array.from(b.xyz));
  expect(Array.from(a.feature)).toEqual(Array.from(b.feature));
  expect(Array.from(a.width)).toEqual(Array.from(b.width));
  expect(a.pauseAt).toBe(b.pauseAt);
  expect(a.warnings).toEqual(b.warnings);
};

describe('pipeline cache', () => {
  const mesh = cylinder(25, 40);
  const wave = (amplitude: number): SliceSettings =>
    testSettings({
      floorLayers: 3,
      pauseAfterFloor: true,
      textures: [{ ...newTexture('wave'), id: 'w', amplitude, count: 7 }],
    });

  it('gives the same toolpath as a fresh slice after texture changes', () => {
    const cache: PipelineCache = {};
    runPipeline(mesh, wave(1), cache);
    for (const amp of [2, 0.5, 3])
      same(runPipeline(mesh, wave(amp), cache), runPipeline(mesh, wave(amp)));
  });

  it('notices changes to the floor, the contours and the mesh', () => {
    const cache: PipelineCache = {};
    runPipeline(mesh, wave(1), cache);
    const lines = { ...wave(1), floorPattern: 'lines' as const };
    same(runPipeline(mesh, lines, cache), runPipeline(mesh, lines));
    const seam = { ...wave(1), seamAngle: 90 };
    same(runPipeline(mesh, seam, cache), runPipeline(mesh, seam));
    const other = cylinder(30, 40);
    same(runPipeline(other, wave(1), cache), runPipeline(other, wave(1)));
  });

  it('does not let warnings pile up in the cached contours', () => {
    const cache: PipelineCache = {};
    const s = { ...wave(1), floorPattern: 'spiral' as const, topCurves: 'follow' as const };
    const a = runPipeline(mesh, s, cache);
    const b = runPipeline(mesh, s, cache);
    expect(b.warnings).toEqual(a.warnings);
  });
});
