import type { ElectronApplication } from '@playwright/test';

import { test, expect, cleanupPersistenceFiles } from '../../fixtures';
import { openSticky } from '../../helpers/closed-loop';

/**
 * #200 (real-device checklist): the parts of the shell that a CI desktop can drive through the
 * real main-process wiring in `main.ts`, not only through unit / integration doubles.
 *
 * - macOS Dock click: Electron reports it as `app`'s `activate`; the handler must bring the
 *   hidden sticky note back. (The OS turning a real Dock click into `activate` stays on #200.)
 * - N15 (spec §1.2a), Windows / Linux: with no tray icon, the LAST visible window cannot be
 *   called back once hidden, so 「隐藏」 says it quits (tooltip + aria-label) and quits — at once
 *   when nothing is unsaved, through the quit confirmation otherwise. The tray is dropped with
 *   the E2E hook `__clarityokrE2E.dropTray()` (what a desktop without a tray host leaves).
 *
 * No screenshots: nothing here changes how a window looks.
 */

const STICKY_TITLE = 'ClarityOKR Sticky';
const HIDE = '隐藏便签';
const HIDE_TOOLTIP = '隐藏便签（应用仍在运行，不是退出）';
const HIDE_QUITS = '退出 ClarityOKR（没有托盘图标，隐藏后无法唤回）';

async function stubQuit(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ app }) => {
    const g = globalThis as unknown as { __quitCalls: number };
    g.__quitCalls = 0;
    (app as unknown as { quit: () => void }).quit = () => {
      g.__quitCalls += 1;
    };
  });
}

const quitCalls = (electronApp: ElectronApplication): Promise<number> =>
  electronApp.evaluate(() => (globalThis as unknown as { __quitCalls: number }).__quitCalls);

const stickyVisible = (electronApp: ElectronApplication): Promise<boolean | null> =>
  electronApp.evaluate(({ BrowserWindow }, title) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === title);
    return w ? w.isVisible() : null;
  }, STICKY_TITLE);

/** Hides every window except the sticky note (the main window's close only hides it, B2). */
const hideOthers = (electronApp: ElectronApplication): Promise<number> =>
  electronApp.evaluate(({ BrowserWindow }, title) => {
    const others = BrowserWindow.getAllWindows().filter((w) => w.getTitle() !== title);
    for (const w of others) w.hide();
    return BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length;
  }, STICKY_TITLE);

async function dropTray(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(() => {
    const hooks = (globalThis as unknown as { __clarityokrE2E?: { dropTray?: () => void } })
      .__clarityokrE2E;
    if (!hooks?.dropTray) throw new Error('E2E hook dropTray missing');
    hooks.dropTray();
  });
}

test.beforeEach(async () => {
  await cleanupPersistenceFiles();
});

test('#200 Dock click (`activate`) brings the hidden sticky note back', async ({
  electronApp,
  mainWindow,
  mockServer,
}) => {
  const sticky = await openSticky(electronApp, mainWindow, mockServer);
  await sticky.getByTestId('hide-button').click();
  await expect.poll(() => stickyVisible(electronApp)).toBe(false);

  // what macOS sends for a Dock click (also on a re-launch from Finder / Launchpad)
  await electronApp.evaluate(({ app }) => {
    app.emit('activate', {}, false);
  });
  await expect.poll(() => stickyVisible(electronApp)).toBe(true);
  await expect(sticky.getByTestId('sticky-objective')).toBeVisible();
});

test('#200 N15: no tray + last visible window → 「隐藏」 says it quits and quits; unsaved → confirmation', async ({
  electronApp,
  mainWindow,
  mockServer,
}) => {
  const sticky = await openSticky(electronApp, mainWindow, mockServer);
  const hide = sticky.getByTestId('hide-button');
  const tooltip = sticky.getByTestId('hide-tooltip');
  await stubQuit(electronApp);

  // with the tray (and the main window visible): an ordinary hide
  await hide.focus();
  await expect(hide).toHaveAttribute('aria-label', HIDE);
  await expect(tooltip).toHaveText(HIDE_TOOLTIP);

  // no tray, but the main window is still visible: still an ordinary hide
  await dropTray(electronApp);
  await sticky.getByTestId('more-button').focus();
  await hide.focus();
  await expect(hide).toHaveAttribute('aria-label', HIDE);
  await expect(tooltip).toHaveText(HIDE_TOOLTIP);

  // no tray and the sticky note is the last visible window: 「隐藏」 is a quit, and says so
  expect(await hideOthers(electronApp)).toBe(1);
  await sticky.getByTestId('more-button').focus();
  await hide.focus();
  await expect(hide).toHaveAttribute('aria-label', HIDE_QUITS);
  await expect(hide).not.toHaveAttribute('aria-describedby', /./);
  await expect(tooltip).toHaveText(HIDE_QUITS);

  // something unsaved → the quit confirmation, in the sticky note (which stays visible)
  await sticky.getByTestId('tab-review').click();
  await sticky.getByTestId('review-wentWell').fill('没有托盘时还没保存的复盘');
  await hide.click();
  const dialog = sticky.getByTestId('quit-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('复盘里写的内容还没有保存，退出会丢掉这些内容。');
  expect(await stickyVisible(electronApp)).toBe(true);
  expect(await quitCalls(electronApp)).toBe(0);
  // 继续编辑: nothing quits, the text is still there
  await sticky.getByTestId('dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  expect(await quitCalls(electronApp)).toBe(0);
  await expect(sticky.getByTestId('review-wentWell')).toHaveValue('没有托盘时还没保存的复盘');

  // 放弃并退出 → the app quits; the window was never just hidden
  await hide.click();
  await expect(dialog).toBeVisible();
  await sticky.getByTestId('dialog-confirm').click();
  await expect.poll(() => quitCalls(electronApp)).toBe(1);
  expect(await stickyVisible(electronApp)).toBe(true);
});

test('#200 N15: no tray, nothing unsaved → 「隐藏」 on the last visible window quits at once', async ({
  electronApp,
  mainWindow,
  mockServer,
}) => {
  const sticky = await openSticky(electronApp, mainWindow, mockServer);
  await stubQuit(electronApp);
  await dropTray(electronApp);
  expect(await hideOthers(electronApp)).toBe(1);
  await sticky.getByTestId('hide-button').click();
  await expect.poll(() => quitCalls(electronApp)).toBe(1);
  await expect(sticky.getByTestId('quit-dialog')).toHaveCount(0);
  expect(await stickyVisible(electronApp)).toBe(true);
});
