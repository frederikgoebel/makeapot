import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { APP_VERSION, CHANGELOG } from '../src/domain/changelog';

const parse = (v: string) => v.split('.').map(Number);

describe('changelog', () => {
  it('matches package.json and is newest first, in semver', () => {
    expect(APP_VERSION).toBe(pkg.version);
    for (const r of CHANGELOG) expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (let i = 1; i < CHANGELOG.length; i++) {
      const [a, b] = [parse(CHANGELOG[i - 1].version), parse(CHANGELOG[i].version)];
      const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
      expect(newer).toBeGreaterThan(0);
    }
  });
});
