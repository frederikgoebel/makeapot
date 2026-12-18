import { shapeKey } from '../../core/textures/grid';
import { PaintTools } from './PaintTools';
import type { BlendMode, TextureLayer, TextureType } from '../../core/types';
import { BLENDS, FIELDS, REDUCE_HINTS } from '../../domain/textureFields';
import { cancelPlacing, startPlacing } from '../../actions/placementActions';
import {
  ALL_AROUND,
  BRIDGE_BACK,
  CLOSE_SLOWLY,
  ONE_SIDE,
  STAY_OPEN,
  TEXTURE_NAMES,
} from '../../domain/print';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { isGroup, subtree } from '../../core/textures/tree';
import { maskImageKey, patternImageKey } from '../../actions/imageActions';
import { DEFAULT_PATTERN } from '../../core/textures/noise';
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
import { PanelBody, SelectField, Toggle } from '../ui/controls';
import { TextureThumb } from './TextureThumb';
import { PatternControls } from './PatternControls';
import { CurveEditor } from '../ui/CurveEditor';
import { RangeSlider } from '../ui/RangeSlider';
import { Slider } from '../ui/Slider';
import { MenuButton } from '../ui/Menu';
import styles from './panels.module.css';

interface DragApi {
  start: (e: DragEvent) => void;
  end: () => void;
}

/** Where a dragged texture would go: into a group (none: the top), before a sibling (null: last). */
interface DropAt {
  parent: string | undefined;
  before: string | null;
}

interface DragState {
  dragId: string | null;
  drop: DropAt | null;
  /** a group cannot go into itself or its contents */
  banned: Set<string>;
  setDrop: (d: DropAt | null) => void;
  start: (id: string) => void;
  stop: () => void;
  commit: (e: DragEvent) => void;
}

const DragCtx = createContext<DragState | null>(null);

/** A texture's name in labels: a group's own name. */
const nameOf = (tex: TextureLayer) =>
  isGroup(tex) ? tex.name?.trim() || 'Group' : TEXTURE_NAMES[tex.type];

/** The "+ Add texture…" menu (into a group when `parent` is set; groups can hold groups). */
function AddTexture({ parent }: { parent?: string }) {
  const addTexture = useSettingsStore((s) => s.addTexture);
  return (
    <select
      className={parent ? styles.groupAdd : undefined}
      aria-label={parent ? 'Add texture to this group' : 'Add texture'}
      value=""
      onChange={(e) => {
        if (e.target.value) addTexture(e.target.value as TextureType, parent);
      }}
    >
      <option value="">{parent ? '+ Add…' : '+ Add texture…'}</option>
      {(Object.keys(TEXTURE_NAMES) as TextureType[])
        .filter((k) => k !== 'group')
        .map((k) => (
          <option key={k} value={k}>
            {TEXTURE_NAMES[k]}
          </option>
        ))}
      <option value="group">Group (holds textures)</option>
    </select>
  );
}

/**
 * The textures of one level of the stack (the top, or a group's contents), in order, each a
 * drop target: dragged textures go above or below it, into this level.
 */
function StackList({ parent }: { parent?: string }) {
  const textures = useSettingsStore((s) => s.textures);
  const d = useContext(DragCtx)!;
  const items = textures.filter((t) => t.parent === parent);
  const allowed = !d.dragId || !parent || !d.banned.has(parent);
  const set = (at: DropAt) => {
    if (!d.drop || d.drop.parent !== at.parent || d.drop.before !== at.before) d.setDrop(at);
  };
  const over = (i: number) => (e: DragEvent) => {
    if (!d.dragId || !allowed) return;
    e.preventDefault();
    e.stopPropagation(); // the innermost list decides
    const box = e.currentTarget.getBoundingClientRect();
    const below = e.clientY > box.top + box.height / 2;
    set({ parent, before: below ? (items[i + 1]?.id ?? null) : items[i].id });
  };
  const here = (before: string | null) =>
    d.dragId !== null && d.drop !== null && d.drop.parent === parent && d.drop.before === before;
  if (items.length === 0)
    return parent ? (
      <div
        className={here(null) ? `${styles.groupEmpty} ${styles.groupEmptyOn}` : styles.groupEmpty}
        onDragOver={(e) => {
          if (!d.dragId || !allowed) return;
          e.preventDefault();
          e.stopPropagation();
          set({ parent, before: null });
        }}
        onDrop={d.commit}
      >
        Empty: drag textures here or add one.
      </div>
    ) : (
      <p className={styles.hint}>No textures yet. Add one above.</p>
    );
  return (
    <div className={parent ? styles.groupList : styles.textures}>
      {items.map((t, i) => (
        <div
          key={t.id}
          className={[
            styles.texSlot,
            t.id === d.dragId ? styles.dragging : '',
            here(t.id) ? styles.dropBefore : '',
            i === items.length - 1 && here(null) ? styles.dropAfter : '',
          ].join(' ')}
          onDragOver={over(i)}
          onDrop={d.commit}
        >
          <TextureCard
            tex={t}
            drag={{
              start: (e) => {
                e.stopPropagation();
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', t.id);
                const card = e.currentTarget.closest('[data-texcard]');
                if (card) e.dataTransfer.setDragImage(card, 12, 12);
                // after the browser has taken its drag snapshot, or some browsers cancel the drag
                setTimeout(() => d.start(t.id), 0);
              },
              end: d.stop,
            }}
          />
        </div>
      ))}
    </div>
  );
}

/** blobs and flow do not blend with the wall offset, but can follow the layer above */
const WHERE = [
  ['add', 'Everywhere in range'],
  ['clip', 'Only where the layer above applies'],
  ['clipOut', 'Only where the layer above does not'],
] as const satisfies readonly (readonly [BlendMode, string])[];

/** Where the texture applies: noise, stripes or an image, on top of the painted area. */
/**
 * A pattern (noise, stripes, image, curvature ...): the mask pattern of a texture, or the shape
 * of an Offset texture (`which = 'pattern'`, never "none", its picture under `<id>~pat`).
 */
function PatternTools({ tex, which = 'mask' }: { tex: TextureLayer; which?: 'mask' | 'pattern' }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const own = which === 'pattern';
  // an offset texture places its own pattern's picture
  const placing = useUiStore(
    (s) => s.paint.textureId === tex.id && s.paint.placeImage && own === (tex.type === 'offset'),
  );
  return (
    <PatternControls
      pattern={(own ? (tex.pattern ?? DEFAULT_PATTERN) : tex.maskPattern) ?? null}
      onChange={(p) => patch(tex.id, own ? { pattern: p ?? DEFAULT_PATTERN } : { maskPattern: p })}
      imageKey={own ? patternImageKey(tex.id) : maskImageKey(tex.id)}
      own={own}
      label={own ? 'Type' : 'Mask pattern'}
      placing={placing}
      onPlace={(start) => (start ? startPlacing(tex.id) : cancelPlacing())}
    />
  );
}

const ICONS = {
  duplicate: 'M5.5 5.5h7v7h-7zM3.5 10.5v-7h7',
  copy: 'M6 3h4M5 4.500h6v9H5zM7 3a1 1 0 0 1 2 0',
  paste: 'M6 3h4M4.500 4.500h7v9h-7zM7 3a1 1 0 0 1 2 0M6.500 9h3M8 7.500v3',
  ungroup: 'M2.500 3.500h4v4h-4zM9.500 8.500h4v4h-4zM7.500 5.500h2v2M8.500 10.500h-2v-2',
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

/**
 * Paint a texture's (or group's) mask: it applies everywhere until something is painted, then
 * only where it is painted ("Clear mask" in the paint tools makes it apply everywhere again).
 */
function PaintMaskButton({ tex, small }: { tex: TextureLayer; small?: boolean }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const painting = useUiStore(
    (s) => s.paint.textureId === tex.id && !s.paint.placeImage && !s.paint.shape,
  );
  const setPaintTexture = useUiStore((s) => s.setPaintTexture);
  const painted = useMaskStore((s) => Boolean(s.masks[tex.id])) && tex.paintOnly !== false;
  const what = isGroup(tex) ? 'group' : 'texture';
  const toggle = () => {
    // older saves could switch a painted mask off: painting switches it on again
    if (tex.paintOnly === false) patch(tex.id, { paintOnly: undefined });
    setPaintTexture(painting ? null : tex.id);
  };
  if (small)
    return (
      <button
        type="button"
        className={`${styles.paintBtn} ${styles.groupPaint}`}
        aria-pressed={painting}
        title={`Paint on the model where the ${what} applies (everywhere until you paint)`}
        onClick={toggle}
      >
        {painting ? 'Stop' : painted ? 'Painted' : 'Paint'}
      </button>
    );
  return (
    <div className={styles.paintBox}>
      <span>
        {painting
          ? `Paint on the model where the ${what} applies.`
          : painted
            ? `The ${what} applies only where it is painted.`
            : `The ${what} applies everywhere until you paint where.`}
      </span>
      <button type="button" className={styles.paintBtn} aria-pressed={painting} onClick={toggle}>
        {painting ? 'Stop painting' : 'Paint mask'}
      </button>
    </div>
  );
}

/**
 * A group of related settings in a texture card: a small title, and a line above it that
 * separates it from the group before.
 */
function Group({
  title,
  first,
  children,
}: {
  title: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={first ? styles.group : `${styles.group} ${styles.groupSep}`}>
      <h4 className={styles.groupTitle}>{title}</h4>
      {children}
    </section>
  );
}

/** The blends of a group, short (the group's row has little room). */
const GROUP_BLENDS = [
  ['add', 'Add'],
  ['max', 'Max'],
  ['replace', 'Replace'],
  ['clip', 'Mask by above'],
  ['clipOut', 'Mask by above, inverted'],
] as const satisfies readonly (readonly [BlendMode, string])[];

/**
 * A group's options, packed tight: blend and the paint button on one row, the mask pattern
 * below, then the textures inside it.
 */
function GroupBody({ tex }: { tex: TextureLayer }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const painting = useUiStore(
    (s) => s.paint.textureId === tex.id && !s.paint.placeImage && !s.paint.shape,
  );
  return (
    <div className={styles.groupBody}>
      <div className={styles.groupRow}>
        <select
          aria-label="Blend"
          title="How the group's result combines with the textures above it"
          value={tex.blend}
          onChange={(e) => patch(tex.id, { blend: e.target.value as BlendMode })}
        >
          {GROUP_BLENDS.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
        <PaintMaskButton tex={tex} small />
      </div>
      {painting && <PaintTools id={tex.id} />}
      <PatternTools tex={tex} />
      <StackList parent={tex.id} />
      <AddTexture parent={tex.id} />
    </div>
  );
}

function TextureCard({ tex, drag }: { tex: TextureLayer; drag: DragApi }) {
  const patch = useSettingsStore((s) => s.patchTexture);
  const remove = useSettingsStore((s) => s.removeTexture);
  const painting = useUiStore(
    (s) => s.paint.textureId === tex.id && !s.paint.placeImage && !s.paint.shape,
  );
  const setPaintTexture = useUiStore((s) => s.setPaintTexture);
  const clearMask = useMaskStore((s) => s.clear);
  const move = useSettingsStore((s) => s.moveTexture);
  const collapsed = useUiStore((s) => Boolean(s.collapsedTex[tex.id]));
  const setCollapsed = useUiStore((s) => s.setTexCollapsed);
  const clipCount = useTextureClipboard((s) => s.items.length);
  const group = isGroup(tex);
  const ungroupTexture = useSettingsStore((s) => s.ungroupTexture);
  const whereOnly =
    tex.type === 'blobs' || tex.type === 'flow' || tex.type === 'reduce' || tex.type === 'cutout';
  const layered = tex.type !== 'twist' && !whereOnly;
  const selected = useUiStore((s) => s.selectedTex === tex.id);
  const setSelectedTex = useUiStore((s) => s.setSelectedTex);

  return (
    <div
      className={[
        styles.tex,
        selected ? styles.texSelected : '',
        group ? styles.texGroup : '',
      ].join(' ')}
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
          title="Drag to reorder (applied top to bottom), also into and out of groups. Arrow keys move it within its group."
          aria-label={`Reorder ${nameOf(tex)}`}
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
        {!group && <TextureThumb tex={tex} />}
        <input
          type="checkbox"
          aria-label={`Enable ${nameOf(tex)}`}
          checked={tex.enabled}
          onChange={(e) => patch(tex.id, { enabled: e.target.checked })}
        />
        {group ? (
          <input
            className={styles.groupName}
            aria-label="Group name"
            value={tex.name ?? ''}
            placeholder="Group"
            onChange={(e) => patch(tex.id, { name: e.target.value })}
          />
        ) : (
          <strong>{TEXTURE_NAMES[tex.type]}</strong>
        )}
        {group && (
          <IconButton
            icon="ungroup"
            label={`Ungroup ${nameOf(tex)}`}
            title="Ungroup: the textures inside stay where they are, the group goes"
            onClick={() => ungroupTexture(tex.id)}
          />
        )}
        <IconButton
          icon="duplicate"
          label={`Duplicate ${nameOf(tex)}`}
          title={
            group
              ? 'Duplicate (a copy right below, with everything inside it)'
              : 'Duplicate (a copy right below, with its masks and pictures)'
          }
          onClick={() => duplicateTexture(tex.id)}
        />
        <IconButton
          icon="copy"
          label={`Copy ${nameOf(tex)}`}
          title={
            group
              ? 'Copy this group with everything inside it, to paste it here or in another project'
              : 'Copy this texture, to paste it here or in another project'
          }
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
          title={group ? 'Remove the group and everything inside it' : 'Remove texture'}
          aria-label={group ? 'Remove group' : 'Remove texture'}
          onClick={() => {
            const ids = subtree(useSettingsStore.getState().textures, tex.id).map((l) => l.id);
            if (ids.includes(useUiStore.getState().paint.textureId ?? '')) setPaintTexture(null);
            for (const id of ids) {
              clearMask(id);
              clearMask(shapeKey(`${id}~mask`));
              clearMask(shapeKey(`${id}~pat`));
            }
            remove(tex.id);
          }}
        >
          ×
        </button>
      </div>
      {!collapsed && group && <GroupBody tex={tex} />}
      {!collapsed && !group && (
        <>
          {/* the texture itself (cutouts have no settings: their masks are what they do) */}

          {!group && tex.type !== 'cutout' && (
            <Group title="Settings" first>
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
              {tex.type === 'reduce' && (
                <>
                  <Toggle
                    label="Also inwards"
                    title={REDUCE_HINTS.inward}
                    checked={!!tex.ohInward}
                    onChange={(ohInward) => patch(tex.id, { ohInward })}
                  />
                  <p className={styles.hint}>
                    Smooths what the textures above it made, where it leans out too far. Textures
                    below it are added afterwards and may lean out again. Shows in Layers and Print
                    preview.
                  </p>
                </>
              )}
            </Group>
          )}
          {/* an Offset texture's pattern: what it pushes out */}
          {tex.type === 'offset' && (
            <Group title="Pattern">
              <PatternTools tex={tex} which="pattern" />
            </Group>
          )}
          {/* where it applies: the height range, a painted mask, a mask pattern */}
          <Group title="Where it applies" first={group || tex.type === 'cutout'}>
            {!group && (
              <RangeSlider
                value={{ from: tex.from, solidFrom: tex.solidFrom, solid: tex.solid, to: tex.to }}
                onChange={(r) => patch(tex.id, r)}
              />
            )}
            {tex.type !== 'twist' && (
              <>
                <PaintMaskButton tex={tex} />
                {painting && <PaintTools id={tex.id} />}
                <PatternTools tex={tex} />
              </>
            )}
          </Group>
          {/* how it combines with the textures above */}
          {(layered || whereOnly) && (
            <Group title={group ? 'Combine (the group as one layer)' : 'Combine'}>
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
            </Group>
          )}
        </>
      )}
    </div>
  );
}

export function TexturesPanel() {
  const textures = useSettingsStore((s) => s.textures);
  const moveInto = useSettingsStore((s) => s.moveTextureInto);
  const clipCount = useTextureClipboard((s) => s.items.length);
  const [dragId, setDragId] = useState<string | null>(null);
  /** where the dragged texture would go, shown while dragging */
  const [drop, setDrop] = useState<DropAt | null>(null);
  // a click anywhere else in this pane (outside the selected card) unselects the texture
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = e.target as Element;
      const pane = paneRef.current?.closest('[data-pane-body]');
      if (!pane?.contains(el) || el.closest('[data-texhead]')) return;
      const sel = useUiStore.getState().selectedTex;
      if (sel && !el.closest(`[data-texcard="${sel}"]`)) useUiStore.getState().setSelectedTex(null);
    };
    window.addEventListener('pointerdown', down);
    return () => window.removeEventListener('pointerdown', down);
  }, []);
  const drag = useMemo((): DragState => {
    const stop = () => {
      setDragId(null);
      setDrop(null);
    };
    return {
      dragId,
      drop,
      banned: new Set(dragId ? subtree(textures, dragId).map((l) => l.id) : []),
      setDrop,
      start: setDragId,
      stop,
      commit: (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dragId && drop) moveInto(dragId, drop.parent, drop.before);
        stop();
      },
    };
  }, [dragId, drop, textures, moveInto]);
  return (
    <PanelBody>
      <div className={styles.addRow} ref={paneRef}>
        <AddTexture />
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
      <DragCtx.Provider value={drag}>
        <StackList />
      </DragCtx.Provider>
    </PanelBody>
  );
}
