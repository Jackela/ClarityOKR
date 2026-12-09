import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Every folder under tests/unit that holds a *.spec.ts must be one of the Jest `roots`:
 * Jest only looks for tests under its roots, so a missing folder silently never runs
 * (tests/unit/config/app-config.spec.ts did not run until it was added).
 */
const unitDir = fileURLToPath(new URL('..', import.meta.url));

function hasSpec(dir: string): boolean {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'coverage') continue;
    if (statSync(path).isDirectory() ? hasSpec(path) : name.endsWith('.spec.ts')) return true;
  }
  return false;
}

describe('tests/unit Jest roots', () => {
  it('include every folder that has unit specs', () => {
    const config = readFileSync(join(unitDir, 'jest.config.cjs'), 'utf8');
    const roots = [...config.matchAll(/'<rootDir>\/tests\/unit\/([^'/]+)'/g)].map((m) => m[1]);
    const folders = readdirSync(unitDir).filter(
      (name) =>
        !name.startsWith('__') &&
        statSync(join(unitDir, name)).isDirectory() &&
        hasSpec(join(unitDir, name)),
    );
    expect(folders.length).toBeGreaterThan(0);
    expect(folders.filter((name) => !roots.includes(name))).toEqual([]);
  });
});
