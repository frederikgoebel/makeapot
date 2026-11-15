/* global console */
// Collects the libraries the app ships (the runtime dependencies and everything they depend on)
// with their licences, and writes
//   src/domain/thirdParty.json        list shown in the "About & licences" popup
//   public/third-party-licenses.txt   the full licence texts / notices, linked from the popup
// Run after changing dependencies: npm run licenses
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const direct = Object.keys(own.dependencies ?? {});

/** Licence texts for packages that ship none (or only point to a web page). */
const KNOWN_TEXT = {
  'clipper-lib':
    'Clipper - polygon clipping and offsetting library\nAuthor: Angus Johnson, http://www.angusj.com\nCopyright Angus Johnson 2010-2017\n\nUse, modification & distribution is subject to Boost Software License Ver 1.\nhttp://www.boost.org/LICENSE_1_0.txt',
};
// package.json without a licence field, or a non-SPDX one (checked against the package's licence file)
const KNOWN_LICENSE = { 'clipper-lib': 'BSL-1.0', 'webgl-constants': 'MIT' };
const KNOWN_URL = {
  maath: 'https://github.com/pmndrs/maath',
  '@mediapipe/tasks-vision': 'https://github.com/google-ai-edge/mediapipe',
};
const SPDX_URL = (id) => `https://spdx.org/licenses/${id}.html`;

function findPkg(name, from) {
  // node resolution: nested node_modules first, then up the tree
  let dir = from;
  for (;;) {
    const p = join(dir, 'node_modules', name);
    if (existsSync(join(p, 'package.json'))) return p;
    const up = dirname(dir);
    if (up === dir || !dir.startsWith(root)) return null;
    dir = up;
  }
}

const repoUrl = (pkg) => {
  const r = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  if (KNOWN_URL[pkg.name]) return KNOWN_URL[pkg.name];
  if (!r) return pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`;
  return r
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^github:/, 'https://github.com/')
    .replace(/^(?!https?:)([\w-]+\/[\w.-]+)$/, 'https://github.com/$1')
    .replace(/\.git$/, '');
};
const licenseOf = (pkg) =>
  KNOWN_LICENSE[pkg.name] ??
  (typeof pkg.license === 'string'
    ? pkg.license
    : (pkg.license?.type ?? pkg.licenses?.map((l) => l.type ?? l).join(' OR ') ?? 'unknown'));

const seen = new Map();
function visit(name, from, isDirect) {
  const dir = findPkg(name, from);
  if (!dir) return; // optional dependency not installed
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) {
    if (isDirect) seen.get(key).direct = true;
    return;
  }
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(f));
  const text = KNOWN_TEXT[pkg.name] ?? (file ? readFileSync(join(dir, file), 'utf8').trim() : '');
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
  seen.set(key, {
    name: pkg.name,
    version: pkg.version,
    license: licenseOf(pkg),
    url: repoUrl(pkg),
    author: author?.replace(/\s*<[^>]*>/, '').replace(/\s*\([^)]*\)/, '') || undefined,
    direct: isDirect,
    text,
  });
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }))
    visit(dep, dir, false);
}
for (const d of direct) visit(d, root, true);

const list = [...seen.values()].sort(
  (a, b) => Number(b.direct) - Number(a.direct) || a.name.localeCompare(b.name),
);
const licenses = [...new Set(list.map((l) => l.license))].sort();

writeFileSync(
  join(root, 'src/domain/thirdParty.json'),
  JSON.stringify(
    {
      licenses: Object.fromEntries(licenses.map((l) => [l, SPDX_URL(l.replace(/[()*]/g, ''))])),
      packages: list.map(({ text, ...rest }) => ({ ...rest, hasText: !!text })),
    },
    null,
    2,
  ) + '\n',
);

const sep = '\n\n' + '='.repeat(78) + '\n\n';
writeFileSync(
  join(root, 'public/third-party-licenses.txt'),
  `Clay Slicer - third-party software\n\nThis app includes the following open-source libraries. Their licence texts and\ncopyright notices follow.${sep}` +
    list
      .map(
        (l) =>
          `${l.name} ${l.version}\nLicence: ${l.license}\n${l.url}\n\n${l.text || `The npm package contains no licence file. It is published under the ${l.license} licence${l.author ? ` by ${l.author}` : ''}.\nLicence text: ${SPDX_URL(l.license)}\nSource and notices: ${l.url}`}`,
      )
      .join(sep) +
    '\n',
);
console.log(
  `${list.length} packages (${list.filter((l) => l.direct).length} direct): ${licenses.join(', ')}`,
);
