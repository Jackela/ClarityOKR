import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

import { MAIN_DIST, ROOT, extraElectronArgs, getElectronEnv } from './build-check';
import { shot } from './closed-loop';
import { getElectronLaunchOptions } from './electron-ci';
import { fixMainContentSize } from './main-window-size';
import { collectSourceCoverage } from './source-coverage';
import { capture } from './closed-loop';

/** Shared by the #234 specs (AI service key dialog). */

/** The one key the specs type: it must not show up anywhere except in the one request. */
export const CANARY = 'sk-Kq7Zx9Vw2Jp4Hm8Rt3Bn6Gd';
/** The key of the LLM_API_KEY environment variable in the specs that set it. */
export const ENV_KEY = 'sk-from-env-Q1w2E3r4T5';

const WRAPPER = join(ROOT, 'tests/e2e/helpers/fake-safe-storage-main.cjs');

export interface LaunchOptions {
  /** The folder of the run (the database, the profile and a fake home live in it). */
  dir: string;
  mockUrl: string;
  /** Set the LLM_API_KEY environment variable (to {@link ENV_KEY}). */
  env?: boolean;
  /** 'fake': a safeStorage stand-in that works; 'real': what this machine has (basic_text here). */
  encryption: 'fake' | 'real';
}

export const profileDir = (dir: string): string => join(dir, 'profile');
export const keyFile = (dir: string): string => join(profileDir(dir), 'llm-key.bin');
export const homeDir = (dir: string): string => join(dir, 'home');
/** The file the old format of #233 used: the app must neither read nor change it. */
export const oldKeyFile = (dir: string): string =>
  join(homeDir(dir), '.clarityokr', 'llm-config.enc');

/** Puts something in the key file before the app starts (what a corrupt file looks like). */
export function seedKeyFile(dir: string, bytes: Buffer): void {
  mkdirSync(profileDir(dir), { recursive: true });
  writeFileSync(keyFile(dir), bytes);
}

/** The old-format file of #233, with a fixed old modification time. */
export function seedOldFile(dir: string): { bytes: Buffer; mtimeMs: number } {
  mkdirSync(join(homeDir(dir), '.clarityokr'), { recursive: true });
  const bytes = Buffer.from('old-format-bytes-that-are-not-ours');
  writeFileSync(oldKeyFile(dir), bytes);
  return { bytes, mtimeMs: statSync(oldKeyFile(dir)).mtimeMs };
}

export interface Launched {
  app: ElectronApplication;
  main: Page;
  /** Everything the main process printed and the renderer logged since the launch. */
  logs: string[];
}

export async function launch(options: LaunchOptions): Promise<Launched> {
  mkdirSync(options.dir, { recursive: true });
  const ci = getElectronLaunchOptions();
  const env = {
    ...getElectronEnv(options.mockUrl),
    E2E_DB_PATH: join(options.dir, 'clarityokr.db'),
    HOME: homeDir(options.dir),
    ...ci.env,
  } as Record<string, string>;
  if (options.env) env.LLM_API_KEY = ENV_KEY;
  else delete env.LLM_API_KEY;
  if (options.encryption === 'fake') env.E2E_REAL_MAIN = MAIN_DIST;
  const app = await electron.launch({
    args: [options.encryption === 'fake' ? WRAPPER : MAIN_DIST, ...extraElectronArgs(), ...ci.args],
    cwd: ROOT,
    env,
  });
  const logs: string[] = [];
  const child = app.process();
  child.stdout?.on('data', (data: Buffer) => logs.push(data.toString()));
  child.stderr?.on('data', (data: Buffer) => logs.push(data.toString()));
  const main = await app.firstWindow({ timeout: 60_000 });
  main.on('console', (message) => logs.push(message.text()));
  main.on('pageerror', (error) => logs.push(String(error)));
  await main.waitForLoadState('domcontentloaded');
  await fixMainContentSize(app, main);
  await main.getByTestId('llm-key-entry').waitFor({ state: 'visible' });
  return { app, main, logs };
}

type Counters = Record<string, { s: Record<string, number>; f: Record<string, number>; b: Record<string, number[]> }>;

/** Adds the counters of one Electron run to those of an earlier run in the same test. */
function addCounters(into: Counters, from: Counters): Counters {
  for (const [file, data] of Object.entries(from)) {
    const target = into[file];
    if (!target) {
      into[file] = data;
      continue;
    }
    for (const [id, n] of Object.entries(data.s)) target.s[id] = (target.s[id] ?? 0) + n;
    for (const [id, n] of Object.entries(data.f)) target.f[id] = (target.f[id] ?? 0) + n;
    for (const [id, counts] of Object.entries(data.b)) {
      const sum = target.b[id] ?? counts.map(() => 0);
      target.b[id] = counts.map((n, i) => (sum[i] ?? 0) + n);
    }
  }
  return into;
}

/**
 * The coverage build needs one capture per test (remap-source-coverage.mjs). These specs start
 * the app several times, so every run is added to the test's single source-coverage.json.
 */
async function captureCoverage(app: ElectronApplication): Promise<void> {
  if (process.env.E2E_COVERAGE !== 'true') return;
  const output = test.info().outputPath('source-coverage.json');
  const part = output + '.part';
  await collectSourceCoverage(app, part);
  const current = JSON.parse(readFileSync(part, 'utf8')) as { main: Counters; windows: unknown[] };
  rmSync(part);
  if (existsSync(output)) {
    const earlier = JSON.parse(readFileSync(output, 'utf8')) as typeof current;
    current.main = addCounters(earlier.main, current.main);
    current.windows = [...earlier.windows, ...current.windows];
  }
  writeFileSync(output, JSON.stringify(current));
}

/** Ends the app the way the fixtures do: no quit confirmation, wait for the process. */
export async function stop(app: ElectronApplication): Promise<void> {
  await captureCoverage(app);
  const child = app.process();
  await app
    .evaluate(({ app: electronApp }) => {
      setImmediate(() => electronApp.exit(0));
    })
    .catch(() => undefined);
  await new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 15_000);
  });
}

/** The main window's design shot (IMPL_SHOTS_DIR) and, in CI, the copy for the artifact. */
export async function keyShot(page: Page, name: string): Promise<void> {
  await shot(page, name);
  const dir = process.env.LLM_KEY_SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  await capture(page, join(dir, name + '.png'), name);
}

/** Every 4-character piece of the canary (and the canary itself). */
export function canaryPieces(key = CANARY): string[] {
  const pieces: string[] = [];
  for (let i = 0; i + 4 <= key.length; i++) {
    for (let j = i + 4; j <= key.length; j++) pieces.push(key.slice(i, j));
  }
  return pieces;
}

export function expectNoPiece(where: string, content: string | Buffer, key = CANARY): void {
  const text = typeof content === 'string' ? content : content.toString('latin1');
  for (const piece of canaryPieces(key)) {
    expect(
      text.includes(piece),
      where + ' holds a ' + piece.length + '-character piece of the key (' + piece + ')',
    ).toBe(false);
  }
}

export const readKeyBytes = (dir: string): Buffer => readFileSync(keyFile(dir));
export const keyFileExists = (dir: string): boolean => existsSync(keyFile(dir));

/** Opens the dialog from the title card. */
export async function openDialog(main: Page): Promise<void> {
  await main.getByTestId('llm-key-entry').click();
  await main.getByTestId('llm-key-dialog').waitFor({ state: 'visible' });
}
