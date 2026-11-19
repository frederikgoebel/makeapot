import { useEffect, useId, useRef, useState } from 'react';
import {
  deleteStoredProject,
  downloadAllProjects,
  downloadStoredProject,
  duplicateStoredProject,
  newProject,
  openStoredProject,
  renameStoredProject,
  uploadProjects,
} from '../../actions/projectManager';
import { validIcon } from '../../domain/projectIcon';
import type { ProjectMeta } from '../../domain/projectLibrary';
import { confirmDialog } from '../../store/confirmStore';
import { useProjectStore } from '../../store/projectStore';
import { MenuButton } from '../ui/Menu';
import { useExportStore } from '../../store/exportStore';
import { Button } from '../ui/controls';
import styles from './panels.module.css';

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const kb = (n: number) =>
  n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`;

/** The model as the preview shows it, or a plain box for projects saved before icons existed. */
/** A folder with an arrow: all projects at once, down (download) or up (upload). */
function FolderIcon({ up }: { up: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path
        d="M2.5 5.5V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H9.5L8 4.5H3.5a1 1 0 0 0-1 1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d={up ? 'M10 14V9M7.8 11 10 8.8l2.2 2.2' : 'M10 8.5v5M7.8 11.5 10 13.7l2.2-2.2'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ProjectIcon({ icon: stored }: { icon: ProjectMeta['icon'] }) {
  const icon = validIcon(stored);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx || !icon) return;
    ctx.clearRect(0, 0, icon.width, icon.height);
    ctx.putImageData(new ImageData(icon.rgba, icon.width, icon.height), 0, 0);
  }, [icon]);
  if (!icon)
    return (
      <svg
        className={styles.projectIcon}
        viewBox="0 0 40 40"
        width="40"
        height="40"
        aria-hidden="true"
      >
        <rect
          x="11"
          y="6"
          width="18"
          height="28"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    );
  return (
    <canvas
      ref={ref}
      className={styles.projectIcon}
      width={icon.width}
      height={icon.height}
      aria-hidden="true"
    />
  );
}

/** The project tab: one list of the projects kept in this browser, with new on top. */
export function ProjectTab() {
  const id = useProjectStore((s) => s.id);
  const library = useProjectStore((s) => s.library);
  const persisted = useProjectStore((s) => s.persisted === true);
  const uploadId = useId();
  const [renaming, setRenaming] = useState<string | null>(null);

  const askDelete = async (p: ProjectMeta) => {
    const ok = await confirmDialog({
      title: 'Delete project?',
      message: [
        `“${p.name}” will be removed from this browser.`,
        'This cannot be undone. Download it first if you want to keep it.',
      ],
      confirmLabel: 'Delete project',
      danger: true,
    });
    if (ok) void deleteStoredProject(p.id);
  };

  return (
    <div className={styles.projectTab}>
      <div className={styles.newRow}>
        <Button variant="primary" className={styles.newProject} onClick={() => void newProject()}>
          New project
        </Button>
        {/* the tooltip sits on a wrapper: a disabled button shows none of its own */}
        <span
          className={styles.iconWrap}
          title={
            library.length
              ? 'Download all projects: every project in this browser in one zip'
              : 'Download all projects (none yet)'
          }
        >
          <button
            type="button"
            className={styles.iconAction}
            disabled={library.length === 0}
            aria-label="Download all projects"
            onClick={() => void downloadAllProjects()}
          >
            <FolderIcon up={false} />
          </button>
        </span>
        <label
          className={styles.iconAction}
          htmlFor={uploadId}
          title="Upload projects: project files, or a zip from “Download all projects”, added to this list"
          aria-label="Upload projects"
        >
          <FolderIcon up />
        </label>
        <input
          id={uploadId}
          type="file"
          accept=".zip"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) void uploadProjects(files);
            e.target.value = '';
          }}
        />
      </div>
      <p className={styles.projectNote}>
        {persisted
          ? 'Projects are stored in this browser only, and the browser has promised to keep them. Download the ones you want to keep safe.'
          : 'Projects are stored in this browser only, and the browser may delete them if storage runs low. Download the ones you want to keep.'}
      </p>
      <div className={styles.projectBar}>
        <h3>Your projects ({library.length})</h3>
      </div>
      {library.length === 0 && (
        <p className={styles.hint}>
          Nothing yet. A project appears here as soon as it has a model.
        </p>
      )}
      <ul className={styles.projectList}>
        {library.map((p) => {
          const current = p.id === id;
          return (
            <li
              key={p.id}
              className={`${styles.projectCard} ${current ? styles.projectCurrent : ''}`}
              role="button"
              tabIndex={0}
              aria-current={current ? 'true' : undefined}
              title={current ? 'This project is open' : `Open “${p.name}”`}
              onClick={() => !current && void openStoredProject(p.id)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  if (!current) void openStoredProject(p.id);
                }
              }}
            >
              <ProjectIcon icon={p.icon} />
              <div className={styles.projectText}>
                {renaming === p.id ? (
                  <input
                    className={styles.renameInput}
                    aria-label={`New name for ${p.name}`}
                    defaultValue={p.name}
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') {
                        e.currentTarget.value = p.name;
                        e.currentTarget.blur();
                      }
                    }}
                    onBlur={(e) => {
                      const v = e.currentTarget.value;
                      setRenaming(null);
                      void renameStoredProject(p.id, v);
                    }}
                  />
                ) : (
                  <div className={styles.projectName}>
                    {p.name}
                    {current && <em> (open)</em>}
                  </div>
                )}
                <div className={styles.projectMeta}>
                  {when(p.updatedAt)} · {kb(p.size)}
                </div>
              </div>
              <MenuButton
                label={`More actions for ${p.name}`}
                items={[
                  {
                    label: 'Rename',
                    title: 'Give this project a new name',
                    onSelect: () => setRenaming(p.id),
                  },
                  {
                    label: 'Duplicate',
                    title: 'Make a copy of this project under a new name',
                    onSelect: () => void duplicateStoredProject(p.id),
                  },
                  {
                    label: 'Download',
                    title: 'Save this project as a file',
                    onSelect: () => void downloadStoredProject(p.id),
                  },
                  {
                    label: 'Download 3D model…',
                    title:
                      'Save the printed clay beads (what the print preview shows), the toolpath as curves, or the base model (the original STL or your design) as a 3D file',
                    onSelect: () => useExportStore.getState().open(p.id),
                  },
                  { label: 'Delete', danger: true, onSelect: () => void askDelete(p) },
                ]}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
