import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import type NodeModule from 'node:module';
import { dirname, join } from 'node:path';
import {
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

import { test, expect, cleanupPersistenceFiles } from '../../fixtures';
import { MAIN_DIST, ROOT, extraElectronArgs, getElectronEnv } from '../../helpers/build-check';
import { getElectronLaunchOptions } from '../../helpers/electron-ci';
import { fixMainContentSize } from '../../helpers/main-window-size';
import { capture, invoke, openSticky, setTheme, shot } from '../../helpers/closed-loop';
import { waitForStickyWindow } from '../../page-objects';

/**
 * #119 (decision.md 12-09 A–D, spec v4.6 §3.9b, G10 ①–⑧, T13, S3§12.7z) against the real main
 * process and SQLite: delete / move key results in the text edit, in the 420-wide sticky window
 * and the 1200-wide main window, plus persistence over a restart and the S3-11 / S3-12 shots.
 */

test.beforeEach(async () => {
  await cleanupPersistenceFiles();
});

const KR_NAME = /删除关键结果|上移关键结果|下移关键结果|移除关键结果/;

/** G10 ②: names (aria-label, title, text) in the scope that mention a delete / move entry. */
async function entryNames(scope: Page | Locator): Promise<string[]> {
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

async function expectNoEntries(scope: Page | Locator, where: string): Promise<void> {
  expect(await entryNames(scope), where).toEqual([]);
}

/** Labels of the action buttons in the edit form, by kind, in DOM order. */
const labels = (scope: Locator | Page, kind: '删除' | '上移' | '下移'): Promise<string[]> =>
  scope
    .locator('.kr-btn')
    .evaluateAll(
      (els, k) =>
        els
          .map((e) => e.getAttribute('aria-label') ?? '')
          .filter((l) => l.startsWith(k + '关键结果 ')),
      kind,
    );

/** G10 ① and ③ on m key results. */
async function checkG10(scope: Locator | Page, m: number, where: string): Promise<void> {
  const n = Array.from({ length: m }, (_, i) => i + 1);
  expect(await labels(scope, '删除'), where).toEqual(n.map((i) => '删除关键结果 ' + i));
  expect(await labels(scope, '上移'), where).toEqual(n.map((i) => '上移关键结果 ' + i));
  expect(await labels(scope, '下移'), where).toEqual(n.map((i) => '下移关键结果 ' + i));
  // every key result still has exactly its text and metric inputs
  await expect(scope.locator('textarea[id^="edit-kr-"]')).toHaveCount(m);
  await expect(scope.locator('textarea[id^="edit-metric-"]')).toHaveCount(m);
  const state = await scope.locator('.kr-btn').evaluateAll((els) =>
    els.map((e) => ({
      label: e.getAttribute('aria-label'),
      ariaDisabled: e.getAttribute('aria-disabled') === 'true',
      disabledAttr: e.hasAttribute('disabled'),
      tabIndex: (e as HTMLElement).tabIndex,
      tip: e.getAttribute('aria-describedby')
        ? (document.getElementById(e.getAttribute('aria-describedby')!)?.textContent ?? '').trim()
        : null,
    })),
  );
  const expected =
    m === 1
      ? ['上移关键结果 1', '下移关键结果 1', '删除关键结果 1']
      : ['上移关键结果 1', '下移关键结果 ' + m];
  expect(
    state
      .filter((s) => s.ariaDisabled)
      .map((s) => s.label)
      .sort(),
    where,
  ).toEqual(expected.sort());
  for (const s of state) {
    expect(s.disabledAttr, where).toBe(false);
    expect(s.tabIndex, where).toBe(0);
    if (s.ariaDisabled) expect(s.tip, where).toBeTruthy();
  }
}

/** What ③b must leave unchanged. */
const formState = (scope: Locator | Page, page: Page) =>
  Promise.all([
    scope
      .locator('textarea')
      .evaluateAll((els) => els.map((e) => e.id + '=' + (e as HTMLTextAreaElement).value)),
    page.getByTestId('edit-undo').isDisabled(),
    page.getByTestId('edit-redo').isDisabled(),
    page.getByTestId('kr-live').textContent(),
    page.getByTestId('edit-save').isDisabled(),
  ]).then((v) => JSON.stringify(v));

/** G10 ③b: click, Enter and Space on every disabled button change nothing; focus stays. */
async function checkDisabledNoop(scope: Locator | Page, page: Page, where: string): Promise<void> {
  const disabled = scope.locator('.kr-btn[aria-disabled="true"]');
  const count = await disabled.count();
  expect(count, where).toBeGreaterThan(0);
  await page.waitForTimeout(150); // a pending announcement has landed
  for (let i = 0; i < count; i++) {
    const button = disabled.nth(i);
    const before = await formState(scope, page);
    await button.click({ force: true });
    await button.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    await expect(button, where).toBeFocused();
    expect(await formState(scope, page), where).toBe(before);
  }
}

/** The KR list as saved (active ones in order, removed ones) plus progress counts per KR. */
async function saved(app: ElectronApplication, page: Page, okrId: string) {
  const open = await invoke(page, 'clarityokr:okr:open', { okrId });
  const krs = open.data.objective.keyResults as {
    id: string;
    statement: string;
    successMetric: string | null;
    position: number;
    removedAt: string | null;
  }[];
  const counts = await sqlAll<{ kr_id: string; n: number }>(
    app,
    'SELECT kr_id, COUNT(*) AS n FROM progress_entries GROUP BY kr_id',
  );
  return {
    active: krs
      .filter((k) => k.removedAt === null)
      .sort((a, b) => a.position - b.position)
      .map((k) => ({ id: k.id, statement: k.statement, metric: k.successMetric ?? '' })),
    removed: krs.filter((k) => k.removedAt !== null).map((k) => k.id),
    progress: Object.fromEntries(counts.map((c) => [c.kr_id, c.n])),
    allIds: krs.map((k) => k.id).sort(),
  };
}

async function sqlAll<T>(app: ElectronApplication, query: string): Promise<T[]> {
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

async function okrIdOf(page: Page): Promise<string> {
  const list = await invoke(page, 'clarityokr:okr:list');
  return list.data.items[0].id as string;
}

async function setStickyWidth(app: ElectronApplication, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, w) => {
    const sticky = BrowserWindow.getAllWindows().find((win) => win.isAlwaysOnTop());
    if (!sticky) return;
    const [, h] = sticky.getSize();
    sticky.setMinimumSize(Math.min(w, 320), 200);
    sticky.setSize(w, h);
  }, width);
}

/** A second launch on a copy of the first one's database (and optional drafts). */
async function relaunch(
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

async function openStickyOf(app: ElectronApplication, okrId: string): Promise<Page> {
  await app.evaluate(async (_electron, id) => {
    const hook = (globalThis as { __clarityokrE2E?: { openSticky: (i: string) => Promise<void> } })
      .__clarityokrE2E;
    await hook?.openSticky(id);
  }, okrId);
  const sticky = await waitForStickyWindow(app);
  await sticky.getByTestId('kr-list').waitFor({ state: 'visible' });
  return sticky;
}

async function both(page: Page, name: string): Promise<void> {
  const ci = async (n: string): Promise<void> => {
    const dir = process.env.S3_12_SHOTS_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    await capture(page, join(dir, n + '.png'), n);
  };
  await shot(page, name + '-light');
  await ci(name + '-light');
  await setTheme(page, 'dark');
  await shot(page, name + '-dark');
  await ci(name + '-dark');
  await setTheme(page, 'light');
}

test.describe('#119 delete / move key results in the text edit', () => {
  test('G10 ① ③ ③b ④ and ⑤ in both windows (420 sticky, 1200 main); ② outside the text edit', async ({
    electronApp,
    mainWindow,
    mockServer,
  }) => {
    test.setTimeout(240_000);
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await setStickyWidth(electronApp, 420);
    const okrId = await okrIdOf(sticky);
    // progress on KR 2, so ⑤ also checks that the progress records are untouched
    const second = sticky.getByTestId('sticky-key-result').nth(1);
    await second.getByTestId('kr-progress-value').click();
    await second.getByTestId('kr-progress-input').fill('40');
    await second.getByTestId('kr-progress-input').press('Enter');
    await expect(second.getByTestId('kr-progress-value')).toHaveText('40%');
    const before = await saved(electronApp, sticky, okrId);
    expect(before.active).toHaveLength(3);

    // ② the note tab, the main window and the menus have no entry outside the text edit
    await expectNoEntries(sticky, 'sticky note tab');
    await expectNoEntries(mainWindow, 'main window');
    await sticky.getByTestId('export-button').click();
    await expect(sticky.getByTestId('export-menu')).toBeVisible();
    await expectNoEntries(sticky, 'export menu');
    await sticky.keyboard.press('Escape');
    await sticky.getByTestId('more-button').click();
    await expect(sticky.getByTestId('more-menu')).toBeVisible();
    await expectNoEntries(sticky, 'more menu');
    await sticky.keyboard.press('Escape');
    await sticky.getByTestId('regenerate-button').click();
    await expect(sticky.getByTestId('regenerate-button-option-0')).toBeVisible();
    await expectNoEntries(sticky, 'regenerate menu');
    await sticky.getByTestId('regenerate-button-option-0').click();
    await expect(sticky.getByTestId('regen-select-bar')).toBeVisible();
    await expectNoEntries(sticky, 'regenerate selection mode');
    await sticky.getByTestId('regen-select-cancel').click();
    await expect(sticky.getByTestId('regen-select-bar')).toHaveCount(0);
    await sticky.getByTestId('tab-history').click();
    await expectNoEntries(sticky, 'history tab');
    await sticky.getByTestId('tab-review').click();
    await expectNoEntries(sticky, 'review tab');
    await sticky.getByTestId('tab-note').click();

    for (const where of ['sticky 420', 'main 1200'] as const) {
      const page = where === 'sticky 420' ? sticky : mainWindow;
      const scope =
        where === 'sticky 420' ? sticky.locator('body') : mainWindow.getByTestId('okr-summary');
      await scope.getByTestId('edit-button').click();
      await expect(page.getByTestId('edit-save')).toBeVisible();
      await checkG10(scope, 3, where + ' m=3');
      await checkDisabledNoop(scope, page, where + ' m=3');
      // ④ renumbered right after a delete and a move
      await page.getByTestId('kr-delete-1').click();
      await checkG10(scope, 2, where + ' after delete');
      await expect(page.getByTestId('kr-live')).toHaveText('已删除关键结果 2，保存后生效');
      await page.getByTestId('kr-up-1').click();
      await checkG10(scope, 2, where + ' after move');
      await expect(page.getByTestId('kr-live')).toHaveText('已上移，现在是关键结果 1');
      await page.getByTestId('kr-delete-1').click();
      await checkG10(scope, 1, where + ' m=1');
      await checkDisabledNoop(scope, page, where + ' m=1');
      await page.getByTestId('edit-kr-0').fill('改过的文字');
      // ⑤ 取消 (with its confirm) restores everything; nothing written
      await page.getByTestId('edit-cancel').click();
      const confirm = page.getByTestId('discard-dialog');
      await expect(confirm).toContainText('放弃未保存的修改？');
      await expectNoEntries(confirm, where + ' 放弃未保存的修改？');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId('edit-save')).toHaveCount(0);
      expect(await saved(electronApp, page, okrId), where + ' ⑤').toEqual(before);
      await expectNoEntries(page, where + ' after cancel');
    }
  });

  test('⑥ undo / redo, section D, ⑦ order and removed_at after a restart; add-then-delete never saved', async ({
    electronApp,
    mainWindow,
    mockServer,
  }, testInfo) => {
    test.setTimeout(240_000);
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await setStickyWidth(electronApp, 420);
    const okrId = await okrIdOf(sticky);
    const rows = sticky.getByTestId('sticky-key-result');
    await rows.nth(1).getByTestId('kr-progress-value').click();
    await rows.nth(1).getByTestId('kr-progress-input').fill('40');
    await rows.nth(1).getByTestId('kr-progress-input').press('Enter');
    await expect(rows.nth(1).getByTestId('kr-progress-value')).toHaveText('40%');
    const start = await saved(electronApp, sticky, okrId);
    const [a, b, c] = start.active.map((k) => k.id);

    // ⑥ extra: delete + undo, and up + down, are not dirty: 保存 disabled, Esc leaves without a confirm
    await sticky.getByTestId('edit-button').click();
    await sticky.getByTestId('kr-delete-1').click();
    await sticky.getByTestId('edit-undo').click();
    await expect(sticky.getByTestId('edit-save')).toBeDisabled();
    await sticky.getByTestId('kr-up-1').click();
    await sticky.getByTestId('kr-down-0').click();
    await expect(sticky.getByTestId('edit-save')).toBeDisabled();
    await sticky.keyboard.press('Escape');
    await expect(sticky.getByTestId('edit-save')).toHaveCount(0);
    await expect(sticky.getByTestId('discard-dialog')).toHaveCount(0);

    // ⑥ N = 4 steps: up, up to the first place, delete the last one, down
    await sticky.getByTestId('edit-button').click();
    const order = () =>
      sticky
        .locator('textarea[id^="edit-kr-"]')
        .evaluateAll((els) => els.map((e) => e.id.replace('edit-kr-', '')));
    await sticky.getByTestId('kr-up-2').click();
    await sticky.getByTestId('kr-up-1').click();
    await expect(sticky.getByTestId('kr-up-0')).toBeFocused();
    await sticky.getByTestId('kr-delete-2').click();
    await sticky.getByTestId('kr-down-0').click();
    const final = await order();
    expect(final).toEqual([a, c]);
    const undo = sticky.getByTestId('edit-undo');
    for (let i = 0; i < 4; i++) {
      await undo.click();
      if (i < 3) await expect(undo).toBeFocused();
    }
    expect(await order()).toEqual([a, b, c]);
    await expect(undo).toBeDisabled();
    await expect(sticky.getByTestId('edit-save')).toBeDisabled();
    const redo = sticky.getByTestId('edit-redo');
    for (let i = 0; i < 4; i++) {
      await redo.click();
      if (i < 3) await expect(redo).toBeFocused();
    }
    expect(await order()).toEqual(final);
    // section D (1): the save writes removed_at → undo and redo are both disabled
    await sticky.getByTestId('edit-save').click();
    await expect(sticky.getByTestId('text-saved-live')).toContainText('文字已保存');
    const afterSave = await saved(electronApp, sticky, okrId);
    expect(afterSave.active.map((k) => k.id)).toEqual([a, c]);
    expect(afterSave.removed).toEqual([b]);
    expect(afterSave.progress[b]).toBe(start.progress[b]);
    await sticky.getByTestId('edit-button').click();
    await expect(sticky.getByTestId('edit-undo')).toBeDisabled();
    await expect(sticky.getByTestId('edit-redo')).toBeDisabled();
    await sticky.getByTestId('edit-cancel').click();
    await expect(sticky.getByTestId('removed-section')).toBeVisible();
    await sticky.getByTestId('removed-toggle').click();
    await expect(sticky.getByTestId('removed-section')).toContainText(start.active[1].statement);
    await expect(sticky.getByTestId('removed-section')).toContainText(/已移除 · \d{2}-\d{2}/);
    await expectNoEntries(sticky, 'removed section');

    // (a) add a key result, delete it again, save a text change: history kept, nothing new in the DB
    await sticky.getByTestId('sticky-add-kr').click();
    await expect(sticky.getByTestId('edit-kr-2')).toBeFocused();
    const addedId = (await sticky.getByTestId('edit-kr-2').getAttribute('id'))!.replace(
      'edit-kr-',
      '',
    );
    await sticky.getByTestId('kr-delete-2').click();
    await sticky.getByTestId('edit-kr-0').fill('只改了文字');
    await sticky.getByTestId('edit-save').click();
    await expect(sticky.getByTestId('text-saved-live')).toContainText('文字已保存');
    await expect
      .poll(async () => (await saved(electronApp, sticky, okrId)).active[0].statement)
      .toBe('只改了文字');
    const afterText = await saved(electronApp, sticky, okrId);
    expect(afterText.allIds).toEqual(start.allIds);
    expect(afterText.removed).toEqual([b]);
    expect(afterText.allIds).not.toContain(addedId);
    await sticky.getByTestId('edit-button').click();
    await expect(sticky.getByTestId('edit-undo')).toBeEnabled();
    await sticky.getByTestId('edit-cancel').click();

    // ⑦ after a restart: the order, removed_at and the progress records stay
    const first = dirname(testInfo.outputPath('clarityokr.db'));
    const r = await relaunch(first, testInfo.outputPath('restart'), mockServer.url);
    try {
      const s = await openStickyOf(r.app, okrId);
      const again = await saved(r.app, s, okrId);
      expect(again.active.map((k) => k.id)).toEqual([a, c]);
      expect(again.removed).toEqual([b]);
      expect(again.progress[b]).toBe(start.progress[b]);
      expect(again.allIds).not.toContain(addedId);
      await expect(s.getByTestId('removed-section')).toBeVisible();
    } finally {
      r.app.process().kill('SIGKILL');
    }
  });

  test('S3§12.7z: delete row partly gone (S3-11, 420, long title, n = 8: two digits cannot happen) and 恢复 focus on 关键结果 (S3-12)', async ({
    electronApp,
    mainWindow,
    mockServer,
  }, testInfo) => {
    test.setTimeout(240_000);
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    const okrId = await okrIdOf(sticky);
    const LONG = '提升团队交付效率与质量，并把发布节奏稳定在每周两次以上的长期目标';
    const now = new Date().toISOString();
    // The text edit allows at most 10 key results (MAX_KEY_RESULTS) and keeps at least 1, so {n}
    // can be 9 at most: a two-digit {n} (spec S3-11) cannot happen. 10 active key results; the
    // draft deletes 9 of them; one of those is removed (saved) since → 8 offered.
    const extra = Array.from({ length: 7 }, (_, i) => 'e2e-del-' + (i + 1));
    const values = extra
      .map(
        (id, i) =>
          "('" +
          id +
          "', '" +
          okrId +
          "', " +
          (10 + i) +
          ", '要删掉的关键结果 " +
          (i + 1) +
          "', NULL, NULL, 'not_started', NULL, '" +
          now +
          "', '" +
          now +
          "')",
      )
      .join(', ');
    await sqlAll(
      electronApp,
      "UPDATE objectives SET title = '" + LONG + "' WHERE id = '" + okrId + "'",
    );
    await sqlAll(
      electronApp,
      'INSERT INTO key_results (id, objective_id, position, statement, success_metric, progress, status, removed_at, created_at, updated_at) VALUES ' +
        values,
    );
    await sqlAll(
      electronApp,
      "UPDATE key_results SET removed_at = '" + now + "' WHERE id = 'e2e-del-7'",
    );
    const deleteToo = (await saved(electronApp, sticky, okrId)).active
      .filter((k) => !k.id.startsWith('e2e-'))
      .slice(1)
      .map((k) => k.id);
    const first = dirname(testInfo.outputPath('clarityokr.db'));
    const draftRows = (drafts: string) =>
      writeFileSync(
        join(drafts, 'sticky.json'),
        JSON.stringify({
          version: 1,
          window: 'sticky',
          savedAt: now,
          rows: [{ kind: 'deletedKr', okrId, krIds: [...deleteToo, ...extra] }],
        }),
      );
    const r = await relaunch(first, testInfo.outputPath('s311'), mockServer.url, draftRows);
    try {
      const s = await openStickyOf(r.app, okrId);
      await setStickyWidth(r.app, 420);
      const bar = s.getByTestId('draft-bar');
      await expect(bar).toBeVisible({ timeout: 30_000 });
      const line = s.getByTestId('draft-line');
      await expect(line).toHaveCount(1);
      // partial: 8 still there, {n} = actual count, not counted in 「另有」
      await expect(line.locator('[aria-hidden="true"]')).toHaveText(
        '「提升团队交付效率与…」删掉 8 个关键结果的操作',
      );
      await expect(s.getByTestId('draft-deleted')).toHaveCount(0);
      await expect(line.getByTestId('draft-count')).toHaveText('8 个');
      // inside the bar: no sideways overflow, 「8 个」 on one line
      const box = await line.evaluate((el) => ({
        overflow: el.scrollWidth > el.clientWidth + 1,
        height: el.getBoundingClientRect().height,
      }));
      expect(box.overflow).toBe(false);
      const countBox = await line
        .getByTestId('draft-count')
        .evaluate((el) => el.getClientRects().length);
      expect(countBox).toBe(1);
      await both(s, 'S3-11-sticky-420-delete-partial');

      await s.getByTestId('draft-restore').click();
      await expect(bar).toHaveCount(0);
      const heading = s.getByTestId('edit-krs-heading');
      await expect(heading).toBeFocused();
      expect(
        await s.evaluate(() => document.activeElement?.matches(':focus-visible') ?? false),
      ).toBe(true);
      await expect(s.locator('textarea[id^="edit-kr-"]')).toHaveCount(1);
      await expect(s.getByTestId('edit-save')).toBeEnabled();
      await both(s, 'S3-12-restored-focus-krs-heading');
    } finally {
      r.app.process().kill('SIGKILL');
    }
  });
});
