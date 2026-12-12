import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { ClarificationPrompt, IpcResult, LlmKeyStatus } from '@clarityokr/contracts';

import { ClosedLoopApi } from '../../closed-loop/closed-loop-api.service';
import { LlmKeyDialogComponent } from '../../closed-loop/llm-key-dialog.component';
import { LlmKeyStore } from '../../closed-loop/llm-key.store';
import { Logger } from '../../core/services/logger.service';
import { ClarificationStateMachine } from '../services/clarification-state-machine.service';
import { ClarificationWizardComponent } from './clarification-wizard.component';

/** The text the main process produces when it has no key (Electron adds its own prefix). */
const NO_KEY =
  "Error invoking remote method 'clarityokr:llm:next-question': Error: Invalid configuration: llm.apiKey: Required";

const PROMPT: ClarificationPrompt = {
  id: 'prompt-1',
  question: 'Choose the focus of your goal',
  sequence: 0,
  context: 'ctx',
  options: [
    { id: 'opt-1', label: 'Team productivity', description: undefined, scopeTag: 'team' },
    { id: 'opt-2', label: 'Customer success', description: undefined, scopeTag: 'customer' },
  ],
};

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [ClarificationWizardComponent, LlmKeyDialogComponent],
  template: `
    <clarityokr-clarification-wizard
      (setKey)="store.open($event)"
      (retry)="retries = retries + 1"
    ></clarityokr-clarification-wizard>
    @if (store.isOpen()) {
      <clarityokr-llm-key-dialog />
    }
  `,
})
class Host {
  readonly store = inject(LlmKeyStore);
  retries = 0;
}

describe('wizard error: no AI service key (#234 P1)', () => {
  let fixture: ComponentFixture<Host>;
  let state: ClarificationStateMachine;
  let status: LlmKeyStatus;
  const api = {
    llmKeyStatus: jest.fn(),
    llmKeySet: jest.fn(),
    llmKeyClear: jest.fn(),
  };

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    document.querySelector(`[data-testid="${id}"]`);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  };
  const failWith = (message: string): void => {
    state.setLoading(true);
    state.setLoading(false);
    state.setPrompt(PROMPT);
    state.setError({ message, recoverable: true });
    fixture.detectChanges();
  };
  const active = (): string | null =>
    (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;

  beforeEach(async () => {
    status = { set: false, source: null, decryptFailed: false, canStore: true };
    api.llmKeyStatus.mockImplementation(async () => ({ ok: true, data: status }));
    api.llmKeySet.mockImplementation(async (): Promise<IpcResult<LlmKeyStatus>> => {
      status = { set: true, source: 'app', decryptFailed: false, canStore: true };
      return { ok: true, data: status };
    });
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        ClarificationStateMachine,
        { provide: ClosedLoopApi, useValue: api },
        {
          provide: Logger,
          useValue: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    state = TestBed.inject(ClarificationStateMachine);
    state.reset();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
    jest.clearAllMocks();
  });

  it('shows the fixed sentence, never the raw configuration text', () => {
    failWith(NO_KEY);
    const card = q('error-message')!;
    expect(card.querySelector('.error-text')!.textContent!.trim()).toBe('生成问题需要 AI 服务密钥。');
    expect(card.textContent).not.toContain('apiKey');
    expect(card.textContent).not.toContain('Invalid configuration');
  });

  it('has the key button before 重试, with a name, a dialog popup hint and an icon; 重试 is outlined', () => {
    failWith(NO_KEY);
    const key = q('set-key-button')!;
    const retry = q('retry-button')!;
    expect(key.textContent!.replace(/\s+/g, ' ').trim()).toBe('设置 AI 服务密钥');
    expect(key.getAttribute('aria-haspopup')).toBe('dialog');
    expect(key.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(key.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(key.classList.contains('retry-button--outline')).toBe(false);
    expect(retry.classList.contains('retry-button--outline')).toBe(true);
    expect(key.parentElement).toBe(retry.parentElement);
  });

  it.each([
    ['a network error', 'network error'],
    ['a rejected key', '401 Unauthorized'],
    ['another configuration error', 'Invalid configuration: llm.baseUrl: Invalid URL'],
  ])('%s has no key button and a plain 重试', (_name, message) => {
    failWith(message);
    expect(q('set-key-button')).toBeNull();
    expect(q('retry-button')!.classList.contains('retry-button--outline')).toBe(false);
    expect(q('error-message')!.textContent).toContain(message);
  });

  it('opens the key dialog, and after 保存 the card, the answers and 重试 are untouched and the focus is on the button', async () => {
    state.setLoading(true);
    state.setLoading(false);
    state.setPrompt(PROMPT);
    state.recordSelection('prompt-1', 'opt-1');
    state.setError({ message: NO_KEY, recoverable: true });
    fixture.detectChanges();
    const before = q('error-message')!.textContent;
    const key = q('set-key-button')!;
    key.focus();
    key.click();
    await settle();
    expect(q('llm-key-dialog')).not.toBeNull();
    const input = q<HTMLInputElement>('llm-key-input')!;
    input.value = 'sk-test-0123456789';
    input.dispatchEvent(new Event('input'));
    await settle();
    q('llm-key-save')!.click();
    await settle();
    expect(q('llm-key-dialog')).toBeNull();
    expect(active()).toBe('set-key-button');
    expect(q('error-message')!.textContent).toBe(before);
    expect(state.getStateSnapshot().selections).toEqual({ 'prompt-1': 'opt-1' });
    expect(fixture.componentInstance.retries).toBe(0);
  });

  it('取消 and Esc give the focus back to the button too', async () => {
    failWith(NO_KEY);
    const key = q('set-key-button')!;
    key.focus();
    key.click();
    await settle();
    q('llm-key-secondary')!.click();
    await settle();
    expect(active()).toBe('set-key-button');
    key.click();
    await settle();
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await settle();
    expect(q('llm-key-dialog')).toBeNull();
    expect(active()).toBe('set-key-button');
  });
});
