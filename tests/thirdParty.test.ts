import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import thirdParty from '../src/domain/thirdParty.json';

describe('third-party licence list', () => {
  it('lists every runtime dependency with a known licence (run npm run licenses after changes)', () => {
    const names = thirdParty.packages.map((p) => p.name);
    for (const dep of Object.keys(pkg.dependencies)) expect(names).toContain(dep);
    for (const p of thirdParty.packages) {
      expect(Object.keys(thirdParty.licenses)).toContain(p.license);
      expect(p.license).not.toBe('unknown');
      expect(p.url).toMatch(/^https:\/\//);
    }
  });
});
