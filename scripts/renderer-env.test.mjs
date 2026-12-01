// T-26: guards that production renderer builds use environment.prod.ts and dev (ng serve) keeps environment.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkProductionEnvironments, findEnvironments } from './check-renderer-env.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const angular = JSON.parse(read('app/renderer/angular.json'));
const project = Object.values(angular.projects)[0];
const { build, serve } = project.architect;

test('angular.json: builds default to production, which swaps in environment.prod.ts', () => {
  assert.equal(build.defaultConfiguration, 'production');
  assert.deepEqual(build.configurations.production.fileReplacements, [
    { replace: 'src/environments/environment.ts', with: 'src/environments/environment.prod.ts' },
  ]);
  assert.equal(build.configurations.development.fileReplacements, undefined);
});

test('angular.json: ng serve defaults to development (environment.ts)', () => {
  assert.equal(serve.defaultConfiguration, 'development');
  assert.equal(serve.configurations.development.buildTarget.endsWith(':build:development'), true);
  assert.equal(serve.configurations.production.buildTarget.endsWith(':build:production'), true);
});

test('environment.prod.ts is production with ERROR logs; environment.ts is dev with DEBUG', () => {
  const prod = read('app/renderer/src/environments/environment.prod.ts');
  const dev = read('app/renderer/src/environments/environment.ts');
  assert.match(prod, /production:\s*true/);
  assert.match(prod, /logLevel:\s*LogLevelValue\.ERROR/);
  assert.match(dev, /production:\s*false/);
  assert.match(dev, /logLevel:\s*LogLevelValue\.DEBUG/);
});

test('build:ci checks the built renderer bundle', () => {
  const root = JSON.parse(read('package.json'));
  assert.match(root.scripts['build:ci'], /check-renderer-env\.mjs/);
});

test('bundle check: accepts the prod environment, rejects the dev one or a missing one', () => {
  const prod = findEnvironments([['main.js', 'x={production:!0,logLevel:3};']]);
  assert.deepEqual(checkProductionEnvironments(prod), []);
  const dev = findEnvironments([['main.js', 'x={production:!1,logLevel:0};']]);
  assert.equal(checkProductionEnvironments(dev).length, 1);
  const debugInProd = findEnvironments([['main.js', 'x={production:!0,logLevel:0};']]);
  assert.equal(checkProductionEnvironments(debugInProd).length, 1);
  assert.deepEqual(checkProductionEnvironments([]), [
    'no environment object found in the renderer bundle',
  ]);
});
