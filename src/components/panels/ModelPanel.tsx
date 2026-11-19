import { PRINT_FIELDS as F } from '../../domain/printLabels';
import { useModelStore } from '../../store/modelStore';
import { useSettingsStore } from '../../store/settingsStore';
import { REDUCE_HINTS } from '../../domain/textureFields';
import { Section, Toggle } from '../ui/controls';
import styles from './panels.module.css';
import { Slider } from '../ui/Slider';

export function ModelPanel() {
  const drawn = useModelStore((s) => s.source === 'design');
  const print = useSettingsStore((s) => s.print);
  const setPrint = useSettingsStore((s) => s.setPrint);
  const setScale = useSettingsStore((s) => s.setScale);
  const solid = print.mode === 'normal';
  return (
    <Section title="Model" defaultOpen>
      <Slider
        label={F.scalePct.label}
        value={print.scalePct}
        min={10}
        max={400}
        step={1}
        unit="%"
        hint="Fired (final) size relative to the STL. Shrinkage compensation is added on top."
        onChange={setScale}
      />
      <Toggle
        label="Scale textures with the model"
        title="Changing the scale also scales the textures: their depth, wavelength, feature sizes, and where and how big decals and pictures are, so the model keeps its look. Off: textures keep their sizes in mm."
        checked={print.scaleTextures}
        onChange={(scaleTextures) => setPrint({ scaleTextures })}
      />
      {!drawn && (
        <>
          <Slider
            label={F.rotX.label}
            value={print.rotX}
            min={-180}
            max={180}
            step={1}
            unit="°"
            hint="Turns the model around the X axis before printing, in degrees."
            onChange={(rotX) => setPrint({ rotX })}
          />
          <Slider
            label={F.rotY.label}
            value={print.rotY}
            min={-180}
            max={180}
            step={1}
            unit="°"
            hint="Turns the model around the Y axis before printing, in degrees."
            onChange={(rotY) => setPrint({ rotY })}
          />
          <Slider
            label={F.rotZ.label}
            value={print.rotZ}
            min={-180}
            max={180}
            step={1}
            unit="°"
            hint="Turns the model around the vertical axis, in degrees. Changes where the start (seam) of each layer sits relative to the model."
            onChange={(rotZ) => setPrint({ rotZ })}
          />
        </>
      )}
      <div className={styles.divider} />
      <Toggle
        label={F.ohReduce.label}
        checked={print.ohReduce}
        onChange={(ohReduce) => setPrint({ ohReduce })}
      />
      <p className={styles.hint}>
        Smooths the model where it leans out further than the clay can hold, layer by layer, before
        the textures are added. To reduce overhangs the textures make, add the “Reduce overhangs”
        texture.
        {solid && ' Not in Standard layers mode.'}
      </p>
      {print.ohReduce && (
        <>
          <Slider
            label={F.ohAngle.label}
            value={print.ohAngle}
            min={0}
            max={75}
            step={1}
            unit="°"
            hint={REDUCE_HINTS.angle}
            onChange={(ohAngle) => setPrint({ ohAngle })}
          />
          <Slider
            label="Strength"
            value={print.ohStrength}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint={REDUCE_HINTS.strength}
            onChange={(ohStrength) => setPrint({ ohStrength })}
          />
          <Slider
            label="Smoothing"
            value={print.ohSmooth}
            min={0}
            max={100}
            step={1}
            unit="mm"
            hint={REDUCE_HINTS.smooth}
            onChange={(ohSmooth) => setPrint({ ohSmooth })}
          />
          <Toggle
            label="Also inwards"
            title={REDUCE_HINTS.inward}
            checked={print.ohInward}
            onChange={(ohInward) => setPrint({ ohInward })}
          />
        </>
      )}
    </Section>
  );
}
