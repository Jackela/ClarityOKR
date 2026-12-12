import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { IpcResult, LlmKeyStatus } from '@clarityokr/contracts';

import { ANNOUNCE_GAP_MS } from './announce';
import { ClosedLoopApi } from './closed-loop-api.service';
import { LlmKeyDialogComponent } from './llm-key-dialog.component';
import { LlmKeyStore } from './llm-key.store';

/** One fixed key for every test: it must never show up anywhere but in the one set request. */
const CANARY = 'sk-Kq7Zx9Vw2Jp4Hm8Rt3Bn6Gd';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [LlmKeyDialogComponent],
  template: `
    <main id="behind">
      <button type="button" data-testid="llm-key-entry" (click)="open($event.currentTarget)">
        AI 服务密钥
      </button>
      <button type="button" data-testid="set-key-button" (click)="open($event.currentTarget)">
        设置 AI 服务密钥
      </button>
    </main>
    @if (store.isOpen()) {
      <clarityokr-llm-key-dialog />
    }
    <div role="status" data-testid="llm-key-live">{{ store.announcement() }}</div>
  `,
})
class Host {
  readonly store = inject(LlmKeyStore);
  open(opener: EventTarget | null): void {
    void this.store.open(opener as HTMLElement);
  }
}

/** The main process, as far as the renderer can see it: four fields and a file. */
interface FakeMain {
  env: boolean;
  canStore: boolean;
  file: 'none' | 'ok' | 'unreadable';
  /** The next clear fails. */
  clearFails?: boolean;
  /** The next save fails with this code (or 'INTERNAL'). */
  saveFails?: 'INTERNAL' | 'ENCRYPTION_UNAVAILABLE';
}

const statusOf = (m: FakeMain): LlmKeyStatus => ({
  set: m.file === 'ok',
  source: m.env ? 'env' : m.file === 'ok' ? 'app' : null,
  decryptFailed: m.file === 'unreadable',
  canStore: m.canStore,
});

const fail = (code: string, extra: object = {}): IpcResult<never> =>
  ({ ok: false, error: { code, message: 'x', ...extra } }) as IpcResult<never>;

describe('LlmKeyDialogComponent (#234)', () => {
  let fixture: ComponentFixture<Host>;
  let main: FakeMain;
  let api: { llmKeyStatus: jest.Mock; llmKeySet: jest.Mock; llmKeyClear: jest.Mock };
  /** Everything that crossed the (fake) IPC bridge, as text. */
  let wire: string[];
  let store: LlmKeyStore;

  const q = <T extends HTMLElement = HTMLElement>(id: string): T =>
    document.querySelector(`[data-testid="${id}"]`) as T;
  const text = (id: string): string => (q(id)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  };
  const input = (): HTMLInputElement => q<HTMLInputElement>('llm-key-input');
  const type = async (value: string): Promise<void> => {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await settle();
  };
  const click = async (id: string): Promise<void> => {
    q(id).click();
    await settle();
  };
  const keydown = async (key: string, init: KeyboardEventInit = {}): Promise<void> => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    );
    await settle();
  };
  const active = (): string | null =>
    (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;
  const openFrom = async (id = 'llm-key-entry'): Promise<void> => {
    q(id).focus();
    await click(id);
  };

  async function create(initial: Partial<FakeMain> = {}): Promise<void> {
    main = { env: false, canStore: true, file: 'none', ...initial };
    wire = [];
    const record = (value: unknown): void => void wire.push(JSON.stringify(value));
    api = {
      llmKeyStatus: jest.fn(async () => {
        const reply = { ok: true, data: statusOf(main) };
        record(reply);
        return reply;
      }),
      llmKeySet: jest.fn(async (request: { apiKey: string }) => {
        if (main.saveFails === 'ENCRYPTION_UNAVAILABLE') {
          main.canStore = false;
          return fail('ENCRYPTION_UNAVAILABLE');
        }
        if (main.saveFails) return fail(main.saveFails);
        if (!main.canStore) return fail('ENCRYPTION_UNAVAILABLE');
        if (main.file === 'unreadable') return fail('STORED_KEY_UNREADABLE');
        main.file = 'ok';
        const reply = { ok: true, data: statusOf(main) };
        record(reply);
        void request;
        return reply;
      }),
      llmKeyClear: jest.fn(async () => {
        if (main.clearFails) return fail('INTERNAL');
        main.file = 'none';
        const reply = { ok: true, data: statusOf(main) };
        record(reply);
        return reply;
      }),
    };
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [{ provide: ClosedLoopApi, useValue: api }],
    }).compileComponents();
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    store = TestBed.inject(LlmKeyStore);
    fixture.detectChanges();
    await settle();
  }

  afterEach(() => {
    fixture?.nativeElement.remove();
    TestBed.resetTestingModule();
    jest.restoreAllMocks();
  });

  const rowText = (): string => text('llm-key-status');
  const confirmBody = (): string =>
    (document.querySelector('.dialog__body')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const buttons = (): string[] =>
    Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="llm-key-dialog"] .actions button'),
    ).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim());

  describe('A 未设置', () => {
    beforeEach(async () => {
      await create();
      await openFrom();
    });

    it('is a modal dialog with title and lead, focus in the input, 取消 / 保存', () => {
      const dialog = q('llm-key-dialog');
      expect(dialog.getAttribute('role')).toBe('dialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      const title = document.getElementById(dialog.getAttribute('aria-labelledby')!)!;
      const lead = document.getElementById(dialog.getAttribute('aria-describedby')!)!;
      expect(title.textContent).toBe('AI 服务密钥');
      expect(lead.textContent).toBe('用来生成澄清问题和 OKR。密钥经系统加密后保存在这台电脑上。');
      expect(rowText()).toBe('未设置');
      expect(active()).toBe('llm-key-input');
      expect(buttons()).toEqual(['取消', '保存']);
      expect(document.getElementById('behind')!.hasAttribute('inert')).toBe(true);
    });

    it('the input is a password field without placeholder, autocomplete or spellcheck', () => {
      const el = input();
      expect(el.type).toBe('password');
      expect(el.getAttribute('autocomplete')).toBe('off');
      expect(el.getAttribute('spellcheck')).toBe('false');
      expect(el.getAttribute('autocapitalize')).toBe('off');
      expect(el.hasAttribute('placeholder')).toBe(false);
      expect(document.querySelector('label[for="' + el.id + '"]')!.textContent).toBe('密钥');
    });

    it('no control in the dialog uses the native disabled attribute', () => {
      expect(q('llm-key-dialog').querySelectorAll('[disabled]').length).toBe(0);
    });

    it('保存 is aria-disabled while the input is empty; a click shows 请输入密钥 and sends nothing', async () => {
      expect(q('llm-key-save').getAttribute('aria-disabled')).toBe('true');
      await click('llm-key-save');
      expect(api.llmKeySet).not.toHaveBeenCalled();
      expect(text('llm-key-field-error')).toBe('⚠ 请输入密钥');
      const error = q('llm-key-field-error');
      expect(error.getAttribute('role')).toBe('alert');
      expect(input().getAttribute('aria-invalid')).toBe('true');
      expect(input().getAttribute('aria-describedby')).toBe(error.id);
      expect(active()).toBe('llm-key-input');
      await type('s');
      expect(q('llm-key-field-error')).toBeNull();
      expect(input().hasAttribute('aria-invalid')).toBe(false);
      expect(q('llm-key-save').hasAttribute('aria-disabled')).toBe(false);
    });

    it('a key with a space or one that is too long gets its own error and nothing is sent', async () => {
      await type('abc def');
      await click('llm-key-save');
      expect(text('llm-key-field-error')).toBe(
        '⚠ 密钥只能包含英文字母、数字和符号，不能有空格',
      );
      expect(active()).toBe('llm-key-input');
      await type('a'.repeat(513));
      await click('llm-key-save');
      expect(text('llm-key-field-error')).toBe('⚠ 密钥太长，最多 512 个字符');
      expect(api.llmKeySet).not.toHaveBeenCalled();
    });

    it('the show / hide button has one fixed name and flips aria-pressed and the type', async () => {
      const reveal = q('llm-key-reveal');
      expect(reveal.getAttribute('aria-label')).toBe('显示密钥');
      expect(reveal.getAttribute('aria-pressed')).toBe('false');
      await type(CANARY);
      await click('llm-key-reveal');
      expect(q('llm-key-reveal').getAttribute('aria-label')).toBe('显示密钥');
      expect(q('llm-key-reveal').getAttribute('aria-pressed')).toBe('true');
      expect(input().type).toBe('text');
      await click('llm-key-reveal');
      expect(input().type).toBe('password');
      // closing and opening again: empty and hidden
      await click('llm-key-reveal');
      await keydown('Escape');
      expect(q('llm-key-dialog')).toBeNull();
      await openFrom();
      expect(input().value).toBe('');
      expect(input().type).toBe('password');
    });

    it('a paste is trimmed (line breaks and spaces around the key)', async () => {
      input().focus();
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: () => `  ${CANARY}\n` },
      });
      input().dispatchEvent(event);
      await settle();
      expect(input().value).toBe(CANARY);
      expect(event.defaultPrevented).toBe(true);
    });

    it('保存 sends the key once, closes, speaks, and gives the focus back; the key is nowhere', async () => {
      await type(`  ${CANARY} `);
      await click('llm-key-save');
      expect(api.llmKeySet).toHaveBeenCalledTimes(1);
      expect(api.llmKeySet).toHaveBeenCalledWith({ apiKey: CANARY });
      expect(q('llm-key-dialog')).toBeNull();
      expect(active()).toBe('llm-key-entry');
      expect(document.getElementById('behind')!.hasAttribute('inert')).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_GAP_MS + 20));
      fixture.detectChanges();
      expect(text('llm-key-live')).toBe('已保存 AI 服务密钥');
      expectNoKeyAnywhere();
    });

    it('取消 and Esc close without sending anything; the typed text is gone', async () => {
      await type(CANARY);
      await click('llm-key-secondary');
      expect(q('llm-key-dialog')).toBeNull();
      expect(active()).toBe('llm-key-entry');
      await openFrom();
      await type(CANARY);
      await keydown('Escape');
      expect(q('llm-key-dialog')).toBeNull();
      expect(api.llmKeySet).not.toHaveBeenCalled();
      expectNoKeyAnywhere();
    });

    it('a failed save keeps the text, shows the error bar and leaves 保存 usable', async () => {
      main.saveFails = 'INTERNAL';
      await type(CANARY);
      await click('llm-key-save');
      const bar = q('llm-key-error');
      expect(bar.getAttribute('role')).toBe('alert');
      expect(bar.textContent!.replace(/\s+/g, ' ').trim()).toBe('⚠ 没能保存密钥，请再试一次。');
      expect(input().value).toBe(CANARY);
      expect(q('llm-key-save').hasAttribute('aria-busy')).toBe(false);
      main.saveFails = undefined;
      await click('llm-key-save');
      expect(q('llm-key-dialog')).toBeNull();
    });

    it('while saving: aria-busy, read-only input, buttons aria-disabled, Esc does nothing', async () => {
      let release: (value: IpcResult<LlmKeyStatus>) => void = () => undefined;
      api.llmKeySet.mockImplementationOnce(
        () => new Promise<IpcResult<LlmKeyStatus>>((resolve) => (release = resolve)),
      );
      await type(CANARY);
      q('llm-key-save').click();
      await settle();
      expect(q('llm-key-save').getAttribute('aria-busy')).toBe('true');
      expect(q('llm-key-dialog').getAttribute('aria-busy')).toBe('true');
      expect(input().readOnly).toBe(true);
      expect(q('llm-key-secondary').getAttribute('aria-disabled')).toBe('true');
      expect(q('llm-key-reveal').getAttribute('aria-disabled')).toBe('true');
      await keydown('Escape');
      expect(q('llm-key-dialog')).not.toBeNull();
      await click('llm-key-save');
      expect(api.llmKeySet).toHaveBeenCalledTimes(1);
      release({ ok: true, data: { set: true, source: 'app', decryptFailed: false, canStore: true } });
      await settle();
      expect(q('llm-key-dialog')).toBeNull();
    });

    it('an unavailable encryption on save switches to D, nothing typed stays', async () => {
      main.saveFails = 'ENCRYPTION_UNAVAILABLE';
      await type(CANARY);
      await click('llm-key-save');
      expect(q('llm-key-dialog').getAttribute('data-state')).toBe('D');
      expect(input().value).toBe('');
      expect(input().getAttribute('aria-disabled')).toBe('true');
    });

    it('Tab cycles inside the dialog and the page shortcuts are ignored', async () => {
      input().focus();
      const stops = ['llm-key-input', 'llm-key-reveal', 'llm-key-secondary', 'llm-key-save'];
      const seen: (string | null)[] = [];
      for (let i = 0; i < 4; i++) {
        await keydown('Tab');
        // jsdom does not move the focus itself; the trap only acts at the ends
        seen.push(active());
      }
      void seen;
      q('llm-key-save').focus();
      await keydown('Tab');
      expect(active()).toBe(stops[0]);
      await keydown('Tab', { shiftKey: true });
      expect(active()).toBe(stops[3]);
      const swallowed = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
      document.dispatchEvent(swallowed);
      expect(swallowed.defaultPrevented).toBe(true);
    });
  });

  describe('B 已保存', () => {
    beforeEach(async () => {
      await create({ file: 'ok' });
      await openFrom();
    });

    it('shows the saved row, no input, 清除 on the left, 关闭 and 替换; focus on 替换', () => {
      expect(rowText()).toBe('已加密保存在这台电脑上');
      expect(q('llm-key-input')).toBeNull();
      expect(buttons()).toEqual(['清除', '关闭', '替换']);
      expect(active()).toBe('llm-key-replace');
    });

    it('替换 opens the input and becomes 保存; 取消 folds it again and the focus returns to 替换', async () => {
      await click('llm-key-replace');
      expect(active()).toBe('llm-key-input');
      expect(buttons()).toEqual(['清除', '取消', '保存']);
      await type(CANARY);
      await click('llm-key-secondary');
      expect(q('llm-key-input')).toBeNull();
      expect(active()).toBe('llm-key-replace');
      expect(buttons()).toEqual(['清除', '关闭', '替换']);
      // Esc does the same as 取消
      await click('llm-key-replace');
      await type(CANARY);
      await keydown('Escape');
      expect(q('llm-key-dialog')).not.toBeNull();
      expect(q('llm-key-input')).toBeNull();
      expect(active()).toBe('llm-key-replace');
      await click('llm-key-replace');
      expect(input().value).toBe('');
    });

    it('替换 then 保存 sends the new key and closes', async () => {
      await click('llm-key-replace');
      await type(CANARY);
      await click('llm-key-save');
      expect(api.llmKeySet).toHaveBeenCalledWith({ apiKey: CANARY });
      expect(q('llm-key-dialog')).toBeNull();
    });

    it('关闭 closes', async () => {
      await click('llm-key-secondary');
      expect(q('llm-key-dialog')).toBeNull();
    });
  });

  describe('清除', () => {
    it('B: the confirmation keeps 保留 focused, Esc returns to 清除; clearing closes both and speaks', async () => {
      await create({ file: 'ok' });
      await openFrom();
      await click('llm-key-clear');
      const confirm = q('llm-key-clear-dialog');
      expect(confirm.getAttribute('role')).toBe('alertdialog');
      expect(confirmBody()).toBe('清除后，需要重新输入密钥才能生成问题和 OKR。');
      expect(text('dialog-cancel')).toBe('保留');
      expect(text('dialog-confirm')).toBe('清除');
      expect(active()).toBe('dialog-cancel');
      expect(q('llm-key-dialog').closest('.scrim')!.hasAttribute('inert')).toBe(true);
      await keydown('Escape');
      expect(q('llm-key-clear-dialog')).toBeNull();
      expect(q('llm-key-dialog')).not.toBeNull();
      expect(active()).toBe('llm-key-clear');
      await click('llm-key-clear');
      await click('dialog-cancel');
      expect(active()).toBe('llm-key-clear');
      await click('llm-key-clear');
      await click('dialog-confirm');
      expect(api.llmKeyClear).toHaveBeenCalledTimes(1);
      expect(q('llm-key-clear-dialog')).toBeNull();
      expect(q('llm-key-dialog')).toBeNull();
      expect(active()).toBe('llm-key-entry');
      await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_GAP_MS + 20));
      fixture.detectChanges();
      expect(text('llm-key-live')).toBe('已清除 AI 服务密钥');
      expect(main.file).toBe('none');
    });

    it('C with a saved key: the confirmation says the environment variable keeps being used', async () => {
      await create({ env: true, file: 'ok' });
      await openFrom();
      expect(buttons()).toEqual(['清除', '关闭', '替换']);
      await click('llm-key-clear');
      expect(confirmBody()).toBe(
        '清除的只是你在这里保存的后备密钥。清除后，仍然会使用环境变量 LLM_API_KEY 里的密钥。',
      );
      await click('dialog-confirm');
      expect(q('llm-key-dialog')).toBeNull();
    });

    it('a failed clear closes the confirmation, shows the error bar and focus is on 清除', async () => {
      await create({ file: 'ok', clearFails: true });
      await openFrom();
      await click('llm-key-clear');
      await click('dialog-confirm');
      expect(q('llm-key-clear-dialog')).toBeNull();
      expect(q('llm-key-error').textContent!.replace(/\s+/g, ' ').trim()).toBe(
        '⚠ 没能清除密钥，请再试一次。',
      );
      expect(q('llm-key-error').getAttribute('role')).toBe('alert');
      expect(active()).toBe('llm-key-clear');
      expect(q('llm-key-dialog')).not.toBeNull();
    });
  });

  describe('C 环境变量生效', () => {
    it('without a saved key: info row, fallback note, 后备密钥 input, 关闭 / 保存; saving keeps C', async () => {
      await create({ env: true });
      await openFrom();
      expect(rowText()).toBe('正在使用环境变量 LLM_API_KEY 里的密钥');
      expect(text('llm-key-note')).toBe(
        '你在这里保存的密钥作为后备，只在没有设置环境变量 LLM_API_KEY 时才会用到。',
      );
      expect(document.querySelector('label')!.textContent).toBe('后备密钥');
      expect(buttons()).toEqual(['关闭', '保存']);
      expect(active()).toBe('llm-key-input');
      await type(CANARY);
      await click('llm-key-save');
      expect(q('llm-key-dialog')).toBeNull();
      await openFrom();
      expect(rowText()).toBe('正在使用环境变量 LLM_API_KEY 里的密钥');
      expect(buttons()).toEqual(['清除', '关闭', '替换']);
      expect(active()).toBe('llm-key-replace');
    });
  });

  describe('D 无法加密', () => {
    const reason =
      '这台电脑不能加密保存密钥，所以这里不能保存。为了安全，不会改用明文保存。你仍然可以用环境变量 LLM_API_KEY 来提供密钥。';

    it('the warning row is a note; input and 保存 are aria-disabled, focusable, described by it', async () => {
      await create({ canStore: false });
      await openFrom();
      const row = q('llm-key-status');
      expect(row.getAttribute('role')).toBe('note');
      expect(rowText()).toBe(reason);
      for (const el of [input(), q('llm-key-save')]) {
        expect(el.getAttribute('aria-disabled')).toBe('true');
        expect(el.getAttribute('title')).toBe(reason);
        expect(el.getAttribute('aria-describedby')).toBe(row.id);
        expect(el.hasAttribute('disabled')).toBe(false);
      }
      expect(input().readOnly).toBe(true);
      expect(buttons()).toEqual(['关闭', '保存']);
      expect(active()).toBe('llm-key-secondary');
      q('llm-key-save').focus();
      expect(active()).toBe('llm-key-save');
      await click('llm-key-save');
      expect(api.llmKeySet).not.toHaveBeenCalled();
    });

    it('with an environment variable there is the second line; with an old file 清除 is offered and focused', async () => {
      await create({ canStore: false, env: true, file: 'ok' });
      await openFrom();
      expect(text('llm-key-note')).toBe(
        '环境变量 LLM_API_KEY 里的密钥正在使用，但这台电脑不能在应用里加密保存密钥。',
      );
      expect(buttons()).toEqual(['清除', '关闭', '保存']);
      expect(active()).toBe('llm-key-clear');
    });
  });

  describe('E 已保存但读不出', () => {
    const warning = '之前保存的密钥读不出来了。点「清除」删掉它，然后可以重新保存。';

    beforeEach(async () => {
      await create({ file: 'unreadable' });
      await openFrom();
    });

    it('a note (not an alert), no input, only 清除 and 关闭, focus on 清除', () => {
      expect(q('llm-key-status').getAttribute('role')).toBe('note');
      expect(rowText()).toBe(warning);
      expect(q('llm-key-input')).toBeNull();
      expect(q('llm-key-dialog').querySelector('[role="alert"]')).toBeNull();
      expect(buttons()).toEqual(['清除', '关闭']);
      expect(active()).toBe('llm-key-clear');
    });

    it('clearing keeps the dialog open as A, the focus in the input, and speaks', async () => {
      await click('llm-key-clear');
      expect(confirmBody()).toBe('清除后，需要重新输入密钥才能生成问题和 OKR。');
      await click('dialog-confirm');
      expect(q('llm-key-clear-dialog')).toBeNull();
      expect(q('llm-key-dialog').getAttribute('data-state')).toBe('A');
      expect(rowText()).toBe('未设置');
      expect(active()).toBe('llm-key-input');
      expect(buttons()).toEqual(['取消', '保存']);
      await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_GAP_MS + 20));
      fixture.detectChanges();
      expect(text('llm-key-live')).toBe('已清除 AI 服务密钥');
    });
  });

  describe('C+E 环境变量生效，已保存的读不出', () => {
    const warning =
      '你之前在这里保存的后备密钥读不出来了，现在用的是环境变量里的密钥，不受影响。点「清除」删掉它，之后可以重新保存一份后备。';

    beforeEach(async () => {
      await create({ env: true, file: 'unreadable' });
      await openFrom();
    });

    it('shows C and the warning under the note; input, reveal and 保存 are aria-disabled with that warning', () => {
      expect(rowText()).toBe('正在使用环境变量 LLM_API_KEY 里的密钥');
      const note = q('llm-key-unreadable');
      expect(note.getAttribute('role')).toBe('note');
      expect(note.textContent!.replace(/\s+/g, ' ').trim()).toBe(warning);
      for (const el of [input(), q('llm-key-reveal'), q('llm-key-save')]) {
        expect(el.getAttribute('aria-disabled')).toBe('true');
        expect(el.getAttribute('aria-describedby')).toBe(note.id);
        expect(el.getAttribute('title')).toBe(warning);
      }
      expect(buttons()).toEqual(['清除', '关闭', '保存']);
      expect(active()).toBe('llm-key-clear');
    });

    it('clicking 保存 sends no request', async () => {
      await click('llm-key-save');
      await keydown('Enter');
      expect(api.llmKeySet).not.toHaveBeenCalled();
    });

    it('clearing leaves a plain C: input and 保存 usable, the focus in the input, announced', async () => {
      await click('llm-key-clear');
      expect(confirmBody()).toBe(
        '清除的只是你在这里保存的后备密钥。清除后，仍然会使用环境变量 LLM_API_KEY 里的密钥。',
      );
      await click('dialog-confirm');
      expect(q('llm-key-dialog').getAttribute('data-state')).toBe('C');
      expect(q('llm-key-unreadable')).toBeNull();
      expect(input().hasAttribute('aria-disabled')).toBe(false);
      expect(input().readOnly).toBe(false);
      expect(active()).toBe('llm-key-input');
      await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_GAP_MS + 20));
      fixture.detectChanges();
      expect(text('llm-key-live')).toBe('已清除 AI 服务密钥');
      await type(CANARY);
      await click('llm-key-save');
      expect(api.llmKeySet).toHaveBeenCalledWith({ apiKey: CANARY });
    });
  });

  describe('opening', () => {
    it('opens again from the wizard button and gives the focus back to it', async () => {
      await create();
      await openFrom('set-key-button');
      expect(q('llm-key-dialog')).not.toBeNull();
      await keydown('Escape');
      expect(active()).toBe('set-key-button');
      await openFrom('set-key-button');
      await type(CANARY);
      await click('llm-key-save');
      expect(active()).toBe('set-key-button');
    });

    it('a status that cannot be read opens as A (the main process still decides on save)', async () => {
      await create();
      api.llmKeyStatus.mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL', message: 'x' } });
      await openFrom();
      expect(q('llm-key-dialog').getAttribute('data-state')).toBe('A');
    });

    it('a reply with extra fields is not trusted', async () => {
      await create();
      api.llmKeyStatus.mockResolvedValueOnce({
        ok: true,
        data: { set: true, source: 'app', decryptFailed: false, canStore: true, last4: 'abcd' },
      });
      await openFrom();
      expect(q('llm-key-dialog').getAttribute('data-state')).toBe('A');
      expect(store.status()).toEqual({ set: false, source: null, decryptFailed: false, canStore: true });
    });
  });

  /**
   * The canary (spec 6.6, decision 安全口径 4): after the flow nothing the user can see or the
   * renderer keeps holds the key or any 4-character piece of it.
   */
  function expectNoKeyAnywhere(): void {
    const pieces: string[] = [];
    for (let i = 0; i + 4 <= CANARY.length; i++) {
      for (let j = i + 4; j <= CANARY.length; j++) pieces.push(CANARY.slice(i, j));
    }
    const dom = document.documentElement.outerHTML;
    const values = Array.from(document.querySelectorAll('input, textarea')).map(
      (el) => (el as HTMLInputElement).value,
    );
    const status = JSON.stringify(store.status());
    const places: [string, string][] = [
      ['DOM', dom],
      ['input values', values.join('\n')],
      ['status', status],
      ['announcement', store.announcement()],
      ['localStorage', JSON.stringify({ ...localStorage })],
      ['sessionStorage', JSON.stringify({ ...sessionStorage })],
      // what came back over the bridge (status / set / clear replies), never what was sent
      ['IPC replies', wire.join('\n')],
    ];
    for (const [where, content] of places) {
      for (const piece of pieces) {
        if (content.includes(piece)) throw new Error(`the key (${piece.length} chars) is in ${where}`);
      }
    }
  }

  it('the canary flow: save, use, replace, clear leave no trace in the renderer', async () => {
    const logs: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logs.push(args.map((a) => JSON.stringify(a)).join(' '));
      });
    }
    await create();
    await openFrom();
    await type(CANARY);
    await click('llm-key-save');
    expectNoKeyAnywhere();
    await openFrom();
    await click('llm-key-replace');
    await type(CANARY + '-2');
    await click('llm-key-save');
    await openFrom();
    await click('llm-key-clear');
    await click('dialog-confirm');
    await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_GAP_MS + 20));
    fixture.detectChanges();
    expectNoKeyAnywhere();
    expect(logs.join('\n')).not.toContain(CANARY.slice(0, 8));
    expect(api.llmKeySet).toHaveBeenCalledTimes(2);
  });
});
