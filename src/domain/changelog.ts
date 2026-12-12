/**
 * What changed in each version (semver: major = breaks projects or ways of working, minor = new
 * features, patch = fixes). Newest first; shown in About → Changelog.
 */
export interface Release {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  kind: 'major' | 'minor' | 'patch';
  /** grouped by theme */
  changes: { theme: string; items: string[] }[];
}

export const CHANGELOG: Release[] = [
  {
    version: '1.1.1',
    date: '2026-12-10',
    kind: 'patch',
    changes: [{ theme: 'Preview', items: ['Measure tool follows the layer range'] }],
  },
  {
    version: '1.1.0',
    date: '2026-12-10',
    kind: 'minor',
    changes: [
      { theme: 'Preview', items: ['Measure tool: distance and radius, print and dried size'] },
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-10',
    kind: 'patch',
    changes: [{ theme: 'Fixes', items: ['Safari crash after slicing'] }],
  },
  {
    version: '1.0.0',
    date: '2026-12-09',
    kind: 'major',
    changes: [
      {
        theme: 'General',
        items: [
          'Local, in-browser slicing',
          'Projects',
          'Undo history',
          'Dockable panels',
          'View cube',
          'Changelog',
        ],
      },
      {
        theme: 'Model',
        items: [
          'STL import with unit detection',
          'Design tool (lofted sections)',
          'Example models',
          'Scale, rotation, shrinkage compensation',
        ],
      },
      {
        theme: 'Profiles',
        items: ['Printer, nozzle and clay profiles', 'Profile wizard'],
      },
      {
        theme: 'Slicing',
        items: [
          'Spiral, layered and standard modes',
          'Walls and infill',
          'Top layers',
          'Floors',
          'Pause after floor',
          'Non-planar tops',
          'Travel, z-hop, retraction',
          'Seam blend',
          'Seam placement',
          'Overhang reduction',
        ],
      },
      {
        theme: 'Textures',
        items: [
          'Textures',
          'Texture stack and blend modes',
          'Texture groups',
          'Image textures',
          'Texture copy and paste',
          'Texture scaling',
        ],
      },
      {
        theme: 'Masks',
        items: ['Surface mask painting', 'Mask patterns', 'Mask overlay'],
      },
      {
        theme: 'Preview',
        items: ['Layer and print preview', 'Moiré reduction', 'Print estimates'],
      },
      {
        theme: 'Export',
        items: ['G-code export', '3DM and mesh export'],
      },
    ],
  },
];

export const APP_VERSION = CHANGELOG[0].version;
