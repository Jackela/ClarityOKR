/**
 * Multi-step wizard for OKR clarification process.
 *
 * @example
 * <clarityokr-clarification-wizard
 *   (optionSelected)="onSelect($event)"
 *   (generate)="onGenerate()"
 *   (goBack)="onBack()">
 * </clarityokr-clarification-wizard>
 */

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Output,
} from '@angular/core';

import { COPY } from '../../closed-loop/copy';
import { ProgressIndicatorComponent } from '../../shared/components/progress-indicator.component';
import { SkeletonComponent } from '../../shared/components/skeleton.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ClarificationStateMachine } from '../services/clarification-state-machine.service';

@Component({
  selector: 'clarityokr-clarification-wizard',
  standalone: true,
  imports: [ProgressIndicatorComponent, SkeletonComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./clarification-wizard.component.scss'],
  template: `
    <section
      class="wizard-container"
      [attr.aria-label]="'clarification.wizard.ariaLabel' | translate"
      [attr.aria-busy]="state.isLoading()"
    >
      <!-- Progress (#123 / S3§12.9): question pages show 「n / total」; ready screen
           keeps the bar (full, green) but does not render the counter row. -->
      @if (state.history().length > 0 || state.currentPrompt()) {
        <clarityokr-progress-indicator
          [current]="progressCurrent"
          [total]="progressTotal"
          [label]="'clarification.wizard.question' | translate"
          [showCounter]="!isReadyScreen"
          [complete]="isReadyScreen"
        ></clarityokr-progress-indicator>
      }

      <!-- Back Button -->
      @if (state.history().length > 0) {
        <button
          type="button"
          class="back-button"
          (click)="goBack.emit()"
          [attr.aria-label]="'clarification.wizard.backAriaLabel' | translate"
        >
          <span aria-hidden="true">←</span> {{ 'clarification.wizard.back' | translate }}
        </button>
      }

      <!-- Live region for loading status -->
      <div
        aria-live="polite"
        aria-atomic="true"
        class="sr-only"
        [attr.aria-hidden]="!state.isLoading()"
      >
        @if (state.isLoading()) {
          {{ 'clarification.wizard.loadingNext' | translate }}
        }
      </div>

      <!-- Skeleton Loading State -->
      @if (state.isLoading()) {
        <div
          class="loading-container"
          role="status"
          [attr.aria-label]="'loading.ariaLabel' | translate"
        >
          <clarityokr-skeleton
            type="text"
            [lines]="2"
            [lastLineWidth]="60"
            [ariaLabel]="'clarification.wizard.loadingQuestion' | translate"
          ></clarityokr-skeleton>
          <div class="skeleton-spacing"></div>
          <clarityokr-skeleton
            type="options"
            [count]="3"
            [ariaLabel]="'clarification.wizard.loadingOptions' | translate"
          ></clarityokr-skeleton>
        </div>
      }

      <!-- Current prompt display -->
      @if (state.currentPrompt(); as prompt) {
        <article class="prompt-container">
          <header class="prompt-header">
            <h2 class="prompt-question" data-testid="prompt-question" id="prompt-question">
              {{ prompt.question }}
            </h2>
            @if (prompt.context) {
              <p class="prompt-context" id="prompt-context">{{ prompt.context }}</p>
            }
          </header>

          <div
            class="option-grid"
            role="radiogroup"
            [attr.aria-labelledby]="'prompt-question'"
            [attr.aria-describedby]="prompt.context ? 'prompt-context' : null"
          >
            @for (option of prompt.options; track option.id; let i = $index) {
              <button
                type="button"
                class="option-card"
                [class.option-card--selected]="state.currentSelection() === option.id"
                data-testid="clarification-option"
                role="radio"
                [attr.aria-checked]="state.currentSelection() === option.id"
                [attr.aria-posinset]="i + 1"
                [attr.aria-setsize]="prompt.options.length"
                [attr.aria-label]="
                  option.label + (option.description ? '：' + option.description : '')
                "
                [attr.data-shortcut]="i < 9 ? i + 1 : null"
                (click)="onOptionSelect(option.id)"
                (keydown)="onOptionKeydown($event, option.id)"
              >
                <div class="option-number" aria-hidden="true">{{ i + 1 }}</div>
                <div class="option-content">
                  <span class="option-label">{{ option.label }}</span>
                  @if (option.description) {
                    <small class="option-description">{{ option.description }}</small>
                  }
                </div>
                @if (state.currentSelection() === option.id) {
                  <span class="option-check" aria-hidden="true">✓</span>
                }
              </button>
            }
          </div>

          <p class="keyboard-hint" aria-hidden="true">
            {{ 'clarification.wizard.keyboardHint' | translate: { count: prompt.options.length } }}
          </p>

          @if (state.validationError(); as validationError) {
            <div class="validation-error" role="alert" id="validation-error" aria-live="assertive">
              <span class="validation-icon" aria-hidden="true">⚠️</span>{{ validationError }}
            </div>
          }

          <button
            type="button"
            class="generate-button"
            [class.generate-button--ready]="state.isReadyToGenerate()"
            data-testid="clarification-generate"
            [disabled]="!state.isReadyToGenerate()"
            [attr.aria-disabled]="!state.isReadyToGenerate()"
            [attr.aria-describedby]="state.validationError() ? 'validation-error' : null"
            (click)="onGenerate()"
          >
            <span class="generate-text">{{ 'clarification.wizard.generateOkr' | translate }}</span>
            @if (state.isReadyToGenerate()) {
              <span class="generate-hint" aria-hidden="true">{{
                'clarification.wizard.generateHint' | translate
              }}</span>
            }
          </button>
        </article>
      }

      <!-- Generate button when ready but no prompt (error recovery) -->
      @if (state.isReadyToGenerate() && !state.currentPrompt()) {
        <article class="prompt-container">
          <div class="ready-state">
            <div class="ready-icon" aria-hidden="true">✓</div>
            <h2 class="ready-title">{{ 'clarification.wizard.ready.title' | translate }}</h2>
            <p class="ready-description">
              {{
                'clarification.wizard.ready.description'
                  | translate: { count: state.history().length }
              }}
            </p>
            <button
              type="button"
              class="generate-button generate-button--ready"
              data-testid="clarification-generate"
              [attr.aria-label]="'clarification.wizard.generateAriaLabel' | translate"
              (click)="onGenerate()"
            >
              <span class="generate-text">{{
                'clarification.wizard.generateOkr' | translate
              }}</span>
            </button>
          </div>
        </article>
      }

      <!-- Error display -->
      @if (state.hasError()) {
        <div class="error-container" data-testid="error-message" role="alert" aria-live="assertive">
          <div class="error-icon" aria-hidden="true">⚠️</div>
          <div class="error-content">
            <p class="error-text" [class.error-text--key]="state.errorKind() === 'llm_key_missing'">
              {{ state.errorMessage() }}
            </p>
            @if (state.errorKind() === 'llm_key_missing') {
              <!-- #234 P1: no AI service key. The key button is the main action, 重试 is outlined. -->
              <div class="error-actions">
                <button
                  type="button"
                  class="retry-button key-button"
                  data-testid="set-key-button"
                  aria-haspopup="dialog"
                  (click)="onSetKey($event)"
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <circle
                      cx="5.5"
                      cy="10.5"
                      r="3.2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    />
                    <path
                      d="M8 8l5.5-5.5M11.5 4.5l1.8 1.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    />
                  </svg>
                  {{ keyButtonLabel }}
                </button>
                <button
                  type="button"
                  class="retry-button retry-button--outline"
                  data-testid="retry-button"
                  [attr.aria-label]="'common.retry' | translate"
                  (click)="onRetry()"
                >
                  {{ 'common.retry' | translate }}
                </button>
              </div>
            } @else {
              <button
                type="button"
                class="retry-button"
                data-testid="retry-button"
                [attr.aria-label]="'common.retry' | translate"
                (click)="onRetry()"
              >
                {{ 'common.retry' | translate }}
              </button>
            }
          </div>
        </div>
      }
    </section>
  `,
})
export class ClarificationWizardComponent {
  readonly estimatedTotalSteps = 5;

  /**
   * Question number on screen (#123). SET_PROMPT / RESTORE already put the current
   * prompt in `history`, so do not add an extra 1 for `currentPrompt`.
   */
  get progressCurrent(): number {
    return this.state.history().length;
  }

  get progressTotal(): number {
    return Math.max(this.progressCurrent, this.estimatedTotalSteps);
  }

  /** Ready-to-generate screen: no current prompt, generate CTA in `.ready-state`. */
  get isReadyScreen(): boolean {
    return this.state.isReadyToGenerate() && !this.state.currentPrompt();
  }

  constructor(public readonly state: ClarificationStateMachine) {}

  @Output() optionSelected = new EventEmitter<string>();
  @Output() generate = new EventEmitter<void>();
  @Output() retry = new EventEmitter<void>();
  /** #234: the key button of the 「no AI service key」 error; the element gets the focus back. */
  @Output() setKey = new EventEmitter<HTMLElement>();
  @Output() goBack = new EventEmitter<void>();

  onOptionSelect(optionId: string): void {
    this.optionSelected.emit(optionId);
  }

  onGenerate(): void {
    this.generate.emit();
  }

  readonly keyButtonLabel = COPY.llmKey.wizardButton;

  onSetKey(event: Event): void {
    const button = event.currentTarget;
    if (button instanceof HTMLElement) this.setKey.emit(button);
  }

  onRetry(): void {
    this.retry.emit();
  }

  onOptionKeydown(event: KeyboardEvent, optionId: string): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.onOptionSelect(optionId);
    }
  }

  @HostListener('document:keydown', ['$event'])
  handleKeyboard(event: KeyboardEvent): void {
    // Typing in any text field (input, textarea, contenteditable, select) keeps its own keys,
    // and nothing reaches the wizard while a modal dialog is open in front of it.
    if (event.defaultPrevented || isTextEntryTarget(event.target)) return;
    if (document.querySelector('[aria-modal="true"]')) return;

    const currentPrompt = this.state.currentPrompt();
    if (!currentPrompt) return;

    const keyNumber = parseInt(event.key, 10);
    if (!isNaN(keyNumber) && keyNumber >= 1 && keyNumber <= currentPrompt.options.length) {
      event.preventDefault();
      this.onOptionSelect(currentPrompt.options[keyNumber - 1].id);
      return;
    }

    if (event.key === 'Escape' && this.state.history().length > 0) {
      event.preventDefault();
      this.goBack.emit();
      return;
    }

    if (event.key === 'Enter' && event.ctrlKey && this.state.isReadyToGenerate()) {
      event.preventDefault();
      this.onGenerate();
    }
  }
}

/** The keyboard belongs to a text field: digits and Esc must not drive the wizard. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  return (
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}
