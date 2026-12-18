import { useSettingsStore } from '../../store/settingsStore';
import {
  FLOOR_PATTERNS,
  INFILL_PATTERNS,
  MODES,
  PRINT_FIELDS as F,
  TOP_CURVES,
} from '../../domain/printLabels';
import { SelectField, Section, Toggle } from '../ui/controls';
import { Slider } from '../ui/Slider';

export function PrintPanel() {
  const print = useSettingsStore((s) => s.print);
  const setPrint = useSettingsStore((s) => s.setPrint);
  return (
    <>
      <Section title="Print" defaultOpen>
        <SelectField
          label={F.mode.label}
          value={print.mode}
          options={MODES}
          onChange={(mode) => setPrint({ mode })}
        />
        <Slider
          label={F.seamAngle.label}
          value={print.seamAngle}
          min={0}
          max={359}
          step={1}
          unit="°"
          hint="Where each revolution begins (hides the seam)"
          onChange={(seamAngle) => setPrint({ seamAngle })}
        />
        <Slider
          label={F.segLen.label}
          value={print.segLen}
          min={0.2}
          max={5}
          step={0.1}
          unit="mm"
          hint="Distance between the points of the printed path. Smaller = smoother curves, sharper texture detail and corners, but a larger G-code file. Textures and curvature masks are sampled at these points."
          onChange={(segLen) => setPrint({ segLen })}
        />
        <Toggle
          label={F.gapHop.label}
          title="Across a Cutouts texture's holes the nozzle keeps following the wall without clay (pulling the clay back first if retraction is set). On: it does so raised by the Z hop."
          checked={print.gapHop}
          onChange={(gapHop) => setPrint({ gapHop })}
        />
      </Section>
      {print.mode === 'normal' && (
        <>
          <Section title="Walls" defaultOpen>
            <Slider
              label={F.wallCount.label}
              value={print.wallCount}
              min={0}
              max={5}
              step={1}
              hint="Concentric wall loops around every outline. The outer one carries the textures. 0 = no walls, only infill (textures then have nothing to act on; needs infill above 0). Loops that would collapse (thin walls) are left out."
              onChange={(wallCount) => setPrint({ wallCount })}
            />
            <Slider
              label={F.seamBlend.label}
              value={print.seamBlend}
              min={0}
              max={60}
              step={1}
              unit={F.seamBlend.unit}
              hint="After each closed loop the nozzle goes over the start of the loop again for this distance without pushing clay, rising as it goes, so the end blends into the start. The clay is pulled back (retraction) only after that, when the nozzle is up, so it does not tear the bead. 0 = off."
              onChange={(seamBlend) => setPrint({ seamBlend })}
            />
            {print.seamBlend > 0 && (
              <Slider
                label={F.seamBlendLift.label}
                value={print.seamBlendLift}
                min={0}
                max={10}
                step={0.1}
                unit={F.seamBlendLift.unit}
                hint="How far the nozzle rises over the seam blend (evenly, from the layer up)."
                onChange={(seamBlendLift) => setPrint({ seamBlendLift })}
              />
            )}
          </Section>
          <Section title="Infill" defaultOpen>
            <Slider
              label={F.infillDensity.label}
              value={print.infillDensity}
              min={0}
              max={100}
              step={1}
              unit={F.infillDensity.unit}
              hint="Lines inside the walls, as a share of the area (0 = hollow). Left out on layers where the wall is open (open top curves)."
              onChange={(infillDensity) => setPrint({ infillDensity })}
            />
            {print.infillDensity > 0 && (
              <>
                <SelectField
                  label={F.infillPattern.label}
                  value={print.infillPattern}
                  options={INFILL_PATTERNS}
                  onChange={(infillPattern) => setPrint({ infillPattern })}
                />
                {print.infillPattern !== 'zigzag' && (
                  <Slider
                    label={F.infillAngle.label}
                    value={print.infillAngle}
                    min={0}
                    max={179}
                    step={1}
                    unit={F.infillAngle.unit}
                    hint="Direction of the infill lines, in degrees. Lines and grid turn by 90° every layer from this start."
                    onChange={(infillAngle) => setPrint({ infillAngle })}
                  />
                )}
                {print.infillPattern === 'zigzag' && (
                  <Slider
                    label={F.infillZigzagWidth.label}
                    value={print.infillZigzagWidth}
                    min={2}
                    max={60}
                    step={0.5}
                    unit={F.infillZigzagWidth.unit}
                    hint="Zigzag infill: a second wall this far inside the walls, and one continuous zigzag between the walls and it, all the way round without stopping. The density sets how close the zigzag's points are. Inside the second wall stays hollow. Layers with a solid top area, or too thin for the second wall, get lines."
                    onChange={(infillZigzagWidth) => setPrint({ infillZigzagWidth })}
                  />
                )}
              </>
            )}
          </Section>
        </>
      )}
      <Section title="Floor">
        <Slider
          label={F.floorLayers.label}
          value={print.floorLayers}
          min={0}
          max={10}
          hint="0 = no floor (open bottom, the wall starts on the bed)"
          step={1}
          onChange={(floorLayers) => setPrint({ floorLayers })}
        />
        {print.floorLayers > 0 && (
          <SelectField
            label={F.floorPattern.label}
            value={print.floorPattern}
            options={FLOOR_PATTERNS}
            onChange={(floorPattern) => setPrint({ floorPattern })}
          />
        )}
        {print.floorLayers > 0 && print.floorPattern !== 'spiral' && (
          <Slider
            label={F.floorAngle.label}
            value={print.floorAngle}
            min={0}
            max={90}
            step={5}
            unit="°"
            hint="Direction of the floor lines, in degrees."
            onChange={(floorAngle) => setPrint({ floorAngle })}
          />
        )}
        <Slider
          label={F.floorSpacingPct.label}
          value={print.floorSpacingPct}
          min={50}
          max={200}
          step={1}
          unit={F.floorSpacingPct.unit}
          hint="Distance between neighbouring floor lines as a share of the line width. Under 100 % the lines overlap and the floor is tight; above it leaves gaps."
          onChange={(floorSpacingPct) => setPrint({ floorSpacingPct })}
        />
        {print.floorLayers > 0 && (
          <Toggle
            label={F.floorBelow.label}
            checked={print.floorBelow}
            onChange={(floorBelow) => setPrint({ floorBelow })}
          />
        )}
        {print.floorLayers > 0 && (
          <Toggle
            label={F.pauseAfterFloor.label}
            checked={print.pauseAfterFloor}
            onChange={(pauseAfterFloor) => setPrint({ pauseAfterFloor })}
          />
        )}
        {print.floorLayers > 0 && print.pauseAfterFloor && (
          <>
            <Slider
              label={F.pauseSeconds.label}
              value={print.pauseSeconds}
              min={1}
              max={300}
              step={1}
              unit="s"
              hint="How long the printer waits after the floor, so you can add something or let the floor firm up."
              onChange={(pauseSeconds) => setPrint({ pauseSeconds })}
            />
            <Slider
              label={F.pauseLift.label}
              value={print.pauseLift}
              min={0}
              max={800}
              step={10}
              unit="mm"
              hint="The nozzle moves up this far (limited by the build height), waits, and comes back"
              onChange={(pauseLift) => setPrint({ pauseLift })}
            />
            <Slider
              label={F.pauseLiftSpeed.label}
              value={print.pauseLiftSpeed}
              min={5}
              max={200}
              step={5}
              unit="mm/s"
              hint="How fast the nozzle moves up for the pause and back. The last 5 mm down to the print are always slow."
              onChange={(pauseLiftSpeed) => setPrint({ pauseLiftSpeed })}
            />
          </>
        )}
      </Section>
      <Section title="Top layers">
        <Toggle
          label={F.topFinish.label}
          checked={print.topFinish}
          onChange={(topFinish) => setPrint({ topFinish })}
        />
        <SelectField
          label={F.topCurves.label}
          value={print.topCurves}
          options={TOP_CURVES}
          onChange={(topCurves) => setPrint({ topCurves })}
        />
        {print.topCurves !== 'closed' && (
          <Slider
            label={F.topAngle.label}
            value={print.topAngle}
            min={5}
            max={80}
            step={1}
            unit={F.topAngle.unit}
            hint="Surfaces tilted up to this much from flat count as the top (the opening). With open lines they are not printed; with follow the top the layers are stretched to end flush with them."
            onChange={(topAngle) => setPrint({ topAngle })}
          />
        )}
        {print.mode === 'normal' && print.topCurves !== 'open' && (
          <>
            <Slider
              label={F.topLayers.label}
              value={print.topLayers}
              min={0}
              max={10}
              step={1}
              hint="Closes every top of the model with solid layers, like the floor closes the bottom: the very top, steps and shoulders, the tops of separate parts. Wherever a layer is not covered by the next layers, it is filled with the pattern below inside the walls (holes stay open); the rest gets the infill. 0 = no solid tops."
              onChange={(topLayers) => setPrint({ topLayers })}
            />
            {print.topLayers > 0 && (
              <>
                <SelectField
                  label={F.topPattern.label}
                  value={print.topPattern}
                  options={FLOOR_PATTERNS}
                  onChange={(topPattern) => setPrint({ topPattern })}
                />
                {print.topPattern !== 'spiral' && (
                  <Slider
                    label={F.topLineAngle.label}
                    value={print.topLineAngle}
                    min={0}
                    max={90}
                    step={5}
                    unit="°"
                    hint="Direction of the top lines, in degrees. Lines turn by 90° every layer."
                    onChange={(topLineAngle) => setPrint({ topLineAngle })}
                  />
                )}
                <Slider
                  label={F.topSpacingPct.label}
                  value={print.topSpacingPct}
                  min={50}
                  max={200}
                  step={1}
                  unit={F.topSpacingPct.unit}
                  hint="Distance between neighbouring top lines as a share of the line width. Under 100 % the lines overlap and the top is tight; above it leaves gaps."
                  onChange={(topSpacingPct) => setPrint({ topSpacingPct })}
                />
                <Toggle
                  label={F.topAbove.label}
                  checked={print.topAbove}
                  onChange={(topAbove) => setPrint({ topAbove })}
                />
              </>
            )}
          </>
        )}
      </Section>
    </>
  );
}
