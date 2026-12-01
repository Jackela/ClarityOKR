// T-26: the shipped renderer must be built with environment.prod.ts (angular.json fileReplacements),
// i.e. production: true and logLevel ERROR (3), never the dev environment (production: false, DEBUG).
// Run after the renderer build (`build:ci`); exits 1 when the bundle carries anything else.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ENV_OBJECT = /production:\s*(!0|!1|true|false)\s*,\s*logLevel:\s*([\w.]+)/g;

/** Every `{production, logLevel}` environment object literal found in the given JS sources. */
export function findEnvironments(sources) {
  const found = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(ENV_OBJECT)) {
      found.push({
        file,
        production: m[1] === '!0' || m[1] === 'true',
        logLevel: m[2],
      });
    }
  }
  return found;
}

/** Problems with the environments of a production bundle; empty when it is the prod one. */
export function checkProductionEnvironments(found) {
  if (found.length === 0) return ['no environment object found in the renderer bundle'];
  return found
    .filter((e) => !(e.production && (e.logLevel === '3' || /\.ERROR$/.test(e.logLevel))))
    .map(
      (e) =>
        `${e.file}: production=${e.production}, logLevel=${e.logLevel} (want true / 3 = ERROR)`,
    );
}

function main(dir) {
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
  const found = findEnvironments(sources);
  const problems = checkProductionEnvironments(found);
  if (problems.length) {
    console.error('[check-renderer-env] renderer bundle is not built with environment.prod.ts:');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
  console.log(
    `[check-renderer-env] ok: ${found.map((e) => e.file).join(', ')} production=true logLevel=ERROR`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2] ?? 'app/renderer/dist');
}
