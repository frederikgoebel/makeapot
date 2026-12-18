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
    version: '1.6.0',
    date: '2026-12-18',
    kind: 'minor',
    changes: [
      {
        theme: 'STL import',
        items: [
          'Starts in Standard layers, 20 % infill, closed top',
          'Units first, then optional scale to fit',
        ],
      },
    ],
  },
  {
    version: '1.5.4',
    date: '2026-12-17',
    kind: 'patch',
    changes: [
      {
        theme: 'Preview',
        items: ['Overhang over cutouts'],
      },
    ],
  },
  {
    version: '1.5.3',
    date: '2026-12-16',
    kind: 'patch',
    changes: [
      {
        theme: 'Preview',
        items: ['Speed, bead width and layer height colouring always available'],
      },
    ],
  },
  {
    version: '1.5.2',
    date: '2026-12-16',
    kind: 'patch',
    changes: [
      {
        theme: 'Slicing',
        items: [
          'Cutouts follow the wall without clay instead of travelling across',
          'Moves without clay shown in the travel colour',
        ],
      },
    ],
  },
  {
    version: '1.5.1',
    date: '2026-12-16',
    kind: 'patch',
    changes: [
      {
        theme: 'Masks',
        items: [
          'Grid: shift around and up/down for the whole grid',
          'Grid: fewer settings (no size, stretch, warp, coverage, soft edge, seed)',
          'Checkerboard pattern removed',
        ],
      },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-16',
    kind: 'minor',
    changes: [
      { theme: 'Textures', items: ['Cutouts texture again, cut where its masks apply'] },
      {
        theme: 'Masks',
        items: [
          'Grid mask pattern: circles, squares, triangles or a painted shape',
          'Grid shape size, space between shapes, row and column shift',
        ],
      },
      { theme: 'Fixes', items: ['Grid column shift misaligned with the columns'] },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-16',
    kind: 'minor',
    changes: [
      {
        theme: 'Textures',
        items: [
          'Grid texture: circles, squares, triangles or a painted shape',
          'Grid spacing and row / column shift',
          'Cutouts, shape masks and tiled painting merged into Grid',
        ],
      },
      { theme: 'Masks', items: ['Paint mask button replaces the Everywhere / Painted switch'] },
      { theme: 'Slicing', items: ['Optional hop over grid holes'] },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-16',
    kind: 'minor',
    changes: [
      { theme: 'Textures', items: ['Cutouts'] },
      {
        theme: 'Masks',
        items: ['Shape grids: squares, circles, triangles', 'Tiled mask painting'],
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-12',
    kind: 'minor',
    changes: [{ theme: 'Slicing', items: ['Zigzag infill'] }],
  },
  {
    version: '1.1.3',
    date: '2026-12-12',
    kind: 'patch',
    changes: [{ theme: 'Slicing', items: ['Separate Walls and Infill panels'] }],
  },
  {
    version: '1.1.2',
    date: '2026-12-12',
    kind: 'patch',
    changes: [
      {
        theme: 'Fixes',
        items: [
          'Domes and spheres cut off at the top',
          'No infill or extra walls with open top curves',
          'Scale to fit limited to 400 %',
        ],
      },
    ],
  },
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
