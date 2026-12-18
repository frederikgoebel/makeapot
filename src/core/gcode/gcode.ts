import { beadArea, mm3SToCm3Min, nominalArea, nominalWidth } from '../toolpath/bead';
import {
  FEATURE_FLOOR,
  FEATURE_INFILL,
  FEATURE_TOP,
  FEATURE_TRAVEL,
  FEATURE_WALL,
  FEATURE_WIPE,
  FEATURE_GAP,
  type SliceSettings,
  type ToolpathResult,
} from '../types';

function fill(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

const fmt = (v: number) => (Math.round(v * 1000) / 1000).toString();

const FEATURE_NAME: Record<number, string> = {
  [FEATURE_TRAVEL]: 'TRAVEL',
  [FEATURE_FLOOR]: 'FLOOR',
  [FEATURE_WALL]: 'WALL',
  [FEATURE_TOP]: 'TOP',
  [FEATURE_INFILL]: 'FILL',
  [FEATURE_WIPE]: 'SEAM-BLEND',
  [FEATURE_GAP]: 'CUTOUT',
};

/**
 * Marlin/RepRap-style G-code. Clay is pushed by the E axis (absolute extrusion);
 * E per mm = programmed bead volume per mm / area of an imaginary filament of diameter eDia.
 * Retraction before longer travel moves (after a seam blend: once the nozzle has risen).
 */
export function buildGcode(r: ToolpathResult, s: SliceSettings, name = 'model'): string {
  const filamentArea = Math.PI * (s.eDia / 2) ** 2;
  const ePerMm = nominalArea(s) / filamentArea;
  const st = r.stats;
  const vars = {
    nozzle: s.nozzle,
    lineWidth: fmt(nominalWidth(s)),
    layerHeight: s.layerHeight,
    bedDiameter: s.buildDiameter,
    bedWidth: s.bedShape === 'rect' ? s.buildWidth : s.buildDiameter,
    bedDepth: s.bedShape === 'rect' ? s.buildDepth : s.buildDiameter,
    height: fmt(st.heightMm),
  };

  const out: string[] = [
    '; Makeapot G-code',
    `; model: ${name}`,
    `; mode: ${s.mode}, nozzle ${s.nozzle} mm, layer ${s.layerHeight} mm, calculated line width ${nominalWidth(s).toFixed(2)} mm`,
    `; speed ${s.printSpeed} mm/s, extrusion ${mm3SToCm3Min(s.extrusionRate).toFixed(1)} cm3/min, E-diameter ${s.eDia} mm (calibrate!)`,
    `; path ${(st.lengthMm / 1000).toFixed(2)} m, est. time ${Math.round(st.timeS / 60)} min`,
    `; clay ${st.volumeCm3.toFixed(0)} cm3 (~${(st.wetG / 1000).toFixed(2)} kg wet)`,
    `; height ${fmt(st.heightMm)} mm, layers ${st.layers}`,
    s.originCorner
      ? `; bed ${s.buildWidth} x ${s.buildDepth} mm, X0 Y0 in the corner: the print is centred at X${fmt(s.buildWidth / 2)} Y${fmt(s.buildDepth / 2)}`
      : `; bed ${s.bedShape === 'rect' ? `${s.buildWidth} x ${s.buildDepth} mm` : `diameter ${s.buildDiameter} mm`}, X0 Y0 = bed centre`,
    '; UNTESTED ON HARDWARE: do a dry run without clay before printing.',
    fill(s.startGcode, vars),
  ];

  const { xyz } = r;
  // the path has the bed centre at 0,0; printers with X0 Y0 in the corner get it shifted
  const ox = s.originCorner ? s.buildWidth / 2 : 0;
  const oy = s.originCorner ? s.buildDepth / 2 : 0;
  const X = (v: number) => fmt(v + ox);
  const Y = (v: number) => fmt(v + oy);
  const travelF = Math.round(s.travelSpeed * 60);
  const z0 = xyz[2];
  out.push(`G1 Z${fmt(z0 + 5)} F${travelF} ; clear`);
  out.push(`G0 X${X(xyz[0])} Y${Y(xyz[1])} F${travelF}`);
  out.push(`G1 Z${fmt(z0)} F1500`);
  let e = 0;
  out.push('G92 E0');
  if (s.primeE > 0) {
    e += s.primeE;
    out.push(`G1 E${fmt(e)} F300 ; prime`);
  }
  if (s.startDwell > 0) out.push(`G4 P${Math.round(s.startDwell)} ; wait for flow`);

  const nw = nominalWidth(s);
  let lastF = -1;
  let lastFeature = -1;
  let retracted = false;
  const R = s.retractDistance;
  const retractF = Math.round(s.retractSpeed * 60);
  for (let i = 1; i < r.count; i++) {
    if (i === r.pauseAt && s.pauseSeconds > 0) {
      const zPrev = xyz[3 * i - 1];
      const zUp = Math.min(s.buildHeight, zPrev + s.pauseLift);
      const liftF = Math.round(Math.max(1, s.pauseLiftSpeed ?? 25) * 60);
      // back down fast to just above the print, the last few mm slowly
      const near = Math.min(zUp, zPrev + 5);
      out.push(`; pause after floor: ${fmt(s.pauseSeconds)} s`);
      out.push(`G1 Z${fmt(zUp)} F${liftF}`);
      out.push(`G4 P${Math.round(s.pauseSeconds * 1000)}`);
      if (near < zUp) out.push(`G1 Z${fmt(near)} F${liftF}`);
      out.push(`G1 Z${fmt(zPrev)} F600`);
      lastF = -1;
    }
    const f = r.feature[i];
    const away = (g: number) => g === FEATURE_TRAVEL || g === FEATURE_GAP;
    if (R > 0 && away(f) && !away(r.feature[i - 1]) && !retracted) {
      // pull the clay back before a travel move or across a cutout (short hops are not worth it)
      let len = 0;
      for (let j = i; j < r.count && away(r.feature[j]); j++)
        len += Math.hypot(
          xyz[3 * j] - xyz[3 * j - 3],
          xyz[3 * j + 1] - xyz[3 * j - 2],
          xyz[3 * j + 2] - xyz[3 * j - 1],
        );
      if (len >= 3) {
        e -= R;
        out.push(`G1 E${e.toFixed(4)} F${retractF} ; retract`);
        retracted = true;
        lastF = -1;
      }
    }
    if (retracted && !away(f)) {
      e += R;
      out.push(`G1 E${e.toFixed(4)} F${retractF} ; unretract`);
      retracted = false;
      lastF = -1;
    }
    if (f !== lastFeature) {
      out.push(`;TYPE:${FEATURE_NAME[f] ?? 'WALL'}`);
      lastFeature = f;
    }
    const x = xyz[3 * i];
    const y = xyz[3 * i + 1];
    const z = xyz[3 * i + 2];
    const F = Math.round(r.speed[i] * 60);
    const fPart = Math.abs(F - lastF) > F * 0.01 ? ` F${F}` : '';
    if (fPart) lastF = F;
    if (f === FEATURE_TRAVEL) {
      out.push(`G0 X${X(x)} Y${Y(y)} Z${fmt(z)}${fPart}`);
    } else if (f === FEATURE_WIPE || f === FEATURE_GAP) {
      // seam blend: over the start of the loop again, rising, without pushing clay
      out.push(`G1 X${X(x)} Y${Y(y)} Z${fmt(z)}${fPart}`);
    } else {
      const len = Math.hypot(x - xyz[3 * i - 3], y - xyz[3 * i - 2], z - xyz[3 * i - 1]);
      // thinner or thicker layers (follow the top) carry less or more clay per mm
      const flow = beadArea(nw, r.thick[i]) / beadArea(nw, s.layerHeight);
      e += len * ePerMm * flow * (r.flow?.[i] ?? 1);
      out.push(`G1 X${X(x)} Y${Y(y)} Z${fmt(z)} E${e.toFixed(4)}${fPart}`);
    }
    if (r.dwell[i] > 0) {
      // stand still and keep pushing clay: extrude the volume the nominal flow delivers in that time
      e += (s.extrusionRate * r.dwell[i]) / filamentArea;
      const eFeed = Math.round((s.extrusionRate / filamentArea) * 60);
      if (r.lift[i] > 0) {
        // rise slowly while extruding so the blob is not squashed, then come back down
        const up = Math.min(s.buildHeight, z + r.lift[i]);
        const zF = Math.max(1, Math.round(((up - z) / r.dwell[i]) * 60));
        out.push(`G1 Z${fmt(up)} E${e.toFixed(4)} F${zF} ; blob ${fmt(r.dwell[i])} s, rising`);
        out.push(`G1 Z${fmt(z)} F1500`);
      } else out.push(`G1 E${e.toFixed(4)} F${eFeed} ; blob ${fmt(r.dwell[i])} s`);
      lastF = -1;
    }
  }
  out.push(fill(s.endGcode, vars));
  return out.join('\n') + '\n';
}
