import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';

import { test, expect } from '../../fixtures';
import { openSticky } from '../../helpers/closed-loop';
import { expectNoEntries, okrIdOf, openStickyOf, relaunch } from '../../helpers/kr-delete-reorder';

/**
 * #119 G10 ② (spec v4.7 §12.1 「G10 对话框清单」): outside the text edit no element anywhere in
 * the app has an accessible name with 「删除关键结果」「上移关键结果」「下移关键结果」「移除关键结果」 —
 * checked with each dialog of the list open, one by one, in every window. The tenth dialog,
 * 「放弃未保存的修改？」, is covered in kr-delete-reorder.spec.ts (⑤). Component-level checks of the
 * dialog components are in the renderer tests; these are the real windows.
 */

const TITLE = '提高团队效率';

/** Neither window has an entry, and the dialog itself has none either. */
async function expectDialogClean(
  pages: Page[],
  dialogTitle: string,
  dialogPage: Page,
  testId: string,
) {
  const dialog = dialogPage.getByTestId(testId);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(dialogTitle);
  await expectNoEntries(dialog, dialogTitle + ' (dialog)');
  for (const page of pages) await expectNoEntries(page, dialogTitle + ' (window)');
}

async function stubQuit(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: a }) => {
    (a as unknown as { quit: () => void }).quit = () => undefined;
  });
}

async function clickAppMenu(app: ElectronApplication, label: string): Promise<void> {
  await app.evaluate(({ Menu }, itemLabel) => {
    const items = Menu.getApplicationMenu()?.items.flatMap((i) => i.submenu?.items ?? []) ?? [];
    const item = items.find((i) => i.label === itemLabel);
    if (!item) throw new Error('no menu item ' + itemLabel);
    (item as unknown as { click: () => void }).click();
  }, label);
}

async function stubDialogs(
  app: ElectronApplication,
  save: string | null,
  open: string | null,
): Promise<void> {
  await app.evaluate(
    ({ dialog }, [savePath, openPath]) => {
      const d = dialog as unknown as Record<string, unknown>;
      d.showSaveDialog = async () =>
        savePath ? { canceled: false, filePath: savePath } : { canceled: true, filePath: '' };
      d.showOpenDialog = async () =>
        openPath ? { canceled: false, filePaths: [openPath] } : { canceled: true, filePaths: [] };
    },
    [save, open] as const,
  );
}

test.describe('#119 G10 ②: the dialog list, one dialog at a time', () => {
  test('退出 ClarityOKR？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await stubQuit(electronApp);
    await sticky.getByTestId('tab-review').click();
    await sticky.getByTestId('review-wentWell').fill('还没保存的复盘');
    await clickAppMenu(electronApp, '退出');
    await expectDialogClean([sticky, mainWindow], '退出 ClarityOKR？', sticky, 'quit-dialog');
  });

  test('放弃未保存的复盘修改？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await sticky.keyboard.press('Control+2');
    await sticky.getByTestId('review-wentWell').fill('发布流程更稳了');
    await sticky.keyboard.press('Control+1');
    await expectDialogClean(
      [sticky, mainWindow],
      '放弃未保存的复盘修改？',
      sticky,
      'review-leave-dialog',
    );
  });

  test('重新开始一个新的 OKR？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await sticky.getByTestId('tab-history').click();
    const newOkr = sticky.getByTestId('history-new-okr');
    await newOkr.click();
    const intent = mainWindow.getByTestId('intent-input');
    await expect(intent).toBeVisible();
    await intent.fill('提升客户满意度');
    await newOkr.click();
    await expectDialogClean(
      [sticky, mainWindow],
      '重新开始一个新的 OKR？',
      mainWindow,
      'new-okr-dialog',
    );
  });

  test('重新生成全部关键结果？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await sticky.getByTestId('regenerate-button').click();
    await sticky.getByTestId('regenerate-button-option-1').click();
    await expectDialogClean([sticky, mainWindow], '重新生成全部关键结果？', sticky, 'regen-dialog');
  });

  test('重新生成所选的 {n} 条关键结果？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await sticky.getByTestId('regenerate-button').click();
    await sticky.getByTestId('regenerate-button-option-0').click();
    await sticky.getByTestId('kr-select').nth(1).check();
    await sticky.getByTestId('regen-select-confirm').click();
    await expectDialogClean(
      [sticky, mainWindow],
      '重新生成所选的 1 条关键结果？',
      sticky,
      'regen-dialog',
    );
  });

  test.describe('with a temp folder', () => {
    let dir: string;
    test.beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'okr-g10-e2e-'));
    });
    test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

    test('导入备份？', async ({ electronApp, mainWindow, mockServer }) => {
      test.setTimeout(120_000);
      const sticky = await openSticky(electronApp, mainWindow, mockServer);
      const backupPath = join(dir, 'backup.json');
      await stubDialogs(electronApp, backupPath, null);
      await sticky.getByTestId('more-button').click();
      await sticky.getByTestId('backup-item').press('Enter');
      await expect(sticky.getByTestId('toast-success')).toContainText('已备份 1 个 OKR：');
      const file = JSON.parse(readFileSync(backupPath, 'utf8'));
      const okr = file.okrs[0];
      const fresh = join(dir, 'fresh.json');
      writeFileSync(
        fresh,
        JSON.stringify({
          ...file,
          okrs: [
            {
              ...structuredClone(okr),
              objective: {
                ...okr.objective,
                title: '新的一个',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            },
          ],
        }),
      );
      await stubDialogs(electronApp, null, fresh);
      await sticky.getByTestId('tab-history').click();
      await sticky.getByTestId('history-import').click();
      await expectDialogClean([sticky, mainWindow], '导入备份？', sticky, 'import-dialog-backup');
    });

    /** The drafts of a relaunch: a wizard row in the main window and an objective row in the sticky one. */
    async function relaunched(
      electronApp: ElectronApplication,
      mainWindow: Page,
      mockServer: { url: string },
      testInfo: { outputPath: (p: string) => string },
    ) {
      const okrId = await okrIdOf(mainWindow);
      const first = dirname(testInfo.outputPath('clarityokr.db'));
      const now = new Date().toISOString();
      const r = await relaunch(first, testInfo.outputPath('relaunch'), mockServer.url, (drafts) => {
        mkdirSync(drafts, { recursive: true });
        writeFileSync(
          join(drafts, 'main.json'),
          JSON.stringify({
            version: 1,
            window: 'main',
            savedAt: now,
            rows: [{ kind: 'wizard', step: 2, intent: TITLE }],
          }),
        );
        writeFileSync(
          join(drafts, 'sticky.json'),
          JSON.stringify({
            version: 1,
            window: 'sticky',
            savedAt: now,
            rows: [{ kind: 'objective', okrId, base: TITLE, draft: '恢复回来的目标文字' }],
          }),
        );
      });
      return { okrId, ...r };
    }

    test('放弃上次没保存的内容？', async ({ electronApp, mainWindow, mockServer }, testInfo) => {
      test.setTimeout(180_000);
      await openSticky(electronApp, mainWindow, mockServer);
      const r = await relaunched(electronApp, mainWindow, mockServer, testInfo);
      try {
        await expect(r.main.getByTestId('draft-bar')).toBeVisible({ timeout: 30_000 });
        await r.main.getByTestId('draft-discard').click();
        await expectDialogClean([r.main], '放弃上次没保存的内容？', r.main, 'draft-discard-dialog');
      } finally {
        r.app.process().kill('SIGKILL');
      }
    });

    test('用上次没保存的内容替换现在的修改？', async ({
      electronApp,
      mainWindow,
      mockServer,
    }, testInfo) => {
      test.setTimeout(180_000);
      await openSticky(electronApp, mainWindow, mockServer);
      const r = await relaunched(electronApp, mainWindow, mockServer, testInfo);
      try {
        const s = await openStickyOf(r.app, r.okrId);
        await expect(s.getByTestId('draft-bar')).toBeVisible({ timeout: 30_000 });
        await s.getByTestId('edit-button').click();
        await s.getByTestId('edit-kr-0').fill('新的修改');
        await s.getByTestId('draft-restore').click();
        // This dialog only exists while the sticky window is IN the text edit, so the form behind it
        // has the buttons by definition: the dialog itself and the other window are checked.
        await expectDialogClean(
          [r.main],
          '用上次没保存的内容替换现在的修改？',
          s,
          'draft-replace-dialog',
        );
      } finally {
        r.app.process().kill('SIGKILL');
      }
    });
  });
});

test.describe('#119 G10 ②: 重启 ClarityOKR? (memory database)', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructured fixture args.
  test.beforeEach(({}, testInfo) => {
    // The same real way as storage-notices-new-okr.spec.ts: neither database file can be opened.
    mkdirSync(join(testInfo.outputDir, 'clarityokr.db', 'keep'), { recursive: true });
    writeFileSync(join(testInfo.outputDir, 'backups'), 'not a folder');
    mkdirSync(join(testInfo.outputDir, 'clarityokr-fresh.db', 'keep'), { recursive: true });
  });

  test('重启 ClarityOKR？', async ({ electronApp, mainWindow, mockServer }) => {
    const sticky = await openSticky(electronApp, mainWindow, mockServer);
    await electronApp.evaluate(({ app }) => {
      (app as unknown as { relaunch: () => void }).relaunch = () => {
        throw new Error('relaunch refused (e2e)');
      };
    });
    await sticky.getByTestId('memory-restart').click();
    await expectDialogClean(
      [sticky, mainWindow],
      '重启 ClarityOKR？',
      mainWindow,
      'restart-dialog',
    );
  });
});
