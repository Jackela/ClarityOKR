import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import type NodeModule from 'node:module';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

import { MAIN_DIST, ROOT, extraElectronArgs, getElectronEnv } from './build-check';
import { getElectronLaunchOptions } from './electron-ci';
import { fixMainContentSize } from './main-window-size';
import { invoke } from './closed-loop';
import { waitForStickyWindow } from '../page-objects';

/** Shared by the #119 specs (kr-delete-reorder*.spec.ts). */

export const KR_NAME = /删除关键结果|上移关键结果|下移关键结果|移除关键结果/;

/** G10 ②: names (aria-label, title, text) in the scope that mention a delete / move entry. */
export async function entryNames(scope: Page | Locator): Promise<string[]> {
  const root: Locator = 'goto' in scope ? (scope as Page).locator('body') : (scope as Locator);
  return root.evaluate((el, source) => {
    const re = new RegExp(source);
    const out: string[] = [];
    for (const node of [el, ...Array.from(el.querySelectorAll('*'))]) {
      for (const attr of ['aria-label', 'title']) {
        const v = node.getAttribute(attr);
        if (v && re.test(v)) out.push(attr + ':' + v);
      }
    }
    const found = (el.textContent ?? '').match(re);
    if (found) out.push('text:' + found[0]);
    return out;
  }, KR_NAME.source);
}

export async function expectNoEntries(scope: Page | Locator, where: string): Promise<void> {
  expect(await entryNames(scope), where).toEqual([]);
}

export async function sqlAll<T>(app: ElectronApplication, query: string): Promise<T[]> {
  return app.evaluate((_electron, q) => {
    const { createRequire } = process.getBuiltinModule('node:module') as typeof NodeModule;
    const require = createRequire(process.cwd() + '/app/main/package.json');
    const Database = require('better-sqlite3') as new (p: string) => {
      prepare: (s: string) => { all: () => unknown[] };
      exec: (s: string) => void;
      close: () => void;
    };
    const db = new Database(process.env.E2E_DB_PATH as string);
    const rows = q.trim().toUpperCase().startsWith('SELECT')
      ? db.prepare(q).all()
      : (db.exec(q), []);
    db.close();
    return rows as never;
  }, query) as Promise<T[]>;
}

export async function okrIdOf(page: Page): Promise<string> {
  const list = await invoke(page, 'clarityokr:okr:list');
  return list.data.items[0].id as string;
}

export async function setStickyWidth(app: ElectronApplication, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, w) => {
    const sticky = BrowserWindow.getAllWindows().find((win) => win.isAlwaysOnTop());
    if (!sticky) return;
    const [, h] = sticky.getSize();
    sticky.setMinimumSize(Math.min(w, 320), 200);
    sticky.setSize(w, h);
  }, width);
}

/** A second launch on a copy of the first one's database (and optional drafts). */
export async function relaunch(
  firstDir: string,
  dir: string,
  mockUrl: string,
  drafts?: (dir: string) => void,
): Promise<{ app: ElectronApplication; main: Page }> {
  mkdirSync(join(dir, 'profile', 'drafts'), { recursive: true });
  for (const name of readdirSync(firstDir)) {
    if (name.startsWith('clarityokr.db')) copyFileSync(join(firstDir, name), join(dir, name));
  }
  drafts?.(join(dir, 'profile', 'drafts'));
  const ci = getElectronLaunchOptions();
  const app = await electron.launch({
    args: [MAIN_DIST, ...extraElectronArgs(), ...ci.args],
    cwd: ROOT,
    env: {
      ...getElectronEnv(mockUrl),
      E2E_DB_PATH: join(dir, 'clarityokr.db'),
      ...ci.env,
    } as Record<string, string>,
  });
  const main = await app.firstWindow({ timeout: 60_000 });
  await main.waitForLoadState('domcontentloaded');
  await fixMainContentSize(app, main);
  return { app, main };
}

export async function openStickyOf(app: ElectronApplication, okrId: string): Promise<Page> {
  await app.evaluate(async (_electron, id) => {
    const hook = (globalThis as { __clarityokrE2E?: { openSticky: (i: string) => Promise<void> } })
      .__clarityokrE2E;
    await hook?.openSticky(id);
  }, okrId);
  const sticky = await waitForStickyWindow(app);
  await sticky.getByTestId('kr-list').waitFor({ state: 'visible' });
  return sticky;
}
