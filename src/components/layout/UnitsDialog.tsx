import { useState } from 'react';
import { confirmScale, confirmUnits } from '../../actions/modelActions';
import { fitsPrinter } from '../../core/io/units';
import { activeProfile, useSettingsStore } from '../../store/settingsStore';
import { useUnitsStore, type PendingStl } from '../../store/unitsStore';
import { Modal } from '../ui/Modal';
import { Slider } from '../ui/Slider';
import { Button } from '../ui/controls';
import styles from './history.module.css';

const mm = (v: number) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
const size = (d: readonly number[]) => d.map(mm).join(' × ');

/** An imported STL: its units (when millimetres look wrong), then scaling it to fit the printer. */
export function UnitsDialog() {
  const pending = useUnitsStore((s) => s.pending);
  if (!pending) return null;
  return pending.step === 'units' ? (
    <UnitsStep p={pending} />
  ) : (
    // a fresh slider value for every model
    <FitStep key={pending.name + pending.dims.join()} p={pending} />
  );
}

function UnitsStep({ p }: { p: Extract<PendingStl, { step: 'units' }> }) {
  const { guess, dims } = p;
  const tiny = Math.max(dims[0], dims[1], dims[2]) < 10;
  return (
    <Modal title="Which units is this model in?" onClose={() => confirmUnits(guess.guess.factor)}>
      <p className={styles.note}>
        “{p.name}” measures {size(dims)} in the file&rsquo;s own units. STL files do not store
        units, and in millimetres this would be {tiny ? 'tiny' : 'too big for the printer'}. My
        guess: <strong>{guess.guess.label.toLowerCase()}</strong>. Pick one, or press Enter to use
        the guess.
      </p>
      <div className={styles.units}>
        {guess.options.map(({ option, size: s }) => (
          <Button
            key={option.id}
            variant={option.id === guess.guess.id ? 'primary' : 'default'}
            autoFocus={option.id === guess.guess.id}
            onClick={() => confirmUnits(option.factor)}
          >
            {option.label}
            <span className={styles.size}>→ largest side {mm(s)} mm</span>
          </Button>
        ))}
      </div>
    </Modal>
  );
}

function FitStep({ p }: { p: Extract<PendingStl, { step: 'fit' }> }) {
  const printer = useSettingsStore((s) => activeProfile(s, 'printer'));
  const [pct, setPct] = useState(p.fitPct);
  const scaled = p.dims.map((d) => (d * pct) / 100);
  const fits = fitsPrinter(
    { x: scaled[0], y: scaled[1], z: scaled[2] },
    printer,
    printer.buildHeight,
  );
  return (
    <Modal title="Too big for the printer" onClose={() => confirmScale(100)}>
      <p className={styles.note}>
        “{p.name}” is {size(p.dims)} mm, larger than the printer. Scale it down to fit? The scale
        goes into Scale in the Model panel, so you can change it later.
      </p>
      <div className={styles.exportForm}>
        <Slider
          label="Scale"
          value={pct}
          min={1}
          max={100}
          step={1}
          unit="%"
          hint="Scale of the model; it starts at a size that fits the printer with a little room"
          onChange={setPct}
        />
        <p className={styles.exportSize}>
          {size(scaled)} mm {fits ? '· fits the printer' : '· still too big for the printer'}
        </p>
      </div>
      <div className={styles.exportButtons}>
        <Button onClick={() => confirmScale(100)}>Original size</Button>
        <Button variant="primary" autoFocus onClick={() => confirmScale(pct)}>
          Scale
        </Button>
      </div>
    </Modal>
  );
}
