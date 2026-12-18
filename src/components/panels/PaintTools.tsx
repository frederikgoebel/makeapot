import { useMaskStore } from '../../store/maskStore';
import { useUiStore } from '../../store/uiStore';
import { Button, Segmented } from '../ui/controls';
import { Slider } from '../ui/Slider';
import styles from './panels.module.css';

/** The brush settings while painting a mask (or a Grid pattern's shape). */
const BRUSH_MODES = [
  ['add', 'Paint'],
  ['erase', 'Erase'],
] as const;

export function PaintTools({ id, shape }: { id: string; shape?: boolean }) {
  const paint = useUiStore((s) => s.paint);
  const patchPaint = useUiStore((s) => s.patchPaint);
  const clear = useMaskStore((s) => s.clear);
  const invert = useMaskStore((s) => s.invert);
  return (
    <div className={styles.paintTools}>
      <p className={styles.hint}>
        {shape
          ? 'Drag on the model to paint the shape: it repeats in every tile. Right mouse button rotates the view.'
          : 'Drag on the model to paint where this texture applies. Right mouse button rotates the view. Switch to Model to see the mask (with its pattern) on the surface.'}
      </p>
      <div className={styles.brushRow}>
        <Segmented
          label="Brush mode"
          value={paint.erase ? 'erase' : 'add'}
          options={BRUSH_MODES}
          onChange={(m) => patchPaint({ erase: m === 'erase' })}
        />
        <Button small onClick={() => invert(id)} title="Swap painted and unpainted areas">
          Invert
        </Button>
        <Button
          small
          onClick={() => clear(id)}
          title="Remove everything painted: the texture applies everywhere again"
        >
          Clear mask
        </Button>
      </div>
      <Slider
        label="Brush size"
        value={paint.radius}
        min={2}
        max={60}
        step={1}
        unit="mm"
        hint="Diameter of the brush on the model, in mm."
        onChange={(radius) => patchPaint({ radius })}
      />
      <Slider
        label="Hardness"
        value={paint.hardness}
        min={0}
        max={100}
        step={1}
        unit="%"
        hint="Soft brushes fade out toward the edge."
        onChange={(hardness) => patchPaint({ hardness })}
      />
      <Slider
        label="Opacity"
        value={paint.opacity}
        min={5}
        max={100}
        step={1}
        unit="%"
        hint="How much one stroke adds: a stroke at 20% gives 20% of the texture, five strokes over the same spot give 100%. Within one stroke it does not build up."
        onChange={(opacity) => patchPaint({ opacity })}
      />
    </div>
  );
}
