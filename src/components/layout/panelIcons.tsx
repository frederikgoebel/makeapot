import type { ReactElement } from 'react';
import type { PanelId } from '../../store/layoutStore';

const S = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** Line icons for the panel tabs. */
export const PANEL_ICONS: Record<PanelId, ReactElement> = {
  project: (
    <svg {...S} aria-hidden>
      <path d="M3 7.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2h9A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
      <path d="M12 11v5m-2.5-2.5L12 16l2.5-2.5" />
    </svg>
  ),
  profiles: (
    <svg {...S} aria-hidden>
      <path d="M4 4h16v5H4z" />
      <path d="M9 9v3l3 3 3-3V9" />
      <path d="M12 15v2" />
      <path d="M6 20h12" />
    </svg>
  ),
  model: (
    <svg {...S} aria-hidden>
      <path d="M9 3h6" />
      <path d="M9.5 3c0 2-3.5 4-3.5 8.5S8 19 8 21h8c0-2 2-5 2-9.5S14.5 5 14.5 3" />
    </svg>
  ),
  textures: (
    <svg {...S} aria-hidden>
      <path d="M3 7c2-2 4 2 6 0s4 2 6 0 4 2 6 0" />
      <path d="M3 12c2-2 4 2 6 0s4 2 6 0 4 2 6 0" />
      <path d="M3 17c2-2 4 2 6 0s4 2 6 0 4 2 6 0" />
    </svg>
  ),
};
