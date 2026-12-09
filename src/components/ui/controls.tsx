import { useSectionStore } from '../../store/sectionStore';
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import styles from './controls.module.css';
import tabStyles from './tabs.module.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger';
  small?: boolean;
};

export function Button({ variant = 'default', small, className, ...rest }: ButtonProps) {
  const cls = [
    styles.btn,
    variant === 'primary' && styles.primary,
    variant === 'danger' && styles.danger,
    small && styles.small,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <button type="button" className={cls} {...rest} />;
}

export function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  // the open state lives in a store, so it survives switching tabs (the panel is unmounted then)
  const open = useSectionStore((s) => s.open[title] ?? defaultOpen);
  const setOpen = useSectionStore((s) => s.setOpen);
  return (
    <details
      className={styles.section}
      open={open}
      onToggle={(e) => setOpen(title, e.currentTarget.open)}
    >
      <summary>{title}</summary>
      <div className={styles.sectionBody}>{children}</div>
    </details>
  );
}

/** The content of a panel that holds a single card: no header to fold, just the body. */
export function PanelBody({ children }: { children: ReactNode }) {
  return <div className={styles.panelBody}>{children}</div>;
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** tooltip */
  title?: string;
}) {
  return (
    <label className={styles.toggle} title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function TextAreaField({
  label,
  value,
  rows = 5,
  onChange,
}: {
  label: string;
  value: string;
  rows?: number;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className={styles.area}>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={rows}
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  titles,
  variant = 'segmented',
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
  /** options that cannot be picked right now */
  disabled?: (v: T) => boolean;
  /** tooltip per option */
  titles?: Partial<Record<T, string>>;
  /** 'tabs': folder tabs on top of a panel (see tabs.module.css) */
  variant?: 'segmented' | 'tabs';
}) {
  const tabs = variant === 'tabs';
  return (
    <div className={tabs ? tabStyles.bar : styles.seg} role="group" aria-label={label}>
      {options.map(([v, name]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          title={titles?.[v]}
          disabled={disabled?.(v)}
          className={
            tabs
              ? `${tabStyles.tab} ${v === value ? tabStyles.on : ''}`
              : v === value
                ? styles.on
                : undefined
          }
          onClick={() => onChange(v)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
