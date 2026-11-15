import { beadArea } from '../../core/toolpath/bead';
import { TYPICAL_GCODE } from '../../domain/profiles';
import type {
  BedShape,
  ClayProfile,
  NozzleProfile,
  PrinterProfile,
  ProfileKind,
  ProfileMap,
} from '../../domain/profiles';
import { CLAY_FIELDS, NOZZLE_FIELDS, PRINTER_FIELDS } from './profileFields';

/** What the assistant knows besides the answers so far: the profiles in use right now. */
export interface WizardContext {
  printer: PrinterProfile;
  nozzle: NozzleProfile;
  clay: ClayProfile;
}

export type Draft = Record<string, number | string>;

export interface WizardField {
  key: string;
  label: string;
  kind: 'number' | 'text' | 'color' | 'gcode' | 'choice';
  /** for `choice`: value and label of each option */
  options?: readonly (readonly [string, string])[];
  /** asked only when this holds for the answers so far (e.g. bed width only for square beds) */
  when?: (d: Draft) => boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** where to find the value or how to measure it */
  info: string;
  /**
   * A value worked out from earlier answers (or taken from the profile in use) and what it is
   * based on; used until the field is changed by hand.
   */
  guess: (d: Draft, ctx: WizardContext) => { value: number | string; from: string };
}

export interface WizardStep {
  title: string;
  intro?: string;
  fields: WizardField[];
}

const num = (d: Draft, k: string) => Number(d[k]);
const round = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(3));

/** Number field with the range, step and unit of the profile editor. */
function numeric(
  defs: { key: string; label: string; min: number; max: number; step: number; unit?: string }[],
  key: string,
  info: string,
  guess: WizardField['guess'],
  label?: string,
): WizardField {
  const f = defs.find((x) => x.key === key)!;
  return {
    key,
    label: label ?? f.label,
    kind: 'number',
    min: f.min,
    max: f.max,
    step: f.step,
    unit: f.unit,
    info,
    guess,
  };
}

const fromCurrent =
  <K extends ProfileKind>(kind: K, key: keyof ProfileMap[K]) =>
  (_d: Draft, ctx: WizardContext) => ({
    value: ctx[kind][key] as unknown as number | string,
    from: `your current ${kind} profile (${ctx[kind].name})`,
  });

/** Wet density of clay with this much water (% of wet weight): solids ~2.6 g/cm³, water 1. */
export const wetDensity = (waterPct: number) => {
  const w = waterPct / 100;
  return 1 / (w + (1 - w) / 2.6);
};

/** Extrusion rate (cm³/min) for a bead ~1.17x the nozzle, as the built-in nozzles use. */
export const typicalRate = (diameter: number, layerHeight: number, speed: number) =>
  (beadArea(1.17 * diameter, layerHeight) * speed * 60) / 1000;

const isRect = (d: Draft) => d.bedShape === 'rect';
const isRound = (d: Draft) => d.bedShape !== 'rect';
/** a printer's footprint, the larger side of a rectangular bed */
const footprint = (p: {
  bedShape: string;
  buildDiameter: number;
  buildWidth: number;
  buildDepth: number;
}) => (p.bedShape === 'rect' ? Math.max(p.buildWidth, p.buildDepth) : p.buildDiameter);

/**
 * Start / end G-code: the current printer's when it has the same kind of bed, otherwise the
 * typical G-code for a delta or a cartesian printer.
 */
const gcodeGuess = (which: 'start' | 'end') => (d: Draft, ctx: WizardContext) => {
  const shape = d.bedShape as BedShape;
  if (ctx.printer.bedShape === shape)
    return {
      value: which === 'start' ? ctx.printer.startGcode : ctx.printer.endGcode,
      from: `your current printer profile (${ctx.printer.name}, same kind of bed)`,
    };
  return {
    value: TYPICAL_GCODE[shape][which],
    from:
      shape === 'rect'
        ? 'a typical cartesian printer (Marlin / Klipper): check it against a file your printer prints'
        : 'a typical delta printer: check it against a file your printer prints',
  };
};

const P = PRINTER_FIELDS;
const N = NOZZLE_FIELDS;
const C = CLAY_FIELDS;

export const WIZARD: { [K in ProfileKind]: WizardStep[] } = {
  printer: [
    {
      title: 'Build volume',
      intro: 'The space the printer can print in. The toolpath is checked against it.',
      fields: [
        {
          key: 'bedShape',
          label: 'Bed shape',
          kind: 'choice',
          options: [
            ['round', 'Round (delta)'],
            ['rect', 'Rectangular'],
          ],
          info: 'Delta printers (three arms on vertical towers, like the WASP Delta) have a round bed. Cartesian or gantry printers (the nozzle moves on X and Y rails, or the bed moves) have a rectangular one.',
          guess: fromCurrent('printer', 'bedShape'),
        },
        {
          when: isRound,
          ...numeric(
            P,
            'buildDiameter',
            'Usable diameter of the round print bed. On WASP printers the name gives it in cm (Delta 4070: Ø 40 cm, 2040: Ø 20 cm). Check the data sheet, or measure the bed and leave a few cm margin.',
            fromCurrent('printer', 'buildDiameter'),
          ),
        },
        {
          ...numeric(
            P,
            'buildWidth',
            'How far the nozzle can travel along X while printing: the data sheet calls it the build volume or print area (e.g. 300 × 300 × 400 mm: the first number). Or jog the nozzle from one end to the other and read the positions.',
            (_d, ctx) =>
              ctx.printer.bedShape === 'rect'
                ? {
                    value: ctx.printer.buildWidth,
                    from: `your current printer profile (${ctx.printer.name})`,
                  }
                : { value: 300, from: 'a typical cartesian clay printer' },
          ),
          when: isRect,
        },
        {
          ...numeric(
            P,
            'buildDepth',
            'The same along Y (front to back): the second number of the print area.',
            (d) => ({ value: num(d, 'buildWidth'), from: 'the width (a square bed)' }),
          ),
          when: isRect,
        },
        {
          key: 'origin',
          label: 'Where X0 Y0 is',
          kind: 'choice',
          options: [
            ['corner', 'Front-left corner'],
            ['center', 'Bed centre'],
          ],
          info: 'Home the printer and send G1 X0 Y0 Z50: the nozzle goes to X0 Y0. Most cartesian printers (Marlin, Klipper firmware) have it in the front-left corner; the G-code is then shifted by half the bed so the print sits in the middle.',
          guess: (_d, ctx) =>
            ctx.printer.bedShape === 'rect'
              ? {
                  value: ctx.printer.origin,
                  from: `your current printer profile (${ctx.printer.name})`,
                }
              : { value: 'corner', from: 'what most cartesian printers do' },
          when: isRect,
        },
        numeric(
          P,
          'buildHeight',
          'Tallest print the machine can make (from the bed to the nozzle at its highest point). WASP: roughly the second number in the name, in cm; cartesian printers: the last number of the build volume.',
          (d, ctx) => ({
            value: round(
              (footprint(d as never) * ctx.printer.buildHeight) / footprint(ctx.printer),
              10,
            ),
            from: `the bed, in proportion to your current printer (${ctx.printer.name})`,
          }),
        ),
      ],
    },
    {
      title: 'Clay supply',
      fields: [
        numeric(
          P,
          'tankCm3',
          'How much clay the tank (cartridge) holds. Measure the inside diameter D and the usable length L of the tank in cm: volume = 3.14 × D² / 4 × L. Used only to estimate refills.',
          (d) => ({
            value:
              isRound(d) && num(d, 'buildDiameter') >= 400 && num(d, 'buildHeight') >= 900
                ? 10000
                : 3000,
            from: isRound(d)
              ? 'the size (WASP: 3 l tanks, 10 l on the 40100)'
              : 'a typical clay cartridge (3 l)',
          }),
        ),
        numeric(
          P,
          'eDia',
          'Turns clay volume into E-axis units in the G-code. To calibrate: send G1 E100 slowly, collect the clay, weigh it and divide by the wet density to get the volume V (mm³); then E-axis Ø = √(4 × V / (3.14 × 100)). Start from the value of a machine like yours.',
          fromCurrent('printer', 'eDia'),
        ),
        numeric(
          P,
          'flowFollowsSpeedPct',
          'How much the bead gets fatter when the nozzle moves slower. A screw extruder fed by air pressure (WASP LDM): about 25 %. Air pressure only, no screw: 80 to 100 %. A piston pushed by a motor: 0 %. Only used for the bead width estimate.',
          fromCurrent('printer', 'flowFollowsSpeedPct'),
        ),
      ],
    },
    {
      title: 'Moves',
      fields: [
        numeric(
          P,
          'travelSpeed',
          'Speed of moves without clay. Deltas manage 100 to 150 mm/s; slower is gentler on soft walls.',
          fromCurrent('printer', 'travelSpeed'),
        ),
        numeric(
          P,
          'zHop',
          'How far the nozzle lifts for travel moves so it clears the beads already printed. A few mm is enough; 0 = off.',
          fromCurrent('printer', 'zHop'),
        ),
        numeric(
          P,
          'primeE',
          'Clay pushed out before the first line so the flow has started (E units). Check the purge your machine does in its start G-code.',
          fromCurrent('printer', 'primeE'),
        ),
        numeric(
          P,
          'startDwell',
          'Wait before the first line (ms), for the pressure to build up.',
          fromCurrent('printer', 'startDwell'),
        ),
      ],
    },
    {
      title: 'G-code',
      intro:
        'Commands sent before and after the print. Copy them from a G-code file your printer already prints well (the lines before the first G1 move and after the last one).',
      fields: [
        {
          key: 'startGcode',
          label: 'Start G-code',
          kind: 'gcode',
          info: 'Units, homing, absolute positioning, resetting E. Keep G92 E0 at the end. You can use {bedWidth}, {bedDepth}, {bedDiameter}, {nozzle}, {layerHeight} and {height}: they are filled in at export.',
          guess: gcodeGuess('start'),
        },
        {
          key: 'endGcode',
          label: 'End G-code',
          kind: 'gcode',
          info: 'Lifting off the print, moving away from it and switching the motors off. On a cartesian printer moving the bed forward (Y to the bed depth) makes it easy to take the print off.',
          guess: gcodeGuess('end'),
        },
      ],
    },
  ],
  nozzle: [
    {
      title: 'Nozzle',
      fields: [
        numeric(
          N,
          'diameter',
          'The opening at the tip. It is usually printed or engraved on the nozzle; otherwise measure it with the inside jaws of a caliper, or find the drill bit that just fits.',
          fromCurrent('nozzle', 'diameter'),
        ),
        numeric(
          N,
          'layerHeight',
          'Height of every layer. For clay 40 to 60 % of the nozzle opening works well: lower = finer surface and better bond, but more layers.',
          (d) => ({
            value: round(num(d, 'diameter') * 0.6, 0.05),
            from: '60 % of the nozzle opening',
          }),
        ),
      ],
    },
    {
      title: 'Extrusion rate',
      intro:
        'How much clay comes out per minute. The line width is calculated from it, the speed and the layer height.',
      fields: [
        numeric(
          N,
          'extrusionRate',
          'Measure it: start the extruder at your usual settings and let it run into a cup for exactly 60 s, weigh the clay (g) and divide by the wet density (about 1.9 g/cm³): that is cm³/min. Repeat once and take the average.',
          (d, ctx) => ({
            value: round(
              typicalRate(num(d, 'diameter'), num(d, 'layerHeight'), ctx.clay.printSpeed),
              0.1,
            ),
            from: `a line about 1.2x the nozzle at ${ctx.clay.printSpeed} mm/s (your clay's print speed)`,
          }),
        ),
      ],
    },
  ],
  clay: [
    {
      title: 'Clay body',
      intro: 'From the clay data sheet, or measured once.',
      fields: [
        {
          key: 'color',
          label: 'Colour',
          kind: 'color',
          info: 'Only for the screen: the colour of the model and the print preview.',
          guess: fromCurrent('clay', 'color'),
        },
        numeric(
          C,
          'waterPct',
          'Water as a share of the wet weight. Weigh a lump wet, dry it completely (oven at ~110 °C or a few days) and weigh it again: (wet − dry) / wet. Printable clay is usually 18 to 25 %. This is the weight lost by drying and firing.',
          fromCurrent('clay', 'waterPct'),
          'Water content (weight loss)',
        ),
        numeric(
          C,
          'density',
          'Weight of 1 cm³ of the wet clay. Weigh a piece, then push it under water in a measuring cup: weight / displaced volume. Used for the weight estimates.',
          (d) => ({
            value: round(wetDensity(num(d, 'waterPct')), 0.05),
            from: 'the water content (clay solids ~2.6 g/cm³)',
          }),
        ),
        numeric(
          C,
          'shrinkagePct',
          'Total shrinkage from wet to fired, on the data sheet (“total shrinkage”). Or draw a 100 mm line on a wet slab, fire it, and measure: 100 − the new length. The model is scaled up to make up for it.',
          fromCurrent('clay', 'shrinkagePct'),
        ),
      ],
    },
    {
      title: 'Printing',
      intro: 'How this clay behaves in the printer. Fine-tune them after a test print.',
      fields: [
        numeric(
          C,
          'printSpeed',
          'Nozzle speed while printing. 25 to 45 mm/s is common for clay; softer clay and finer nozzles go slower.',
          fromCurrent('clay', 'printSpeed'),
        ),
        numeric(
          C,
          'flow',
          'Correction on the nozzle’s extrusion rate for this clay: above 100 % if it comes out thinner than calculated (stiff clay), below if thicker.',
          () => ({ value: 100, from: 'no correction' }),
        ),
        numeric(
          C,
          'overhangMax',
          'How far the wall may lean out before it sags. Print a cone that leans out more and more and see where it slumps. Wetter clay holds less.',
          (d) => ({
            value: Math.round(Math.max(20, Math.min(55, 40 - (num(d, 'waterPct') - 20) * 2))),
            from: 'the water content (wetter clay holds less)',
          }),
        ),
        numeric(
          C,
          'minLayerTime',
          'Slows small layers down so the clay below can firm up. 0 = off; 10 to 30 s helps narrow tops.',
          () => ({ value: 0, from: 'off' }),
        ),
        numeric(
          C,
          'retractDistance',
          'Clay pulled back before travel moves so it does not ooze. Softer clay needs more; 0 = off.',
          (d) => ({
            value: num(d, 'waterPct') >= 22 ? 4 : num(d, 'waterPct') <= 18 ? 2 : 3,
            from: 'the water content (softer clay oozes more)',
          }),
        ),
        numeric(
          C,
          'retractSpeed',
          'How fast the clay is pulled back and pushed forward again.',
          fromCurrent('clay', 'retractSpeed'),
        ),
      ],
    },
  ],
};

/** The name proposed on the last step. */
export function guessName(kind: ProfileKind, d: Draft): string {
  if (kind === 'nozzle') return `${num(d, 'diameter')} mm`;
  if (kind === 'printer')
    return isRect(d)
      ? `Clay printer ${num(d, 'buildWidth')} × ${num(d, 'buildDepth')} × ${num(d, 'buildHeight')}`
      : `Clay printer Ø${num(d, 'buildDiameter')} × ${num(d, 'buildHeight')}`;
  return `Clay ${Number(d.waterPct)} % water`;
}

/**
 * The values of every field in order: a field changed by hand keeps its value, the others take
 * their estimate (worked out from the values before them).
 */
export function resolveDraft(
  kind: ProfileKind,
  manual: Draft,
  ctx: WizardContext,
): { values: Draft; from: Record<string, string> } {
  const values: Draft = {};
  const from: Record<string, string> = {};
  for (const step of WIZARD[kind])
    for (const f of step.fields) {
      if (f.key in manual) values[f.key] = manual[f.key];
      else {
        const g = f.guess(values, ctx);
        values[f.key] = g.value;
        from[f.key] = g.from;
      }
    }
  values.name = 'name' in manual ? manual.name : guessName(kind, values);
  return { values, from };
}
