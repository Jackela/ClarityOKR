import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  Injector,
  type AfterViewInit,
  type OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
  ViewChild,
} from '@angular/core';
import { parseSetLlmKeyRequest } from '@clarityokr/contracts';

import { DialogComponent } from '../shared/components/dialog.component';
import { COPY } from './copy';
import { LlmKeyStore } from './llm-key.store';

let nextUid = 0;

/** Keys (with Ctrl/⌘) of the page behind a modal: ignored while the dialog is open. */
const SWALLOWED_KEYS: ReadonlySet<string> = new Set(['1', '2', '3', 's']);

type FieldError = 'empty' | 'too_long' | 'invalid_value';

/**
 * The AI service key dialog (#234, spec-234-ui §2–§4, text from copy.md v2). One form for every
 * state: A 未设置, B 已保存, C 环境变量生效, D 无法加密, E 已保存但读不出, C+E, plus F 保存中,
 * G 校验失败, H 保存 / 清除失败. The state comes from the four fields of the status only.
 *
 * The key lives in the input element and nowhere else: it is not on a signal, not in a form
 * control, not in a draft and not in a log line; it leaves the input once, to the main process.
 * Disabled controls (D, C+E, while saving) are {@code aria-disabled}, never {@code disabled}, so
 * they stay focusable and say why.
 */
@Component({
  selector: 'clarityokr-llm-key-dialog',
  standalone: true,
  imports: [DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scrim" data-testid="llm-key-scrim" (mousedown)="onMouseDown($event)">
      <div
        #box
        class="box"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="titleId"
        [attr.aria-describedby]="leadId"
        [attr.aria-busy]="busy() ? 'true' : null"
        data-testid="llm-key-dialog"
        [attr.data-state]="stateName()"
      >
        <h2 class="title" [id]="titleId">{{ c.title }}</h2>
        <p class="lead" [id]="leadId">{{ c.lead }}</p>

        @if (actionError(); as message) {
          <p class="bar bar--error" role="alert" data-testid="llm-key-error">
            <span aria-hidden="true">⚠ </span>{{ message }}
          </p>
        }

        @if (view().d) {
          <div
            class="status status--warning"
            role="note"
            [id]="statusId"
            data-testid="llm-key-status"
          >
            <svg class="status__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M8 1.8 15 14H1z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
              <path
                d="M8 6.5v3.2"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
              <circle cx="8" cy="11.8" r=".9" fill="currentColor" />
            </svg>
            <span>{{ c.status.cannotStore }}</span>
          </div>
          @if (view().env) {
            <p class="note" data-testid="llm-key-note">{{ c.status.cannotStoreEnv }}</p>
          }
        } @else if (view().env) {
          <div class="status status--info" [id]="statusId" data-testid="llm-key-status">
            <svg class="status__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path
                d="M8 7.2v3.6"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
              <circle cx="8" cy="5" r=".9" fill="currentColor" />
            </svg>
            <span>{{ c.status.env }}</span>
          </div>
          <p class="note" data-testid="llm-key-note">{{ c.status.envFallback }}</p>
          @if (view().ce) {
            <div
              class="status status--warning status--bar"
              role="note"
              [id]="ceNoteId"
              data-testid="llm-key-unreadable"
            >
              <svg
                class="status__icon"
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path
                  d="M8 1.8 15 14H1z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linejoin="round"
                />
                <path
                  d="M8 6.5v3.2"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
                <circle cx="8" cy="11.8" r=".9" fill="currentColor" />
              </svg>
              <span>{{ c.status.unreadableFallback }}</span>
            </div>
          }
        } @else if (view().e) {
          <div
            class="status status--warning"
            role="note"
            [id]="statusId"
            data-testid="llm-key-status"
          >
            <svg class="status__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M8 1.8 15 14H1z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
              <path
                d="M8 6.5v3.2"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
              <circle cx="8" cy="11.8" r=".9" fill="currentColor" />
            </svg>
            <span>{{ c.status.unreadable }}</span>
          </div>
        } @else if (view().set) {
          <div class="status status--success" [id]="statusId" data-testid="llm-key-status">
            <svg class="status__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M3 8.5 6.5 12 13 4.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{{ c.status.saved }}</span>
          </div>
        } @else {
          <div class="status status--none" [id]="statusId" data-testid="llm-key-status">
            <svg class="status__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5" />
            </svg>
            <span>{{ c.status.none }}</span>
          </div>
        }

        @if (view().showInput) {
          <div class="field">
            <label class="field__label" [for]="inputId">{{ view().label }}</label>
            <div class="field__box">
              <input
                #input
                class="field__input"
                [class.field__input--error]="fieldError()"
                [class.is-disabled]="view().inputDisabled"
                [id]="inputId"
                data-testid="llm-key-input"
                [type]="revealed() ? 'text' : 'password'"
                autocomplete="off"
                spellcheck="false"
                autocapitalize="off"
                [readOnly]="busy() || view().inputDisabled"
                [attr.aria-disabled]="view().inputDisabled ? 'true' : null"
                [attr.aria-invalid]="fieldError() ? 'true' : null"
                [attr.aria-describedby]="inputDescribedBy()"
                [attr.title]="disabledHint()"
                (input)="onInput()"
                (paste)="onPaste($event)"
                (keydown.enter)="onEnter($event)"
              />
              <button
                type="button"
                class="reveal"
                data-testid="llm-key-reveal"
                [attr.aria-label]="c.show"
                [attr.aria-pressed]="revealed() ? 'true' : 'false'"
                [attr.aria-disabled]="busy() || view().ce ? 'true' : null"
                [attr.aria-describedby]="view().ce ? ceNoteId : null"
                [attr.title]="view().ce ? c.status.unreadableFallback : null"
                (click)="toggleReveal()"
              >
                @if (revealed()) {
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path
                      d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linejoin="round"
                    />
                    <circle
                      cx="8"
                      cy="8"
                      r="2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    />
                    <path
                      d="M2.5 13.5 13.5 2.5"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    />
                  </svg>
                } @else {
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path
                      d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linejoin="round"
                    />
                    <circle
                      cx="8"
                      cy="8"
                      r="2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    />
                  </svg>
                }
              </button>
            </div>
            @if (fieldError(); as reason) {
              <p class="field__error" role="alert" [id]="errorId" data-testid="llm-key-field-error">
                <span aria-hidden="true">⚠ </span>{{ c.errors[reason] }}
              </p>
            }
          </div>
        }

        <div class="actions">
          @if (view().stored) {
            <button
              #clearButton
              type="button"
              class="btn btn--clear"
              data-testid="llm-key-clear"
              aria-haspopup="dialog"
              [attr.aria-disabled]="busy() ? 'true' : null"
              (click)="askClear()"
            >
              {{ c.clear }}
            </button>
          }
          <span class="actions__spacer"></span>
          <button
            #secondaryButton
            type="button"
            class="btn btn--secondary"
            data-testid="llm-key-secondary"
            [attr.aria-disabled]="busy() ? 'true' : null"
            (click)="onSecondary()"
          >
            {{ view().secondary }}
          </button>
          @if (view().primary === 'replace') {
            <button
              #replaceButton
              type="button"
              class="btn btn--primary"
              data-testid="llm-key-replace"
              [attr.aria-disabled]="busy() ? 'true' : null"
              (click)="onReplace()"
            >
              {{ c.replace }}
            </button>
          } @else if (view().primary === 'save') {
            <button
              type="button"
              class="btn btn--primary"
              [class.btn--loading]="busy()"
              data-testid="llm-key-save"
              [attr.aria-disabled]="saveDisabled() ? 'true' : null"
              [attr.aria-busy]="busy() ? 'true' : null"
              [attr.aria-describedby]="view().inputDisabled ? disabledDescribedBy() : null"
              [attr.title]="disabledHint()"
              (click)="onSave()"
            >
              @if (busy()) {
                <span class="btn__spinner" aria-hidden="true"></span>
              }
              <span class="btn__label" [class.btn__label--hidden]="busy()">{{ c.save }}</span>
            </button>
          }
        </div>
      </div>
    </div>
    @if (confirming()) {
      <clarityokr-dialog
        [title]="cc.title"
        [body]="view().env ? cc.bodyEnv : cc.body"
        [cancelLabel]="cc.keep"
        [confirmLabel]="cc.clear"
        [danger]="true"
        [busy]="clearing()"
        testId="llm-key-clear-dialog"
        (cancelled)="keepKey()"
        (confirmed)="clearKey()"
      />
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .scrim {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        padding: 24px 16px;
        background: var(--color-bg-overlay);
      }
      .box {
        box-sizing: border-box;
        width: min(440px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        overflow-y: auto;
        padding: 24px;
        border-radius: 12px;
        background: var(--color-bg-primary);
        color: var(--color-text-primary);
        box-shadow: var(--shadow-lg);
      }
      .title {
        margin: 0;
        font-size: 18px;
        line-height: 26px;
        font-weight: var(--font-weight-semibold);
      }
      .lead {
        margin: 8px 0 16px;
        font-size: 13px;
        line-height: 20px;
        color: var(--color-text-secondary);
      }
      .status {
        display: flex;
        align-items: center;
        gap: 8px;
        box-sizing: border-box;
        min-height: 36px;
        padding: 0 12px;
        border-radius: 8px;
        font-size: 13px;
        line-height: 20px;
      }
      .status__icon {
        flex: none;
        align-self: flex-start;
        margin-top: 10px;
      }
      .status--none {
        background: var(--color-bg-secondary);
        color: var(--color-text-secondary);
      }
      .status--success {
        background: var(--color-success-light);
        color: var(--color-green-700);
      }
      :host-context([data-theme='dark']) .status--success {
        background: var(--color-success-alpha);
        color: #6ee7b7;
      }
      .status--info {
        background: var(--color-info-light);
        color: var(--color-text-primary);
      }
      :host-context([data-theme='dark']) .status--info {
        background: var(--color-info-alpha);
      }
      .status--warning {
        padding: 8px 12px;
        background: var(--color-warning-light);
        color: var(--color-text-primary);
      }
      .status--warning .status__icon {
        color: var(--color-warning);
        margin-top: 2px;
      }
      :host-context([data-theme='dark']) .status--warning {
        background: var(--color-warning-alpha);
      }
      .status--bar {
        margin-top: 8px;
      }
      .note {
        margin: 8px 0 0;
        font-size: 13px;
        line-height: 20px;
        color: var(--color-text-secondary);
      }
      .bar {
        margin: 0 0 8px;
        padding: 8px 12px;
        border-radius: 8px;
        font-size: 13px;
        line-height: 20px;
      }
      .bar--error {
        background: #fef2f2;
        color: #b91c1c;
      }
      :host-context([data-theme='dark']) .bar--error {
        background: rgba(248, 113, 113, 0.14);
        color: #fca5a5;
      }
      .field {
        margin-top: 16px;
      }
      .field__label {
        display: block;
        margin-bottom: 4px;
        font-size: 13px;
        line-height: 20px;
        font-weight: var(--font-weight-semibold);
      }
      .field__box {
        position: relative;
      }
      .field__input {
        box-sizing: border-box;
        width: 100%;
        height: 40px;
        padding: 0 44px 0 12px;
        border: 1px solid var(--color-border-control);
        border-radius: 8px;
        background: var(--color-bg-primary);
        color: var(--color-text-primary);
        font-family: var(--font-mono);
        font-size: 14px;
      }
      .field__input--error {
        border: 2px solid var(--color-error);
        padding: 0 43px 0 11px;
      }
      .field__input.is-disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .field__input:focus-visible {
        outline: 2px solid var(--color-brand-primary);
        outline-offset: 2px;
      }
      .reveal {
        position: absolute;
        top: 4px;
        right: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .reveal:hover {
        background: var(--color-bg-secondary);
        color: var(--color-text-primary);
      }
      .reveal[aria-disabled='true'] {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .reveal:focus-visible {
        outline: 2px solid var(--color-brand-primary);
        outline-offset: 0;
      }
      .field__error {
        margin: 4px 0 0;
        font-size: 14px;
        line-height: 21px;
        color: #b91c1c;
      }
      :host-context([data-theme='dark']) .field__error {
        color: #fca5a5;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 24px;
      }
      .actions__spacer {
        flex: 1 1 0;
      }
      .btn {
        position: relative;
        box-sizing: border-box;
        min-width: 80px;
        min-height: 36px;
        padding: 0 16px;
        border: 1px solid var(--color-border-control);
        border-radius: var(--radius-md);
        background: transparent;
        color: var(--color-text-primary);
        font: inherit;
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
      }
      .btn:focus-visible {
        outline: 2px solid var(--color-brand-primary);
        outline-offset: 2px;
      }
      .btn--primary {
        border-color: transparent;
        background: var(--color-brand-primary);
        color: #fff;
      }
      .btn--clear {
        border-color: var(--color-error);
        color: #b91c1c;
      }
      :host-context([data-theme='dark']) .btn--clear {
        color: #fca5a5;
      }
      .btn[aria-disabled='true'] {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .btn--loading[aria-disabled='true'] {
        cursor: progress;
        opacity: 1;
      }
      .btn__label--hidden {
        opacity: 0;
      }
      .btn__spinner {
        position: absolute;
        top: 50%;
        left: 50%;
        width: 16px;
        height: 16px;
        margin: -8px 0 0 -8px;
        border: 2px solid transparent;
        border-top-color: currentColor;
        border-right-color: currentColor;
        border-radius: 50%;
        animation: llm-key-spin 0.8s linear infinite;
      }
      @keyframes llm-key-spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .btn__spinner {
          animation-duration: 2.4s;
        }
      }
    `,
  ],
})
export class LlmKeyDialogComponent implements AfterViewInit, OnDestroy {
  private readonly store = inject(LlmKeyStore);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly uid = nextUid++;

  readonly c = COPY.llmKey;
  readonly cc = COPY.llmKey.confirm;
  readonly titleId = `llm-key-title-${this.uid}`;
  readonly leadId = `llm-key-lead-${this.uid}`;
  readonly statusId = `llm-key-status-${this.uid}`;
  readonly ceNoteId = `llm-key-unreadable-${this.uid}`;
  readonly inputId = `llm-key-input-${this.uid}`;
  readonly errorId = `llm-key-error-${this.uid}`;

  @ViewChild('box', { static: true }) private box!: ElementRef<HTMLElement>;
  @ViewChild('input') private input?: ElementRef<HTMLInputElement>;
  @ViewChild('clearButton') private clearButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('secondaryButton') private secondaryButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('replaceButton') private replaceButton?: ElementRef<HTMLButtonElement>;

  /** B / C with a saved key: the input is folded away until 「替换」. */
  readonly replacing = signal(false);
  /** Whether the input has text (only used for 保存 being disabled; the text itself is not kept). */
  private readonly hasText = signal(false);
  readonly revealed = signal(false);
  readonly fieldError = signal<FieldError | null>(null);
  /** H: the save or the clear did not go through. */
  readonly actionError = signal('');
  /** F: waiting for the main process. */
  readonly busy = signal(false);
  readonly confirming = signal(false);
  readonly clearing = signal(false);

  /** Everything the form shows, from the four status fields and the local 「替换」 toggle. */
  readonly view = computed(() => {
    const s = this.store.status();
    const env = s.source === 'env';
    const d = !s.canStore;
    const stored = s.set || s.decryptFailed;
    const e = s.decryptFailed && !env && !d;
    const ce = s.decryptFailed && env && !d;
    const folded = s.set && !d && !this.replacing();
    const showInput = !e && !folded;
    const inputDisabled = d || ce;
    const primary: 'save' | 'replace' | null = e ? null : folded ? 'replace' : 'save';
    const noKey = !stored && !env && !d;
    const secondary = noKey || this.replacing() ? this.c.cancel : this.c.close;
    const label = env && !d ? this.c.fallbackInputLabel : this.c.inputLabel;
    return {
      set: s.set,
      env,
      d,
      stored,
      e,
      ce,
      showInput,
      inputDisabled,
      primary,
      secondary,
      label,
    };
  });

  /** A–E for tests and screenshots; the layout does not depend on it. */
  readonly stateName = computed(() => {
    const v = this.view();
    if (v.d) return v.env ? 'D+C' : 'D';
    if (v.ce) return 'C+E';
    if (v.env) return 'C';
    if (v.e) return 'E';
    return v.set ? 'B' : 'A';
  });

  readonly saveDisabled = computed(
    () => this.busy() || this.view().inputDisabled || !this.hasText(),
  );

  /** Why the input and 保存 cannot be used (D, C+E): the sentence on the screen, as a title. */
  readonly disabledHint = computed(() => {
    const v = this.view();
    if (v.d) return this.c.status.cannotStore;
    if (v.ce) return this.c.status.unreadableFallback;
    return null;
  });

  private readonly onDocumentKeydown = (event: KeyboardEvent): void => this.onKeydown(event);

  disabledDescribedBy(): string | null {
    const v = this.view();
    return v.d ? this.statusId : v.ce ? this.ceNoteId : null;
  }

  inputDescribedBy(): string | null {
    if (this.fieldError()) return this.errorId;
    return this.view().inputDisabled ? this.disabledDescribedBy() : null;
  }

  private readonly inerted: Element[] = [];

  ngAfterViewInit(): void {
    this.makeBackgroundInert();
    this.doc.addEventListener('keydown', this.onDocumentKeydown, true);
    this.focusInitial();
  }

  ngOnDestroy(): void {
    this.doc.removeEventListener('keydown', this.onDocumentKeydown, true);
    for (const element of this.inerted) element.removeAttribute('inert');
    this.inerted.length = 0;
    this.store.returnTarget()?.focus({ focusVisible: true } as FocusOptions);
  }

  /** Spec §2 「焦点」: A / C-without-key → input; B / C-with-key → 替换; D, E, C+E → 清除 (D without one: 关闭). */
  private focusInitial(): void {
    const v = this.view();
    if (v.ce || v.e || v.d) {
      this.focusElement(this.clearButton ?? this.secondaryButton);
    } else if (v.primary === 'replace') {
      this.focusElement(this.replaceButton);
    } else {
      this.focusElement(this.input);
    }
  }

  private focusElement(ref: ElementRef<HTMLElement> | undefined): void {
    ref?.nativeElement.focus({ focusVisible: true } as FocusOptions);
  }

  /** Focus after the next render (the element may not exist yet). */
  private focusAfterRender(pick: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(() => this.focusElement(pick()), { injector: this.injector });
  }

  // --- input ----------------------------------------------------------------------------------

  onInput(): void {
    const el = this.input?.nativeElement;
    this.hasText.set(!!el && el.value.trim().length > 0);
    // Any change takes the error away (spec §3 G).
    if (this.fieldError()) this.fieldError.set(null);
  }

  /** Pasting takes the whitespace and line breaks around the key away. */
  onPaste(event: ClipboardEvent): void {
    const el = this.input?.nativeElement;
    const text = event.clipboardData?.getData('text');
    if (!el || el.readOnly || typeof text !== 'string') return;
    event.preventDefault();
    el.setRangeText(
      text.trim(),
      el.selectionStart ?? el.value.length,
      el.selectionEnd ?? el.value.length,
      'end',
    );
    this.onInput();
  }

  onEnter(event: Event): void {
    event.preventDefault();
    void this.onSave();
  }

  toggleReveal(): void {
    if (this.busy() || this.view().ce) return;
    this.revealed.update((r) => !r);
  }

  private resetInput(): void {
    const el = this.input?.nativeElement;
    if (el) el.value = '';
    this.hasText.set(false);
    this.revealed.set(false);
    this.fieldError.set(null);
  }

  // --- buttons --------------------------------------------------------------------------------

  /** 「取消」 / 「关闭」. */
  onSecondary(): void {
    if (this.busy()) return;
    if (this.replacing()) {
      this.resetInput();
      this.replacing.set(false);
      this.actionError.set('');
      this.focusAfterRender(() => this.replaceButton);
      return;
    }
    this.store.close();
  }

  /** 「替换」 opens the input; the button becomes 「保存」. */
  onReplace(): void {
    if (this.busy()) return;
    this.replacing.set(true);
    this.focusAfterRender(() => this.input);
  }

  async onSave(): Promise<void> {
    if (this.busy() || this.view().inputDisabled || this.view().primary !== 'save') return;
    const el = this.input?.nativeElement;
    if (!el) return;
    // The same rules as the main process (G): empty, too long, characters that are not allowed.
    const checked = parseSetLlmKeyRequest({ apiKey: el.value });
    if (!checked.ok) {
      const reason = checked.error.reason;
      this.fieldError.set(reason === 'too_long' || reason === 'invalid_value' ? reason : 'empty');
      this.focusElement(this.input);
      return;
    }
    this.busy.set(true);
    this.actionError.set('');
    const outcome = await this.store.save(checked.value.apiKey);
    this.busy.set(false);
    // An if chain, not a switch: the coverage build instruments empty fall-through cases,
    // which then fail noFallthroughCasesInSwitch.
    if (outcome.kind === 'ok') {
      this.resetInput();
      this.store.close();
    } else if (outcome.kind === 'invalid') {
      this.fieldError.set(outcome.reason);
      this.focusElement(this.input);
    } else if (outcome.kind === 'unavailable' || outcome.kind === 'unreadable') {
      // D or E / C+E now: nothing was written, and the typed text is not kept.
      this.resetInput();
      this.replacing.set(false);
      this.actionError.set('');
      this.focusAfterRender(() => this.clearButton ?? this.secondaryButton);
    } else {
      this.actionError.set(this.c.saveFailed);
    }
  }

  askClear(): void {
    if (this.busy()) return;
    this.actionError.set('');
    // The confirmation gives the focus back to the element that had it when it opened.
    this.focusElement(this.clearButton);
    this.confirming.set(true);
  }

  keepKey(): void {
    if (this.clearing()) return;
    this.confirming.set(false);
  }

  async clearKey(): Promise<void> {
    if (this.clearing()) return;
    // E and C+E stay open after the clear (the unreadable file was the only reason to be here).
    const stays = this.store.status().decryptFailed;
    this.clearing.set(true);
    const done = await this.store.clear();
    this.clearing.set(false);
    this.confirming.set(false);
    if (!done) {
      this.actionError.set(this.c.clearFailed);
      return;
    }
    if (stays) {
      this.resetInput();
      this.replacing.set(false);
      this.focusAfterRender(() => this.input);
      return;
    }
    this.store.close();
  }

  // --- keyboard and focus ---------------------------------------------------------------------

  /** A press on the scrim or the box (outside the controls) must not take the focus away. */
  onMouseDown(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('button, input, label')) return;
    event.preventDefault();
    const active = this.doc.activeElement;
    if (!(active instanceof Node) || !this.box.nativeElement.contains(active)) {
      this.focusInitial();
    }
  }

  onKeydown(event: KeyboardEvent): void {
    // The clear confirmation on top has its own keys.
    if (this.confirming()) return;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      SWALLOWED_KEYS.has(event.key.toLowerCase())
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.onSecondary();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = Array.from(
      this.box.nativeElement.querySelectorAll<HTMLElement>('button:not([hidden]), input'),
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const active = this.doc.activeElement;
    if (!(active instanceof Node) || !this.box.nativeElement.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private makeBackgroundInert(): void {
    let node: Element | null = this.box.nativeElement.closest('.scrim');
    while (node && node !== this.doc.body) {
      const parent: Element | null = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node || sibling.hasAttribute('inert')) continue;
        if (sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;
        sibling.setAttribute('inert', '');
        this.inerted.push(sibling);
      }
      node = parent;
    }
  }
}
