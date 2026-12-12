import { readFileSync, statSync } from 'node:fs';
import type { Page } from '@playwright/test';

import { test, expect } from '../../fixtures';
import { axe, invoke, mockFor, setTheme } from '../../helpers/closed-loop';
import {
  CANARY,
  ENV_KEY,
  expectNoPiece,
  keyFile,
  keyFileExists,
  keyShot,
  launch,
  oldKeyFile,
  openDialog,
  readKeyBytes,
  seedKeyFile,
  seedOldFile,
  stop,
  type Launched,
} from '../../helpers/llm-key';
import { ClarificationPage } from '../../page-objects';

/**
 * #234: the AI service key entered in the app (title card entry, dialog states A–I, the key
 * button of the wizard's 「no key」 error, the clear confirmation) and what the main process does
 * with it: encrypted file in the profile, precedence of LLM_API_KEY, unreadable file, no
 * plain-text fallback, the old file untouched, the key nowhere in logs, DOM and IPC replies.
 *
 * The runners have no keyring, so Electron's safeStorage only has the "basic_text" backend,
 * which the app refuses (state D, tested with the real one). The other specs start the app
 * through helpers/fake-safe-storage-main.cjs, a safeStorage stand-in with a marker + XOR.
 */

const CH = {
  status: 'clarityokr:settings:llm-key:status',
  set: 'clarityokr:settings:llm-key:set',
  clear: 'clarityokr:settings:llm-key:clear',
} as const;

/** A light and a dark shot of the same screen. */
async function both(page: Page, name: string): Promise<void> {
  await setTheme(page, 'light');
  await keyShot(page, name + '-light');
  await setTheme(page, 'dark');
  await keyShot(page, name + '-dark');
  await setTheme(page, 'light');
}

const dialog = (page: Page) => page.getByTestId('llm-key-dialog');
const input = (page: Page) => page.getByTestId('llm-key-input');

async function typeKey(page: Page, value: string): Promise<void> {
  await input(page).fill(value);
}

/** What a reviewer would look through: the page's HTML, every input value, the logs. */
async function expectKeyNowhere(run: Launched): Promise<void> {
  const page = await run.main.evaluate(
    () =>
      document.documentElement.outerHTML +
      '\n' +
      Array.from(document.querySelectorAll('input,textarea'))
        .map((el) => (el as HTMLInputElement).value)
        .join('\n') +
      '\n' +
      JSON.stringify({ ...localStorage }) +
      JSON.stringify({ ...sessionStorage }),
  );
  expectNoPiece('the page', page);
  expectNoPiece('the logs', run.logs.join('\n'));
}

test.describe('#234 AI service key', () => {
  test('entry, A, G, saving, B, restart, 清除 deletes the file, restart → A (encryption works)', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(300_000);
    const dir = testInfo.outputPath('run');
    const old = seedOldFile(dir);
    let run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
    try {
      const { main } = run;
      // The entry: first in the title card's group, named, hints a dialog, no dot or badge.
      const entry = main.getByTestId('llm-key-entry');
      await expect(entry).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(entry).toHaveAccessibleName('AI 服务密钥');
      await expect(entry).toHaveText('AI 服务密钥');
      await expect(entry.locator('svg')).toHaveCount(1);
      await expect(main.locator('.intent-header__actions > *').first()).toHaveAttribute(
        'data-testid',
        'llm-key-entry',
      );
      await keyShot(main, 'S234-title-card-entry-light');
      await main.keyboard.press('Tab');
      await main.keyboard.press('Tab');
      // (skip link first, then the entry; the theme toggle follows it)
      await entry.focus();
      await main.keyboard.press('Tab');
      await expect(main.locator('clarityokr-theme-toggle button').first()).toBeFocused();

      // A
      await entry.click();
      await expect(dialog(main)).toBeVisible();
      await expect(dialog(main)).toHaveAttribute('data-state', 'A');
      await expect(input(main)).toBeFocused();
      await expect(main.getByTestId('llm-key-status')).toHaveText('未设置');
      await both(main, 'S234-A');
      await axe(main, 'AI service key dialog A');

      // G: a key with a space
      await typeKey(main, 'sk bad key');
      await main.getByTestId('llm-key-save').click();
      await expect(main.getByTestId('llm-key-field-error')).toHaveText(
        '⚠ 密钥只能包含英文字母、数字和符号，不能有空格',
      );
      await expect(input(main)).toHaveAttribute('aria-invalid', 'true');
      await expect(input(main)).toBeFocused();
      await both(main, 'S234-G');
      await axe(main, 'AI service key dialog G');

      // save
      await typeKey(main, '  ' + CANARY + '\n');
      await expect(input(main)).toHaveAttribute('type', 'password');
      await main.getByTestId('llm-key-reveal').click();
      await expect(input(main)).toHaveAttribute('type', 'text');
      await main.getByTestId('llm-key-reveal').click();
      await main.getByTestId('llm-key-save').click();
      await expect(dialog(main)).toBeHidden();
      await expect(main.getByTestId('llm-key-live')).toHaveText('已保存 AI 服务密钥');
      await expect(entry).toBeFocused();
      expect(keyFileExists(dir)).toBe(true);
      expect(keyFile(dir)).not.toBe(oldKeyFile(dir));
      expectNoPiece('the key file', readKeyBytes(dir));
      await expectKeyNowhere(run);

      // B
      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'B');
      await expect(main.getByTestId('llm-key-replace')).toBeFocused();
      await expect(main.getByTestId('llm-key-status')).toHaveText('已加密保存在这台电脑上');
      await both(main, 'S234-B');
      await axe(main, 'AI service key dialog B');
      await main.getByTestId('llm-key-replace').click();
      await expect(input(main)).toBeFocused();
      await expect(main.getByTestId('llm-key-secondary')).toHaveText('取消');
      await both(main, 'S234-B-replace');
      await main.keyboard.press('Escape');
      await expect(input(main)).toHaveCount(0);
      await expect(main.getByTestId('llm-key-replace')).toBeFocused();
      await main.getByTestId('llm-key-secondary').click();
      await expect(dialog(main)).toBeHidden();

      // the status channel: four fields, no key
      const status = await invoke(main, CH.status);
      expect(status).toEqual({
        ok: true,
        data: { set: true, source: 'app', decryptFailed: false, canStore: true },
      });
      expectNoPiece('the status reply', JSON.stringify(status));
      await stop(run.app);

      // restart: still saved, and still ciphertext only
      run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
      await openDialog(run.main);
      await expect(dialog(run.main)).toHaveAttribute('data-state', 'B');

      // 清除: the confirmation, Esc, then clearing
      await run.main.getByTestId('llm-key-clear').click();
      const confirm = run.main.getByTestId('llm-key-clear-dialog');
      await expect(confirm).toBeVisible();
      await expect(run.main.getByTestId('dialog-cancel')).toBeFocused();
      await both(run.main, 'S234-clear-confirm');
      await axe(run.main, 'AI service key clear confirmation');
      await run.main.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      await expect(run.main.getByTestId('llm-key-clear')).toBeFocused();
      await run.main.getByTestId('llm-key-clear').click();
      await run.main.getByTestId('dialog-confirm').click();
      await expect(dialog(run.main)).toBeHidden();
      await expect(run.main.getByTestId('llm-key-live')).toHaveText('已清除 AI 服务密钥');
      await expect(run.main.getByTestId('llm-key-entry')).toBeFocused();
      expect(keyFileExists(dir)).toBe(false);
      await stop(run.app);

      // restart: 缺 key again
      run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
      await openDialog(run.main);
      await expect(dialog(run.main)).toHaveAttribute('data-state', 'A');
      await expect(invoke(run.main, CH.status)).resolves.toEqual({
        ok: true,
        data: { set: false, source: null, decryptFailed: false, canStore: true },
      });

      // the old file of #233 was never read or changed
      expect(readFileSync(oldKeyFile(dir))).toEqual(old.bytes);
      expect(statSync(oldKeyFile(dir)).mtimeMs).toBe(old.mtimeMs);
      await expectKeyNowhere(run);
    } finally {
      await stop(run.app);
    }
  });

  test('C: the environment variable wins; saving and clearing the fallback keep it in use', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(240_000);
    const dir = testInfo.outputPath('run');
    const run = await launch({ dir, mockUrl: mockServer.url, env: true, encryption: 'fake' });
    try {
      const { main } = run;
      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'C');
      await expect(main.getByTestId('llm-key-status')).toHaveText(
        '正在使用环境变量 LLM_API_KEY 里的密钥',
      );
      await expect(input(main)).toBeFocused();
      await both(main, 'S234-C');
      await axe(main, 'AI service key dialog C');
      await typeKey(main, CANARY);
      await main.getByTestId('llm-key-save').click();
      await expect(dialog(main)).toBeHidden();
      expect(keyFileExists(dir)).toBe(true);

      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'C');
      await expect(main.getByTestId('llm-key-status')).toHaveText(
        '正在使用环境变量 LLM_API_KEY 里的密钥',
      );
      await expect(main.getByTestId('llm-key-replace')).toBeFocused();
      await both(main, 'S234-C-saved');

      // the status says the environment variable is in use; the saved one is the fallback
      await main.keyboard.press('Escape');
      await expect(invoke(main, CH.status)).resolves.toEqual({
        ok: true,
        data: { set: true, source: 'env', decryptFailed: false, canStore: true },
      });

      // a request uses the variable's key, not the saved one
      const clarification = new ClarificationPage(main);
      await mockServer.setResponses(mockFor('提高团队效率'));
      await clarification.startClarification('提高团队效率');
      await expect(main.getByTestId('error-message')).toHaveCount(0);
      await expect
        .poll(() => mockServer.getRequestLog().filter((r) => r.authorization).length)
        .toBeGreaterThan(0);
      for (const request of mockServer.getRequestLog()) {
        if (request.authorization) expect(request.authorization).toBe('Bearer ' + ENV_KEY);
      }

      // clearing the fallback: the variable stays in use, no 缺 key
      await openDialog(main);
      await main.getByTestId('llm-key-clear').click();
      await expect(main.locator('.dialog__body')).toHaveText(
        '清除的只是你在这里保存的后备密钥。清除后，仍然会使用环境变量 LLM_API_KEY 里的密钥。',
      );
      await main.getByTestId('dialog-confirm').click();
      await expect(dialog(main)).toBeHidden();
      expect(keyFileExists(dir)).toBe(false);
      await expect(invoke(main, CH.status)).resolves.toEqual({
        ok: true,
        data: { set: false, source: 'env', decryptFailed: false, canStore: true },
      });
      await expectKeyNowhere(run);
    } finally {
      await stop(run.app);
    }
  });

  test('D: without a keyring nothing is saved, not even by calling the channel directly', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(180_000);
    const dir = testInfo.outputPath('run');
    const run = await launch({ dir, mockUrl: mockServer.url, encryption: 'real' });
    try {
      const { main } = run;
      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'D');
      const reason =
        '这台电脑不能加密保存密钥，所以这里不能保存。为了安全，不会改用明文保存。你仍然可以用环境变量 LLM_API_KEY 来提供密钥。';
      await expect(main.getByTestId('llm-key-status')).toHaveText(reason);
      await expect(main.getByTestId('llm-key-status')).toHaveAttribute('role', 'note');
      for (const control of [input(main), main.getByTestId('llm-key-save')]) {
        await expect(control).toHaveAttribute('aria-disabled', 'true');
        await expect(control).toHaveAttribute('title', reason);
        await expect(control).not.toHaveAttribute('disabled', '');
      }
      await expect(main.getByTestId('llm-key-secondary')).toBeFocused();
      await both(main, 'S234-D');
      await axe(main, 'AI service key dialog D');
      await main.getByTestId('llm-key-save').click({ force: true });
      await expect(dialog(main)).toBeVisible();
      const reply = await invoke(main, CH.set, { apiKey: CANARY });
      expect(reply).toMatchObject({ ok: false, error: { code: 'ENCRYPTION_UNAVAILABLE' } });
      expectNoPiece('the set reply', JSON.stringify(reply));
      expect(keyFileExists(dir)).toBe(false);
      await expectKeyNowhere(run);
    } finally {
      await stop(run.app);
    }
  });

  test('E: a saved key that cannot be read → 缺 key in the wizard, the key button, 清除 → A', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(300_000);
    const dir = testInfo.outputPath('run');
    seedKeyFile(dir, Buffer.from('this is not ciphertext'));
    const run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
    try {
      const { main } = run;
      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'E');
      const warning = '之前保存的密钥读不出来了。点「清除」删掉它，然后可以重新保存。';
      await expect(main.getByTestId('llm-key-status')).toHaveText(warning);
      await expect(main.getByTestId('llm-key-status')).toHaveAttribute('role', 'note');
      await expect(input(main)).toHaveCount(0);
      await expect(main.getByTestId('llm-key-clear')).toBeFocused();
      await both(main, 'S234-E');
      await axe(main, 'AI service key dialog E');
      // saving over it is refused, directly too, and the file is not touched
      const before = readKeyBytes(dir);
      const reply = await invoke(main, CH.set, { apiKey: CANARY });
      expect(reply).toMatchObject({ ok: false, error: { code: 'STORED_KEY_UNREADABLE' } });
      expect(readKeyBytes(dir)).toEqual(before);
      await main.keyboard.press('Escape');
      await expect(dialog(main)).toBeHidden();

      // the wizard says 缺 key and offers the key button before 重试
      const clarification = new ClarificationPage(main);
      await clarification.startClarification('提高团队效率');
      const card = main.getByTestId('error-message');
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card.locator('.error-text')).toHaveText('生成问题需要 AI 服务密钥。');
      await expect(main.getByTestId('set-key-button')).toBeVisible();

      // 设置 AI 服务密钥 opens the same dialog (E); 清除 → A in place, the focus in the input
      await main.getByTestId('set-key-button').click();
      await expect(dialog(main)).toHaveAttribute('data-state', 'E');
      await main.getByTestId('llm-key-clear').click();
      await main.getByTestId('dialog-confirm').click();
      await expect(dialog(main)).toBeVisible();
      await expect(dialog(main)).toHaveAttribute('data-state', 'A');
      await expect(input(main)).toBeFocused();
      await expect(main.getByTestId('llm-key-live')).toHaveText('已清除 AI 服务密钥');
      expect(keyFileExists(dir)).toBe(false);
      await main.keyboard.press('Escape');
      await expect(main.getByTestId('set-key-button')).toBeFocused();
      await expectKeyNowhere(run);
    } finally {
      await stop(run.app);
    }
  });

  test('C+E: the variable is used (no 缺 key), 保存 is refused, 清除 → plain C; without the variable → 缺 key', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(360_000);
    const dir = testInfo.outputPath('run');
    const garbage = Buffer.from('this is not ciphertext');
    seedKeyFile(dir, garbage);
    let run = await launch({ dir, mockUrl: mockServer.url, env: true, encryption: 'fake' });
    try {
      const { main } = run;
      // 1. the wizard does not report 缺 key, and the request carries the variable's key
      const clarification = new ClarificationPage(main);
      await mockServer.setResponses(mockFor('提高团队效率'));
      await clarification.startClarification('提高团队效率');
      await expect
        .poll(() => mockServer.getRequestLog().filter((r) => r.authorization).length, {
          timeout: 30_000,
        })
        .toBeGreaterThan(0);
      await expect(main.getByTestId('set-key-button')).toHaveCount(0);
      for (const request of mockServer.getRequestLog()) {
        if (request.authorization) expect(request.authorization).toBe('Bearer ' + ENV_KEY);
      }

      // 2. the dialog shows C with the warning, 清除 focused, the input and 保存 aria-disabled
      await openDialog(main);
      await expect(dialog(main)).toHaveAttribute('data-state', 'C+E');
      const warning =
        '你之前在这里保存的后备密钥读不出来了，现在用的是环境变量里的密钥，不受影响。点「清除」删掉它，之后可以重新保存一份后备。';
      await expect(main.getByTestId('llm-key-unreadable')).toContainText(warning);
      await expect(main.getByTestId('llm-key-unreadable')).toHaveAttribute('role', 'note');
      await expect(main.getByTestId('llm-key-clear')).toBeFocused();
      for (const control of [
        input(main),
        main.getByTestId('llm-key-reveal'),
        main.getByTestId('llm-key-save'),
      ]) {
        await expect(control).toHaveAttribute('aria-disabled', 'true');
        await expect(control).toHaveAttribute('title', warning);
      }
      await both(main, 'S234-CE');
      await axe(main, 'AI service key dialog C+E');

      // 3. 保存 sends nothing; the channel refuses too; the file stays as it was
      await main.getByTestId('llm-key-save').click({ force: true });
      expect(readKeyBytes(dir)).toEqual(garbage);
      const reply = await invoke(main, CH.set, { apiKey: CANARY });
      expect(reply).toMatchObject({ ok: false, error: { code: 'STORED_KEY_UNREADABLE' } });
      expect(readKeyBytes(dir)).toEqual(garbage);
      await main.keyboard.press('Escape');
      await expectKeyNowhere(run);
      await stop(run.app);

      // 4. no variable, nothing cleared: 缺 key (E)
      run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
      await new ClarificationPage(run.main).startClarification('提高团队效率');
      await expect(run.main.getByTestId('error-message').locator('.error-text')).toHaveText(
        '生成问题需要 AI 服务密钥。',
        { timeout: 30_000 },
      );
      await openDialog(run.main);
      await expect(dialog(run.main)).toHaveAttribute('data-state', 'E');
      await stop(run.app);

      // 5. with the variable again: 清除 → plain C, the file is gone, the focus in the input
      run = await launch({ dir, mockUrl: mockServer.url, env: true, encryption: 'fake' });
      await openDialog(run.main);
      await expect(dialog(run.main)).toHaveAttribute('data-state', 'C+E');
      await run.main.getByTestId('llm-key-clear').click();
      await expect(run.main.locator('.dialog__body')).toHaveText(
        '清除的只是你在这里保存的后备密钥。清除后，仍然会使用环境变量 LLM_API_KEY 里的密钥。',
      );
      await run.main.getByTestId('dialog-confirm').click();
      await expect(dialog(run.main)).toHaveAttribute('data-state', 'C');
      await expect(input(run.main)).toBeFocused();
      await expect(input(run.main)).not.toHaveAttribute('aria-disabled', 'true');
      await expect(run.main.getByTestId('llm-key-live')).toHaveText('已清除 AI 服务密钥');
      expect(keyFileExists(dir)).toBe(false);
    } finally {
      await stop(run.app);
    }
  });

  test('wizard: no key → 设置 AI 服务密钥 → save → the focus is back on the button, 重试 uses the saved key', async ({
    mockServer,
  }, testInfo) => {
    test.setTimeout(300_000);
    const dir = testInfo.outputPath('run');
    const run = await launch({ dir, mockUrl: mockServer.url, encryption: 'fake' });
    try {
      const { main } = run;
      const clarification = new ClarificationPage(main);
      await mockServer.setResponses(mockFor('提高团队效率'));
      await clarification.startClarification('提高团队效率');
      const card = main.getByTestId('error-message');
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card.locator('.error-text')).toHaveText('生成问题需要 AI 服务密钥。');
      const keyButton = main.getByTestId('set-key-button');
      const retry = main.getByTestId('retry-button');
      await expect(keyButton).toHaveText('设置 AI 服务密钥');
      await expect(keyButton).toHaveAttribute('aria-haspopup', 'dialog');
      // before 重试 in the page and in the Tab order
      const order = await card.evaluate((el) =>
        Array.from(el.querySelectorAll('button')).map((b) => b.getAttribute('data-testid')),
      );
      expect(order).toEqual(['set-key-button', 'retry-button']);
      await both(main, 'S234-wizard-no-key');
      await axe(main, 'wizard error without key');
      const cardText = await card.textContent();

      await keyButton.click();
      await expect(dialog(main)).toBeVisible();
      await expect(input(main)).toBeFocused();
      await typeKey(main, CANARY);
      await main.getByTestId('llm-key-save').click();
      await expect(dialog(main)).toBeHidden();
      await expect(keyButton).toBeFocused();
      await expect(card).toHaveText(cardText ?? '');
      await expect(main.getByTestId('llm-key-live')).toHaveText('已保存 AI 服务密钥');
      await keyShot(main, 'S234-wizard-no-key-after-save-focus-light');
      expect(retry).toBeVisible();

      // 取消 / Esc also give the focus back to it
      await keyButton.click();
      await main.keyboard.press('Escape');
      await expect(keyButton).toBeFocused();

      // 重试 now uses the saved key
      await retry.click();
      await expect
        .poll(() => mockServer.getRequestLog().filter((r) => r.authorization).length, {
          timeout: 30_000,
        })
        .toBeGreaterThan(0);
      expect(
        mockServer
          .getRequestLog()
          .filter((r) => r.authorization)
          .every((r) => r.authorization === 'Bearer ' + CANARY),
      ).toBe(true);
      await expect(main.getByTestId('error-message')).toHaveCount(0, { timeout: 30_000 });
      await expectKeyNowhere(run);
    } finally {
      await stop(run.app);
    }
  });
});
