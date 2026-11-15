import { useId, useState } from 'react';
import { exportAllProfiles, importProfileFile } from '../../actions/profileActions';
import { PROFILE_KINDS, type ProfileKind } from '../../domain/profiles';
import { useActiveProfile, useBeadSummary } from '../../hooks/useProfiles';
import { useSettingsStore } from '../../store/settingsStore';
import { resetPrintSettings } from '../../actions/profileActions';
import { confirmDialog } from '../../store/confirmStore';
import { useLayoutStore } from '../../store/layoutStore';
import { Button, Section } from '../ui/controls';
import { PrintPanel } from './PrintPanel';
import { ProfileDialog } from './ProfileDialog';
import { ProfileWizard } from './ProfileWizard';
import styles from './panels.module.css';

const KIND_LABELS = [
  ['printer', 'Printer'],
  ['nozzle', 'Nozzle'],
  ['clay', 'Clay'],
] as const satisfies readonly (readonly [ProfileKind, string])[];

/** value of the last dropdown item, which opens the "Add profile" steps */
const ADD = '__add__';

/** The three active profiles at a glance, with the bead width they add up to. */
function ActiveSetup({
  onEdit,
  onAdd,
}: {
  onEdit: (kind: ProfileKind) => void;
  onAdd: (kind: ProfileKind) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const fileId = useId();
  const select = useSettingsStore((s) => s.selectProfile);
  const profiles = useSettingsStore((s) => s.profiles);
  const selected = useSettingsStore((s) => s.selected);
  const bead = useBeadSummary();
  const clayColor = useActiveProfile('clay').color;
  return (
    <Section title="Active setup" defaultOpen>
      {PROFILE_KINDS.map((kind) => (
        <label key={kind} className={styles.setupRow}>
          <span>
            {kind === 'clay' && (
              <i className={styles.swatch} style={{ background: clayColor }} aria-hidden="true" />
            )}
            {KIND_LABELS.find(([k]) => k === kind)?.[1]}
          </span>
          <select
            value={selected[kind]}
            onChange={(e) => (e.target.value === ADD ? onAdd(kind) : select(kind, e.target.value))}
          >
            {profiles[kind].map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.builtin ? '' : ' ★'}
              </option>
            ))}
            <option value={ADD}>Add …</option>
          </select>
          <Button small onClick={() => onEdit(kind)} title={`Edit the ${kind} profile`}>
            Edit
          </Button>
        </label>
      ))}
      <dl className={styles.derived}>
        <dt>Line width</dt>
        <dd>
          <strong>{bead.width.toFixed(2)} mm</strong>
          <small> calculated</small>
        </dd>
        <dt>Extrusion</dt>
        <dd>
          {bead.rateCm3Min.toFixed(1)} cm³/min at {bead.speed} mm/s
        </dd>
        <dt>Layer height</dt>
        <dd>
          {bead.layerHeight} mm · nozzle {bead.nozzle} mm
        </dd>
      </dl>
      <div className={styles.profileActions}>
        <Button
          small
          onClick={exportAllProfiles}
          title="Save all the printer, nozzle and clay profiles you made as one JSON file. The three profiles in use also travel inside every project you download, so a project opens with the same setup."
        >
          Export profiles
        </Button>
        <label
          className={styles.fileBtn}
          htmlFor={fileId}
          title="Add profiles from a JSON file made by “Export profiles” (profiles are plain JSON files)"
        >
          Import profiles…
        </label>
        <input
          id={fileId}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importProfileFile(file).then(setMessage);
            e.target.value = '';
          }}
        />
      </div>
      {message && <p className={styles.hint}>{message}</p>}
    </Section>
  );
}

export function ProfilesTab() {
  const [editing, setEditing] = useState<ProfileKind | null>(null);
  const [adding, setAdding] = useState<ProfileKind | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const resetLayout = useLayoutStore((s) => s.reset);

  return (
    <>
      <ActiveSetup onEdit={setEditing} onAdd={setAdding} />
      {adding && <ProfileWizard kind={adding} onClose={() => setAdding(null)} />}
      {editing && <ProfileDialog kind={editing} onClose={() => setEditing(null)} />}
      <PrintPanel />
      <Section title="Reset">
        <div className={styles.profileActions}>
          <Button
            small
            onClick={() =>
              void confirmDialog({
                title: 'Reset print settings?',
                message: [
                  'The print settings (mode, path, top layers, floor, walls) go back to the defaults. Profiles, the model, the textures and their painted masks and images are kept.',
                ],
                confirmLabel: 'Reset print settings',
                danger: true,
              }).then((ok) => {
                if (!ok) return;
                resetPrintSettings();
                setMessage('The print settings are back to the defaults.');
              })
            }
            title="Default print settings; profiles, textures and painted masks stay"
          >
            Reset print settings
          </Button>
          <Button small onClick={resetLayout} title="Put the panels back where they started">
            Reset panel layout
          </Button>
        </div>
        {message && <p className={styles.hint}>{message}</p>}
      </Section>
    </>
  );
}
