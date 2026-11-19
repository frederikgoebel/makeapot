import { useId } from 'react';
import { loadSample, newShape } from '../../actions/modelActions';
import { openFile } from '../../actions/projectActions';
import { SAMPLES } from '../../core/samples';
import bowlPicture from '../../assets/samples/bowl.webp';
import sculpturePicture from '../../assets/samples/sculpture.webp';
import vasePicture from '../../assets/samples/vase.webp';
import { Button } from '../ui/controls';
import styles from './layout.module.css';

/**
 * Pictures of the samples (print preview renders, made once and stored with the app so nothing is
 * rendered when the page opens). Re-render them when a sample changes.
 */
const SAMPLE_PICTURES: Record<string, string> = {
  vase: vasePicture,
  bowl: bowlPicture,
  sculpture: sculpturePicture,
};

/** Shown in the middle of the viewport while nothing is loaded. */
export function Welcome() {
  const fileId = useId();
  return (
    <div className={styles.welcome} role="dialog" aria-label="Get started">
      <h2 className={styles.duo}>Start a new design</h2>
      <Button className={`${styles.welcomeBtn} ${styles.welcomeMain}`} onClick={newShape}>
        <strong>Design a shape</strong>
        <small>loft sections into a vase, jar or bowl, then add textures</small>
      </Button>
      <label className={`${styles.fileBtn} ${styles.welcomeBtn}`} htmlFor={fileId}>
        <strong>Open an STL or project…</strong>
        <small>or drop the file anywhere on the page</small>
      </label>
      <input
        id={fileId}
        type="file"
        accept=".stl,.zip"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void openFile(file);
          e.target.value = '';
        }}
      />
      <div className={styles.welcomeSamples}>
        <span>Or start from a sample</span>
        <div>
          {Object.entries(SAMPLES).map(([key, s]) => (
            <button
              key={key}
              type="button"
              className={styles.sampleTile}
              title={s.hint}
              onClick={() => loadSample(key)}
            >
              {SAMPLE_PICTURES[key] && <img src={SAMPLE_PICTURES[key]} alt="" />}
              <strong>{s.name}</strong>
              <small>{s.hint}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
