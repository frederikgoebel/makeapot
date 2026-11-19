import type { BlendMode, TextureLayer, TextureType } from '../../core/types';
import { BLENDS, FIELDS, REDUCE_HINTS } from '../../domain/textureFields';
import { DEFAULT_PLACEMENT } from '../../core/textures/placement';
import { PlacementControls } from './PlacementControls';
import { ImageThumb } from './ImageThumb';
import { cancelPlacing, startPlacing } from '../../actions/placementActions';
import {
  ALL_AROUND,
  BRIDGE_BACK,
  CLOSE_SLOWLY,
  ONE_SIDE,
  STAY_OPEN,
  TEXTURE_NAMES,
} from '../../domain/print';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { loadDecalImage, maskImageKey } from '../../actions/decalActions';
import { DEFAULT_PATTERN, OFFSET_PATTERN_KINDS, PATTERN_KINDS } from '../../core/textures/noise';
import type { MaskPattern, PatternKind } from '../../core/types';
import { useImageStore } from '../../store/imageStore';
import { useMaskStore } from '../../store/maskStore';
import {
  copyStack,
  copyTexture,
  duplicateTexture,
  pasteTextures,
} from '../../actions/textureActions';
import { useTextureClipboard } from '../../store/textureClipboard';
import { useSettingsStore } from '../../store/settingsStore';
import { useUiStore } from '../../store/uiStore';
import { Button, Section, Segmented, SelectField, Toggle } from '../ui/controls';
import { TextureThumb } from './TextureThumb';
import { CurveEditor } from '../ui/CurveEditor';
import { RangeSlider } from '../ui/RangeSlider';
import { Slider } from '../ui/Slider';
import { MenuButton } from '../ui/Menu';
import styles from './panels.module.css';

const BRUSH_MODES = [
  ['add', 'Paint'],
  ['erase', 'Erase'],
] as const;

function PaintTools({ id }: { id: string }) {
  const paint = useUiStore((s) => s.paint);
  const patchPaint = useUiStore((s) => s.patchPaint);
  const clear = useMaskStore((s) => s.clear);
  const invert = useMaskStore((s) => s.invert);
  return (
    <div className={styles.paintTools}>
      <p className={styles.hint}>
        Drag on the model to paint where this texture applies. Right mouse button rotates the view.
        Switch to Model to see the mask (with its pattern) on the surface.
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

interface DragApi {
  start: (e: DragEvent) => void;
  end: () => void;
}

/** blobs and flow do not blend with the wall offset, but can follow the layer above */
const WHERE = [
  ['add', 'Everywhere in range'],
  ['clip', 'Only where the layer above applies'],
  ['clipOut', 'Only where the layer above does not'],
] as const satisfies readonly (readonly [BlendMode, string])[];

const NOISE_KINDS: PatternKind[] = ['simplex', 'billow', 'ridged'];

/** Where the texture applies: noise, stripes or an image, on top of the painted area. */
/**
 * A pattern (noise, stripes, image, curvature ...): the mask pattern of a texture, or the shape
 * of an Offset texture (`which = 'pattern'`, never "none", its picture under `<id>~pat`).
 */
function PatternTools({ tex, which = 'mask' }: { tex: TextureLayer; which?: 'mask' | 'pattern' }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const fileId = useId();
  const own = which === 'pattern';
  const field = own ? 'pattern' : 'maskPattern';
  const imageKey = own ? `${tex.id}~pat` : maskImageKey(tex.id);
  const hasImage = useImageStore((s) => Boolean(s.images[imageKey]));
  const p = (own ? (tex.pattern ?? DEFAULT_PATTERN) : tex.maskPattern) ?? null;
  // an offset texture places its own pattern's picture
  const placingImage = useUiStore(
    (s) => s.paint.textureId === tex.id && s.paint.placeImage && own === (tex.type === 'offset'),
  );
  const set = (v: Partial<MaskPattern>) =>
    patch(tex.id, { [field]: { ...DEFAULT_PATTERN, ...(p ?? {}), ...v } });
  return (
    <>
      <div className={styles.maskRow}>
        <label className={styles.label} htmlFor={`${fileId}-kind`}>
          {own ? 'Pattern' : 'Mask pattern'}
        </label>
        <select
          id={`${fileId}-kind`}
          aria-label={own ? 'Offset pattern' : 'Mask pattern'}
          value={p?.kind ?? 'none'}
          onChange={(e) =>
            e.target.value === 'none'
              ? patch(tex.id, { maskPattern: null })
              : set({ kind: e.target.value as PatternKind })
          }
        >
          {!own && <option value="none">None</option>}
          {(own ? OFFSET_PATTERN_KINDS : PATTERN_KINDS).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {p && p.kind === 'image' && (
        <div className={styles.maskRow}>
          <span className={hasImage ? styles.imgLoaded : styles.hint}>
            <ImageThumb imageKey={imageKey} />
            {hasImage ? (own ? 'Bright = moved most' : 'Bright = texture') : 'No image yet'}
          </span>
          <label className={styles.fileBtn} htmlFor={fileId}>
            {hasImage ? 'Replace…' : 'Load image…'}
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void loadDecalImage(tex.id, file, imageKey);
              e.target.value = '';
            }}
          />
        </div>
      )}
      {p && p.kind === 'image' && (
        <>
          <PlacementControls
            value={p.place ?? DEFAULT_PLACEMENT}
            onChange={(v) => set({ place: { ...(p.place ?? DEFAULT_PLACEMENT), ...v } })}
          />
          <div className={styles.maskRow}>
            <span className={styles.hint}>
              {placingImage ? 'Point at the model, click to place' : 'Or place it by clicking'}
            </span>
            <Button
              small
              variant={placingImage ? 'primary' : 'default'}
              title={
                placingImage
                  ? 'Leave placing; the image stays where it was'
                  : 'The image follows the pointer over the model; a click places it'
              }
              onClick={() => (placingImage ? cancelPlacing() : startPlacing(tex.id, true))}
            >
              {placingImage ? 'Cancel placing' : 'Place on model'}
            </Button>
          </div>
        </>
      )}
      {p && p.kind === 'curvature' && (
        <>
          <div className={styles.maskRow}>
            <label className={styles.label} htmlFor={`${fileId}-where`}>
              Where
            </label>
            <select
              id={`${fileId}-where`}
              aria-label="Curvature where"
              value={p.curvature ?? 'either'}
              onChange={(e) =>
                set({ curvature: e.target.value as 'convex' | 'concave' | 'either' })
              }
            >
              <option value="convex">Outward corners (convex)</option>
              <option value="concave">Inward corners (concave)</option>
              <option value="either">Both</option>
            </select>
          </div>
          <Slider
            label="Corner radius"
            value={p.scale}
            min={2}
            max={200}
            step={1}
            unit="mm"
            hint="Where the outline bends tighter than this radius the texture applies. Use Invert for flatter areas."
            onChange={(scale) => set({ scale })}
          />
          <Slider
            label="Soft edge"
            value={p.softness}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="How gradually the pattern fades from inside to outside, instead of a hard edge."
            onChange={(softness) => set({ softness })}
          />
        </>
      )}
      {p && p.kind !== 'image' && p.kind !== 'curvature' && p.kind !== 'everywhere' && (
        <>
          {p.kind !== 'gradient' && (
            <Slider
              label="Size"
              value={p.scale}
              min={2}
              max={150}
              step={1}
              unit="mm"
              hint="Size of the features on the surface"
              onChange={(scale) => set({ scale })}
            />
          )}
          {NOISE_KINDS.includes(p.kind) && (
            <Slider
              label="Detail"
              value={p.detail}
              min={1}
              max={6}
              step={1}
              unit="×"
              hint="Layers of finer noise added on top"
              onChange={(detail) => set({ detail })}
            />
          )}
          {p.kind !== 'gradient' && (
            <Slider
              label="Stretch in height"
              value={p.stretch}
              min={0.2}
              max={5}
              step={0.1}
              unit="×"
              hint="1 = same size around and in height; above 1 = taller features"
              onChange={(stretch) => set({ stretch })}
            />
          )}
          {(p.kind === 'stripes' || p.kind === 'checker' || p.kind === 'gradient') && (
            <Slider
              label="Direction"
              value={p.rotate}
              min={-90}
              max={90}
              step={1}
              unit="°"
              hint={
                p.kind === 'gradient'
                  ? '0 = bottom to top · 90 = from one side round to the opposite side · negative = the other way'
                  : '0 = rings around the object (stripes) · 90 = vertical lines'
              }
              onChange={(rotate) => set({ rotate })}
            />
          )}
          <Slider
            label="Warp"
            value={p.warp}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="Bends the pattern with a second noise, for organic edges"
            onChange={(warp) => set({ warp })}
          />
          <Slider
            label="Coverage"
            value={p.coverage}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="How much of the surface the texture covers"
            onChange={(coverage) => set({ coverage })}
          />
          <Slider
            label="Soft edge"
            value={p.softness}
            min={0}
            max={100}
            step={1}
            unit="%"
            hint="How gradually the pattern fades from inside to outside, instead of a hard edge."
            onChange={(softness) => set({ softness })}
          />
          {p.kind !== 'gradient' && (
            <Slider
              label="Seed"
              value={p.seed}
              min={0}
              max={999}
              step={1}
              hint="Another random arrangement of the same pattern."
              onChange={(seed) => set({ seed })}
            />
          )}
        </>
      )}
      {p && (
        <Toggle label="Invert pattern" checked={p.invert} onChange={(invert) => set({ invert })} />
      )}
    </>
  );
}

const ICONS = {
  duplicate: 'M5.5 5.5h7v7h-7zM3.5 10.5v-7h7',
  copy: 'M6 3h4M5 4.500h6v9H5zM7 3a1 1 0 0 1 2 0',
  paste: 'M6 3h4M4.500 4.500h7v9h-7zM7 3a1 1 0 0 1 2 0M6.500 9h3M8 7.500v3',
} as const;

function IconButton({
  icon,
  label,
  title,
  disabled,
  onClick,
}: {
  icon: keyof typeof ICONS;
  label: string;
  title: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.iconBtn}
      title={title}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 16 16"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
}

function TextureCard({ tex, drag }: { tex: TextureLayer; drag: DragApi }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const remove = useSettingsStore((s) => s.removeTexture);
  const painting = useUiStore(
    (s) => s.paint.textureId === tex.id && !s.paint.placeImage && !s.paint.placeDecal,
  );
  const placingDecal = useUiStore((s) => s.paint.textureId === tex.id && s.paint.placeDecal);
  const setPaintTexture = useUiStore((s) => s.setPaintTexture);
  const hasMask = useMaskStore((s) => Boolean(s.masks[tex.id]));
  const clearMask = useMaskStore((s) => s.clear);
  const move = useSettingsStore((s) => s.moveTexture);
  const collapsed = useUiStore((s) => Boolean(s.collapsedTex[tex.id]));
  const setCollapsed = useUiStore((s) => s.setTexCollapsed);
  const hasImage = useImageStore((s) => Boolean(s.images[tex.id]));
  const clipCount = useTextureClipboard((s) => s.items.length);
  const fileId = useId();
  const whereOnly = tex.type === 'blobs' || tex.type === 'flow' || tex.type === 'reduce';
  const layered = tex.type !== 'twist' && !whereOnly;
  const selected = useUiStore((s) => s.selectedTex === tex.id);
  const setSelectedTex = useUiStore((s) => s.setSelectedTex);

  return (
    <div
      className={selected ? `${styles.tex} ${styles.texSelected}` : styles.tex}
      data-texcard={tex.id}
    >
      {/* the head (what stays visible when folded) selects the texture: its mask is
          highlighted in the model view when masks are shown */}
      <div
        className={styles.texHead}
        data-texhead
        onPointerDown={() => !selected && setSelectedTex(tex.id)}
      >
        <button
          type="button"
          className={styles.grip}
          draggable
          title="Drag to reorder (applied top to bottom). Arrow keys also work."
          aria-label={`Reorder ${TEXTURE_NAMES[tex.type]}`}
          onDragStart={drag.start}
          onDragEnd={drag.end}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              move(tex.id, e.key === 'ArrowUp' ? -1 : 1);
            }
          }}
        >
          ⠿
        </button>
        <button
          type="button"
          className={styles.chevron}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand texture' : 'Collapse texture'}
          title={collapsed ? 'Expand' : 'Collapse'}
          onClick={() => {
            if (!collapsed && painting) setPaintTexture(null);
            setCollapsed(tex.id, !collapsed);
          }}
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <TextureThumb tex={tex} />
        <input
          type="checkbox"
          aria-label={`Enable ${TEXTURE_NAMES[tex.type]}`}
          checked={tex.enabled}
          onChange={(e) => patch(tex.id, { enabled: e.target.checked })}
        />
        <strong>{TEXTURE_NAMES[tex.type]}</strong>
        <IconButton
          icon="duplicate"
          label={`Duplicate ${TEXTURE_NAMES[tex.type]}`}
          title="Duplicate (a copy right below, with its masks and pictures)"
          onClick={() => duplicateTexture(tex.id)}
        />
        <IconButton
          icon="copy"
          label={`Copy ${TEXTURE_NAMES[tex.type]}`}
          title="Copy this texture, to paste it here or in another project"
          onClick={() => copyTexture(tex.id)}
        />
        <IconButton
          icon="paste"
          label="Paste below"
          title={
            clipCount
              ? `Paste the copied texture${clipCount > 1 ? 's' : ''} below this one`
              : 'Nothing copied yet'
          }
          disabled={clipCount === 0}
          onClick={() => pasteTextures(tex.id)}
        />
        <button
          type="button"
          className={styles.x}
          title="Remove texture"
          aria-label="Remove texture"
          onClick={() => {
            if (painting) setPaintTexture(null);
            clearMask(tex.id);
            remove(tex.id);
          }}
        >
          ×
        </button>
      </div>
      {!collapsed && (
        <>
          {tex.type === 'decal' && (
            <div className={styles.maskRow}>
              <span className={hasImage ? styles.imgLoaded : styles.hint}>
                <ImageThumb imageKey={tex.id} />
                {hasImage ? 'Image loaded' : 'No image yet'}
              </span>
              <label className={styles.fileBtn} htmlFor={fileId}>
                {hasImage ? 'Replace…' : 'Load image…'}
              </label>
              <input
                id={fileId}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void loadDecalImage(tex.id, file);
                  e.target.value = '';
                }}
              />
            </div>
          )}
          {tex.type !== 'decal' && (
            <RangeSlider
              value={{ from: tex.from, solidFrom: tex.solidFrom, solid: tex.solid, to: tex.to }}
              onChange={(r) => patch(tex.id, r)}
            />
          )}
          {FIELDS[tex.type].map((f) => (
            <Slider
              key={f.key}
              label={f.label}
              value={tex[f.key] ?? 0}
              hint={f.hint}
              min={f.min}
              max={f.max}
              step={f.step}
              unit={f.unit}
              onChange={(v) => patch(tex.id, { [f.key]: v })}
            />
          ))}
          {tex.type === 'ledge' && (
            <>
              <CurveEditor
                label="Outdent over height"
                xLabel="height in range"
                yLabel="outdent"
                points={tex.curveV ?? CLOSE_SLOWLY}
                presets={[
                  ['Close slowly', CLOSE_SLOWLY],
                  ['Bridge back', BRIDGE_BACK],
                  ['Stay open', STAY_OPEN],
                ]}
                onChange={(curveV) => patch(tex.id, { curveV })}
              />
              <CurveEditor
                label="Outdent around"
                xLabel="angle around"
                yLabel="outdent"
                points={tex.curveA ?? ALL_AROUND}
                presets={[
                  ['All around', ALL_AROUND],
                  ['One side', ONE_SIDE],
                ]}
                onChange={(curveA) => patch(tex.id, { curveA })}
              />
            </>
          )}
          {tex.type === 'offset' && <PatternTools tex={tex} which="pattern" />}
          {tex.type === 'reduce' && (
            <>
              <Toggle
                label="Also inwards"
                title={REDUCE_HINTS.inward}
                checked={!!tex.ohInward}
                onChange={(ohInward) => patch(tex.id, { ohInward })}
              />
              <p className={styles.hint}>
                Smooths what the textures above it made, where it leans out too far. Textures below
                it are added afterwards and may lean out again. Shows in Layers and Print preview.
              </p>
            </>
          )}
          {tex.type === 'decal' && (
            <>
              <PlacementControls value={tex} onChange={(v) => patch(tex.id, v)} />
              <Toggle
                label="Invert (bright = engraved)"
                checked={tex.invert}
                onChange={(invert) => patch(tex.id, { invert })}
              />
              <div className={styles.maskRow}>
                <span className={styles.hint}>
                  {placingDecal ? 'Point at the model, click to place' : 'Or place it by clicking'}
                </span>
                <Button
                  small
                  variant={placingDecal ? 'primary' : 'default'}
                  title={
                    placingDecal
                      ? 'Leave placing; the picture stays where it was'
                      : 'The picture follows the pointer over the model; a click places it'
                  }
                  onClick={() => (placingDecal ? cancelPlacing() : startPlacing(tex.id, false))}
                >
                  {placingDecal ? 'Cancel placing' : 'Place on model'}
                </Button>
              </div>
            </>
          )}
          {/* where and how it applies: below a line, apart from the texture's own settings */}
          {tex.type !== 'twist' && <div className={styles.divider} />}
          {layered && (
            <SelectField
              label="Blend"
              value={tex.blend}
              options={BLENDS}
              onChange={(blend: BlendMode) => patch(tex.id, { blend })}
            />
          )}
          {whereOnly && (
            <SelectField
              label="Where"
              value={tex.blend === 'clip' || tex.blend === 'clipOut' ? tex.blend : 'add'}
              options={WHERE}
              onChange={(blend: BlendMode) => patch(tex.id, { blend })}
            />
          )}
          {tex.type !== 'twist' && (
            <div className={styles.maskRow}>
              <span className={hasMask ? styles.maskOn : styles.hint}>
                {hasMask ? 'Painted area only' : 'Applies everywhere'}
              </span>
              <Button
                small
                variant={painting ? 'primary' : 'default'}
                onClick={() => setPaintTexture(painting ? null : tex.id)}
              >
                {painting ? 'Stop painting' : 'Paint mask'}
              </Button>
            </div>
          )}
          {painting && <PaintTools id={tex.id} />}
          {tex.type !== 'twist' && <PatternTools tex={tex} />}
        </>
      )}
    </div>
  );
}

export function TexturesPanel() {
  const textures = useSettingsStore((s) => s.textures);
  const addTexture = useSettingsStore((s) => s.addTexture);
  const moveTo = useSettingsStore((s) => s.moveTextureTo);
  const clipCount = useTextureClipboard((s) => s.items.length);
  const [dragId, setDragId] = useState<string | null>(null);
  /** insertion position (0..length) shown while dragging */
  const [drop, setDrop] = useState<number | null>(null);
  const stopDrag = () => {
    setDragId(null);
    setDrop(null);
  };
  // a click anywhere else in this pane (outside the selected card) unselects the texture
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = e.target as Element;
      const pane = paneRef.current?.closest('[data-pane-body]');
      if (!pane?.contains(el) || el.closest('[data-texhead]')) return;
      const sel = useUiStore.getState().selectedTex;
      if (sel && el.closest('[data-texcard]')?.getAttribute('data-texcard') !== sel)
        useUiStore.getState().setSelectedTex(null);
    };
    window.addEventListener('pointerdown', down);
    return () => window.removeEventListener('pointerdown', down);
  }, []);
  const over = (i: number) => (e: DragEvent) => {
    if (!dragId) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setDrop(e.clientY > box.top + box.height / 2 ? i + 1 : i);
  };
  const dropHere = (e: DragEvent) => {
    e.preventDefault();
    const from = textures.findIndex((x) => x.id === dragId);
    if (dragId && drop !== null && from >= 0) moveTo(dragId, drop > from ? drop - 1 : drop);
    stopDrag();
  };
  return (
    <Section title="Textures" defaultOpen>
      <div className={styles.addRow} ref={paneRef}>
        <select
          aria-label="Add texture"
          value=""
          onChange={(e) => {
            if (e.target.value) addTexture(e.target.value as TextureType);
          }}
        >
          <option value="">+ Add texture…</option>
          {(Object.keys(TEXTURE_NAMES) as TextureType[]).map((k) => (
            <option key={k} value={k}>
              {TEXTURE_NAMES[k]}
            </option>
          ))}
        </select>
        <MenuButton
          label="Texture stack"
          items={[
            {
              label: 'Copy stack',
              title: 'Copy all textures of this project, to paste them into another one',
              disabled: textures.length === 0,
              onSelect: copyStack,
            },
            {
              label: clipCount > 1 ? `Paste stack (${clipCount})` : 'Paste stack',
              title: clipCount
                ? 'Paste the copied textures at the end of the stack'
                : 'Nothing copied yet',
              disabled: clipCount === 0,
              onSelect: () => pasteTextures(),
            },
          ]}
        />
      </div>
      <div className={styles.textures}>
        {textures.length === 0 && <p className={styles.hint}>No textures yet. Add one above.</p>}
        {textures.map((t, i) => (
          <div
            key={t.id}
            className={[
              styles.texSlot,
              t.id === dragId ? styles.dragging : '',
              drop === i ? styles.dropBefore : '',
              drop === textures.length && i === textures.length - 1 ? styles.dropAfter : '',
            ].join(' ')}
            onDragOver={over(i)}
            onDrop={dropHere}
          >
            <TextureCard
              tex={t}
              drag={{
                start: (e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', t.id);
                  const card = e.currentTarget.closest('[data-texcard]');
                  if (card) e.dataTransfer.setDragImage(card, 12, 12);
                  // after the browser has taken its drag snapshot, or some browsers cancel the drag
                  setTimeout(() => setDragId(t.id), 0);
                },
                end: stopDrag,
              }}
            />
          </div>
        ))}
      </div>
    </Section>
  );
}
