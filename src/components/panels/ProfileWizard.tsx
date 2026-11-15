import { useId, useMemo, useState } from 'react';
import { safeName, saveBlob } from '../../actions/files';
import { uid } from '../../domain/print';
import { exportProfiles } from '../../domain/profileIO';
import type { ProfileKind, ProfileMap } from '../../domain/profiles';
import { useActiveProfile } from '../../hooks/useProfiles';
import { useSettingsStore } from '../../store/settingsStore';
import { Modal } from '../ui/Modal';
import { Button, Segmented } from '../ui/controls';
import {
  resolveDraft,
  WIZARD,
  type Draft,
  type WizardContext,
  type WizardField,
} from './profileWizardSteps';
import styles from './wizard.module.css';

const TITLES: Record<ProfileKind, string> = {
  printer: 'Add printer profile',
  nozzle: 'Add nozzle profile',
  clay: 'Add clay profile',
};

const show = (v: number | string) => (typeof v === 'number' ? String(Number(v.toFixed(3))) : v);

/** One question: the value, where it comes from, and how to find or measure it. */
function FieldRow({
  field,
  value,
  from,
  onChange,
  onReset,
}: {
  field: WizardField;
  value: number | string;
  from?: string;
  onChange: (v: number | string) => void;
  onReset: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parseFloat(draft);
    if (Number.isFinite(v)) onChange(v);
    setDraft(null);
  };
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <label htmlFor={id}>{field.label}</label>
        {field.kind === 'number' && (
          <span className={styles.input}>
            <input
              id={id}
              type="number"
              min={field.min}
              max={field.max}
              step={field.step}
              value={draft ?? show(value)}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span>{field.unit}</span>
          </span>
        )}
        {field.kind === 'choice' && (
          <Segmented
            label={field.label}
            value={String(value)}
            options={field.options ?? []}
            onChange={(v) => onChange(v)}
          />
        )}
        {field.kind === 'color' && (
          <input
            id={id}
            type="color"
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </div>
      {field.kind === 'gcode' && (
        <textarea
          id={id}
          className={styles.gcode}
          rows={6}
          spellCheck={false}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {from ? (
        <p className={styles.guess}>
          <span className={styles.badge}>estimated</span> from {from}
        </p>
      ) : (
        <p className={styles.guess}>
          <span className={styles.badgeSet}>your value</span>{' '}
          <button type="button" className={styles.link} onClick={onReset}>
            use the estimate
          </button>
        </p>
      )}
      <p className={styles.info}>{field.info}</p>
    </div>
  );
}

/**
 * "Add …" in the profile dropdowns: a few steps that ask for every value of a new profile, with
 * help on where to find it, estimates from the answers before (overridable), and a reminder to
 * download the profile at the end.
 */
export function ProfileWizard({ kind, onClose }: { kind: ProfileKind; onClose: () => void }) {
  const printer = useActiveProfile('printer');
  const nozzle = useActiveProfile('nozzle');
  const clay = useActiveProfile('clay');
  const ctx: WizardContext = useMemo(() => ({ printer, nozzle, clay }), [printer, nozzle, clay]);
  const steps = WIZARD[kind];
  const [step, setStep] = useState(0);
  const [manual, setManual] = useState<Draft>({});
  const [downloaded, setDownloaded] = useState(false);
  const [id] = useState(uid);
  const nameId = useId();

  const { values, from } = resolveDraft(kind, manual, ctx);
  const last = step === steps.length;
  const total = steps.length + 1;

  const set = (key: string, v: number | string) => setManual((m) => ({ ...m, [key]: v }));
  const unset = (key: string) =>
    setManual((m) => {
      const n = { ...m };
      delete n[key];
      return n;
    });

  const profile = { ...values, id, builtin: false } as unknown as ProfileMap[typeof kind];
  const name = String(values.name).trim();

  const download = () => {
    saveBlob(
      exportProfiles({ [kind]: [{ ...profile, name }] }),
      `${kind}-${safeName(name)}.json`,
      'application/json',
    );
    setDownloaded(true);
  };
  const finish = () => {
    useSettingsStore.getState().addProfile(kind, { ...profile, name });
    onClose();
  };

  return (
    <Modal title={TITLES[kind]} onClose={onClose}>
      <ol className={styles.steps} aria-label="Steps">
        {[...steps.map((s) => s.title), 'Save'].map((t, i) => (
          <li key={t} className={i === step ? styles.current : i < step ? styles.done : undefined}>
            <button type="button" onClick={() => setStep(i)} aria-current={i === step}>
              <b>{i + 1}</b> {t}
            </button>
          </li>
        ))}
      </ol>

      {!last && (
        <>
          {steps[step].intro && <p className={styles.intro}>{steps[step].intro}</p>}
          {steps[step].fields
            .filter((f) => !f.when || f.when(values))
            .map((f) => (
              <FieldRow
                key={f.key}
                field={f}
                value={values[f.key]}
                from={from[f.key]}
                onChange={(v) => set(f.key, v)}
                onReset={() => unset(f.key)}
              />
            ))}
        </>
      )}

      {last && (
        <>
          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <label htmlFor={nameId}>Name</label>
            </div>
            <input
              id={nameId}
              className={styles.name}
              value={String(values.name)}
              onChange={(e) => set('name', e.target.value)}
            />
            <p className={styles.info}>Shown in the {kind} dropdown.</p>
          </div>
          <dl className={styles.summary}>
            {steps.flatMap((s) =>
              s.fields
                .filter((f) => f.kind !== 'gcode' && (!f.when || f.when(values)))
                .map((f) => (
                  <div key={f.key}>
                    <dt>{f.label}</dt>
                    <dd>
                      {f.kind === 'color' ? (
                        <i
                          className={styles.swatch}
                          style={{ background: String(values[f.key]) }}
                        />
                      ) : f.kind === 'choice' ? (
                        (f.options?.find(([v]) => v === values[f.key])?.[1] ??
                        String(values[f.key]))
                      ) : (
                        `${show(values[f.key])} ${f.unit ?? ''}`
                      )}
                      {from[f.key] && <small> est.</small>}
                    </dd>
                  </div>
                )),
            )}
          </dl>
          <div className={styles.warning}>
            <strong>Download the profile to keep it.</strong> Profiles you add are saved only in
            this browser. Clearing the browser data, a private window or the browser freeing up
            storage removes them. With the file you can import the profile again at any time
            (“Import profiles…”), or on another computer.
            <div className={styles.warningButtons}>
              <Button onClick={download} disabled={!name}>
                {downloaded ? 'Downloaded ✓ Download again' : 'Download now'}
              </Button>
            </div>
          </div>
        </>
      )}

      <div className={styles.nav}>
        <Button onClick={() => (step === 0 ? onClose() : setStep(step - 1))}>
          {step === 0 ? 'Cancel' : 'Back'}
        </Button>
        <span className={styles.count}>
          Step {step + 1} of {total}
        </span>
        {last ? (
          <Button variant="primary" onClick={finish} disabled={!name}>
            Add profile
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            Next
          </Button>
        )}
      </div>
    </Modal>
  );
}
