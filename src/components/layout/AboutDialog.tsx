import { useState } from 'react';
import { APP_VERSION, CHANGELOG } from '../../domain/changelog';
import thirdParty from '../../domain/thirdParty.json';
import { Modal } from '../ui/Modal';
import styles from './about.module.css';

interface Pkg {
  name: string;
  version: string;
  license: string;
  url: string;
  author?: string;
  direct: boolean;
}

const PACKAGES = thirdParty.packages as Pkg[];
const LICENSE_URL = thirdParty.licenses as Record<string, string>;
const NOTICES = `${import.meta.env.BASE_URL}third-party-licenses.txt`;

/** What each library the app depends on directly is used for. */
const USED_FOR: Record<string, string> = {
  react: 'User interface',
  'react-dom': 'User interface in the browser',
  three: '3D rendering',
  '@react-three/fiber': 'three.js in React',
  '@react-three/drei': 'three.js helpers (labels, controls)',
  zustand: 'App state',
  'clipper-lib': 'Polygon offsetting and clipping',
  fflate: 'Zip files (projects)',
  rhino3dm: 'Rhino 3DM export',
  '@types/clipper-lib': 'Type definitions (not in the app)',
  '@fontsource-variable/dm-sans': 'Typeface (DM Sans)',
};

const DDU_CITATION =
  'Eschenbach, M. B., & Tessmann, O. (2025). DDU Clay 3D-Printing Slicer (v0.2.14) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.17295032';

const TABS = [
  ['about', 'About'],
  ['changes', 'Changelog'],
  ['licences', 'Licences'],
] as const;

const ext = { target: '_blank', rel: 'noreferrer' } as const;

function LicenseLink({ id }: { id: string }) {
  return (
    <a href={LICENSE_URL[id]} {...ext} className={styles.license} title={`The ${id} licence text`}>
      {id}
    </a>
  );
}

function Rows({ list, usedFor }: { list: Pkg[]; usedFor?: boolean }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Library</th>
          {usedFor && <th>Used for</th>}
          <th>Licence</th>
        </tr>
      </thead>
      <tbody>
        {list.map((p) => (
          <tr key={`${p.name}@${p.version}`}>
            <td>
              <a href={p.url} {...ext} title={p.author ? `by ${p.author}` : p.url}>
                {p.name}
              </a>{' '}
              <small>{p.version}</small>
            </td>
            {usedFor && <td className={styles.dim}>{USED_FOR[p.name] ?? ''}</td>}
            <td>
              <LicenseLink id={p.license} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * "About" | "Changelog" | "Licences": who made the app and why, what changed in each version,
 * and the open-source libraries it uses.
 */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('about');
  return (
    <Modal title="Makeapot" onClose={onClose} large>
      <div className={styles.tabs} role="tablist" aria-label="About, changelog or licences">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`about-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="about-panel"
            className={tab === id ? styles.tabOn : styles.tab}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="about-panel" aria-labelledby={`about-tab-${tab}`}>
        {tab === 'about' ? <About /> : tab === 'changes' ? <Changelog /> : <Licences />}
      </div>
    </Modal>
  );
}

function About() {
  return (
    <>
      <p className={styles.intro}>
        <strong>Makeapot</strong> turns 3D models into G-code for clay 3D printers. It runs entirely
        in your browser: nothing to install, and your models never leave your computer.
      </p>
      <p className={styles.dim}>Version {APP_VERSION}</p>
      <p className={styles.text}>
        Developed by{' '}
        <a href="https://frederikgoebel.de/" {...ext}>
          Frederik Max Göbel
        </a>{' '}
        as part of the PhD project <em>“Soil &amp; Simulations // Computers &amp; Critters”</em> at{' '}
        <a href="https://ruc.dk/en" {...ext}>
          Roskilde University
        </a>{' '}
        and{' '}
        <a href="https://fablab.ruc.dk/" {...ext}>
          FabLab RUC
        </a>
        . It is meant to make getting started with clay 3D printing easier.
      </p>
      <h3 className={styles.h}>For more advanced toolpaths</h3>
      <p className={styles.text}>
        Use{' '}
        <a href="https://www.rhino3d.com/" {...ext}>
          Rhino
        </a>{' '}
        /{' '}
        <a href="https://www.grasshopper3d.com/" {...ext}>
          Grasshopper
        </a>{' '}
        with:
      </p>
      <ul className={styles.list}>
        <li>
          <a href="https://github.com/digitaldesignunit/clayprinting-slicer" {...ext}>
            DDU Clay 3D-Printing Slicer
          </a>{' '}
          by Max Benjamin Eschenbach &amp; Oliver Tessmann, Digital Design Unit, TU Darmstadt (
          <a href="https://doi.org/10.5281/zenodo.17295032" {...ext} title={DDU_CITATION}>
            cite
          </a>
          )
        </li>
        <li>
          <a href="https://www.food4rhino.com/en/app/termite" {...ext}>
            Termite
          </a>{' '}
          by Julian Jauk, ShapeLab, TU Graz
        </li>
      </ul>
      <h3 className={styles.h}>Inspired by</h3>
      <ul className={styles.list}>
        <li>
          <a href="https://clayshaper.com/" {...ext}>
            ClayShaper
          </a>{' '}
          by{' '}
          <a href="https://github.com/RandoTechNerd/ClayShaper" {...ext}>
            RandoTechNerd
          </a>
        </li>
        <li>
          <a href="https://www.app.3dwasp.com/" {...ext}>
            WASP slicer app
          </a>{' '}
          by{' '}
          <a href="https://www.3dwasp.com/" {...ext}>
            WASP
          </a>
        </li>
      </ul>
      <p className={`${styles.text} ${styles.contact}`}>
        Feel free to reach out with suggestions, bugs or just to talk:{' '}
        <a href="mailto:frederikg@ruc.dk">frederikg@ruc.dk</a>
      </p>
    </>
  );
}

function Changelog() {
  return (
    <>
      {CHANGELOG.map((r) => (
        <section key={r.version}>
          <h3 className={styles.h}>
            {r.version} <small className={styles.dim}>{r.date}</small>
          </h3>
          {r.changes.map((g) => (
            <div key={g.theme}>
              <h4 className={styles.theme}>{g.theme}</h4>
              <ul className={styles.list}>
                {g.items.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function Licences() {
  const direct = PACKAGES.filter((p) => p.direct);
  const indirect = PACKAGES.filter((p) => !p.direct);
  return (
    <>
      <p className={styles.intro}>Built using Claude with these open-source libraries:</p>
      <h3 className={styles.h}>Libraries used directly</h3>
      <Rows list={direct} usedFor />
      <details className={styles.more}>
        <summary>Also included: {indirect.length} libraries these depend on</summary>
        <Rows list={indirect} />
      </details>
      <p className={styles.notices}>
        <a href={NOTICES} {...ext}>
          All licence texts and copyright notices
        </a>
      </p>
    </>
  );
}
