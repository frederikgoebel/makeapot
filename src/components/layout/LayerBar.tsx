import { useEffect } from 'react';
import { useSliceStore } from '../../store/sliceStore';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/controls';
import { DualRange } from '../ui/DualRange';
import styles from './layout.module.css';

/** Layer slider + playback. `layer === null` means "show everything". */
export function LayerBar() {
  const result = useSliceStore((s) => s.result);
  const layerHeight = useSliceStore((s) => s.usedSettings?.layerHeight ?? 1);
  const layer = useUiStore((s) => s.layer);
  const from = useUiStore((s) => s.layerFrom);
  const playing = useUiStore((s) => s.playing);
  const { setLayer, setLayerFrom, setPlaying } = useUiStore.getState();

  const max = result?.stats.layers ?? 0;
  const value = layer === null ? max : Math.min(layer, max);
  const low = Math.min(from, value);

  useEffect(() => {
    if (!playing || max === 0) return;
    let raf = 0;
    const step = () => {
      const st = useUiStore.getState();
      const cur = st.layer ?? st.layerFrom;
      const next = cur + Math.max(0.05, max / 600);
      if (next >= max) {
        useUiStore.setState({ layer: null, playing: false });
        return;
      }
      useUiStore.setState({ layer: next });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, max]);

  return (
    <div className={styles.layerbar}>
      <Button
        small
        aria-label={playing ? 'Pause' : 'Play'}
        disabled={!result}
        onClick={() => {
          if (playing) return setPlaying(false);
          // plays up from the lower handle
          useUiStore.setState({
            layer: layer === null || layer >= max ? low : layer,
            playing: true,
          });
        }}
      >
        {playing ? '❚❚' : '▶'}
      </Button>
      <DualRange
        min={0}
        max={max}
        step={0.05}
        low={low}
        high={value}
        disabled={!result}
        labels={['Lowest layer', 'Layer']}
        titles={[
          'Hide the print below this layer (drag right to look at the upper part on its own)',
          'Show the print up to this layer. Drag to see how it was built up; all the way right shows everything.',
        ]}
        onChange={(lo, hi) => {
          if (lo !== low) setLayerFrom(lo <= 0 ? 0 : lo);
          if (hi !== value) setLayer(hi >= max ? null : hi);
        }}
      />
      <span className={styles.layerLabel}>
        {result
          ? low > 0
            ? `layers ${Math.ceil(low)}–${Math.ceil(value)} / ${max} · z ${(low * layerHeight).toFixed(1)}–${(value * layerHeight).toFixed(1)} mm`
            : `layer ${Math.ceil(value)} / ${max} · z ${(value * layerHeight).toFixed(1)} mm`
          : '–'}
      </span>
    </div>
  );
}
