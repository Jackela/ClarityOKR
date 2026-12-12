import {
  Component,
  Injector,
  NgZone,
  // Renderer2 is injected through the constructor, so Angular DI needs the value import.
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  Renderer2,
  computed,
  inject,
  signal,
  type OnDestroy,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  IPC_CHANNELS,
  WIZARD_DRAFT_FORMAT,
  restorableWizardSteps,
  type DraftRow,
} from '@clarityokr/contracts';
import { ReactiveFormsModule, FormControl, Validators } from '@angular/forms';
import { Subject, defer } from 'rxjs';
import { finalize, switchMap, takeUntil } from 'rxjs/operators';

import { ClarificationWizardComponent } from './clarification/components/clarification-wizard.component';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ClarificationOrchestratorService } from './clarification/services/clarification-orchestrator.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ClarificationStateMachine } from './clarification/services/clarification-state-machine.service';

// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { OkrStickyService } from './okr-sticky/services/okr-sticky.service';
import { StickyShellComponent } from './closed-loop/sticky-shell.component';
import { OkrStickyNoteComponent } from './okr-sticky/components/okr-sticky-note.component';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Logger } from './core/services/logger.service';
import { TranslatePipe } from './shared/pipes/translate.pipe';
import { ThemeToggleComponent } from './shared/components/theme-toggle.component';
import { DialogComponent } from './shared/components/dialog.component';
import { ClosedLoopStore } from './closed-loop/closed-loop.store';
import { LlmKeyDialogComponent } from './closed-loop/llm-key-dialog.component';
import { LlmKeyStore } from './closed-loop/llm-key.store';
import { ClosedLoopApi } from './closed-loop/closed-loop-api.service';
import { COPY } from './closed-loop/copy';
import { ExitConfirmComponent } from './closed-loop/exit-confirm.component';
import { StorageNoticesComponent } from './closed-loop/storage-notices.component';
import { UnsavedReporter } from './closed-loop/unsaved-reporter.service';
import { DraftRestoreBarComponent } from './closed-loop/draft-restore-bar.component';
import {
  DraftRestoreHosts,
  structuralTarget,
  textEditDraftRows,
  textEditTarget,
  type DraftApplyResult,
} from './closed-loop/draft-restore';
import { watchDraftRows } from './closed-loop/draft-reporter';
import { EditModeStore } from './okr-sticky/state/edit-mode.store';

/** #110: the note rows of a draft that belong to the OKR this window shows. */
function noteRowsOfShownOkr(rows: readonly DraftRow[], vm: { id: string } | null | undefined) {
  const krs = rows.flatMap((r) =>
    r.kind === 'textEdit' && vm && r.okrId === vm.id
      ? [{ krId: r.krId, statement: r.draft.statement, successMetric: r.draft.successMetric }]
      : [],
  );
  const objective = rows.find(
    (r): r is Extract<DraftRow, { kind: 'objective' }> =>
      r.kind === 'objective' && !!vm && r.okrId === vm.id,
  );
  const added = rows.flatMap((r) => (r.kind === 'addedKr' && vm && r.okrId === vm.id ? r.krs : []));
  return { krs, objective, added };
}

/** Focuses the element once the restored rows are rendered. */
function focusSoon(selector: string): void {
  setTimeout(() => {
    document.querySelector<HTMLElement>(selector)?.focus({ focusVisible: true } as FocusOptions);
  }, 50);
}

@Component({
  selector: 'clarityokr-root',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    ClarificationWizardComponent,
    OkrStickyNoteComponent,
    StickyShellComponent,
    TranslatePipe,
    ThemeToggleComponent,
    StorageNoticesComponent,
    DialogComponent,
    ExitConfirmComponent,
    DraftRestoreBarComponent,
    LlmKeyDialogComponent,
  ],
  template: `
    @if (!isStickyShell) {
      <a href="#main-content" class="skip-link">{{ 'common.skipToContent' | translate }}</a>
      <!-- Full-width bars above the content (spec §7 / §7a): memory, fresh file, legacy. -->
      <clarityokr-storage-notices window="main" />
      <!-- #110: what a session end left unsaved in the wizard (S3§12). -->
      <clarityokr-draft-restore-bar />
      <main id="main-content" class="app-shell" tabindex="-1">
        <section class="intent-panel">
          <div class="intent-header">
            <h1 class="headline" id="main-heading" tabindex="-1">ClarityOKR</h1>
            <div class="intent-header__actions">
              <!-- #234: the AI service key dialog; first in the group, no red dot when unset. -->
              <button
                type="button"
                class="llm-key-entry"
                data-testid="llm-key-entry"
                aria-haspopup="dialog"
                [attr.aria-label]="keyCopy.entry"
                (click)="openKeyDialog($event.currentTarget)"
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
                <span class="llm-key-entry__text">{{ keyCopy.entry }}</span>
              </button>
              @if (hasStickyNote()) {
                <button
                  type="button"
                  class="sticky-reopen"
                  data-testid="sticky-reopen"
                  (click)="reopenSticky()"
                  [attr.aria-label]="'app.reopenSticky' | translate"
                >
                  {{ 'app.reopenSticky' | translate }}
                </button>
              }
              <clarityokr-theme-toggle></clarityokr-theme-toggle>
            </div>
          </div>

          @if (!showClarificationWizard()) {
            <form class="intent-form" (submit)="beginClarification($event)">
              <label for="intent-input" class="intent-label">
                {{ 'app.intentLabel' | translate }}
              </label>
              <div class="input-row">
                <input
                  id="intent-input"
                  data-testid="intent-input"
                  type="text"
                  [formControl]="intentControl"
                  class="intent-input"
                  [placeholder]="'app.intentPlaceholder' | translate"
                  [attr.aria-invalid]="intentControl.invalid && intentControl.touched"
                  [attr.aria-describedby]="
                    intentControl.invalid && intentControl.touched ? 'intent-error' : null
                  "
                />
                <button
                  type="submit"
                  class="submit-button"
                  data-testid="start-clarification"
                  [disabled]="intentControl.invalid"
                  [attr.aria-disabled]="intentControl.invalid"
                >
                  {{ 'app.startClarification' | translate }}
                </button>
              </div>
              @if (intentControl.invalid && intentControl.touched) {
                <div id="intent-error" class="error-message" role="alert">
                  {{ 'app.intentRequired' | translate }}
                </div>
              }
            </form>
          }
        </section>

        @if (showClarificationWizard()) {
          <clarityokr-clarification-wizard
            class="wizard-panel"
            #wizard
            (optionSelected)="onOptionSelected($event)"
            (generate)="onGenerate()"
            (retry)="onRetry()"
            (setKey)="openKeyDialog($event)"
            (goBack)="onWizardBack()"
          ></clarityokr-clarification-wizard>
        }

        @if (hasStickyNote()) {
          <section class="result-panel" data-testid="okr-summary" aria-label="OKR">
            <clarityokr-sticky-note #mainNote [okr]="stickyViewModel()"></clarityokr-sticky-note>
          </section>
        }
        @if (llmKey.isOpen()) {
          <clarityokr-llm-key-dialog />
        }
        <!-- #234: spoken after the key was saved or cleared. -->
        <div class="sr-only" role="status" data-testid="llm-key-live">
          {{ llmKey.announcement() }}
        </div>
        @if (newOkrConfirm()) {
          <clarityokr-dialog
            [title]="newOkrCopy.confirmTitle"
            [body]="newOkrCopy.confirmBody"
            [cancelLabel]="newOkrCopy.keep"
            [confirmLabel]="newOkrCopy.restart"
            [danger]="true"
            testId="new-okr-dialog"
            (cancelled)="keepWizard()"
            (confirmed)="restartWizard()"
          />
        }
      </main>
    } @else {
      <clarityokr-sticky-shell [okr]="stickyViewModel()"></clarityokr-sticky-shell>
    }
    <!-- Quit / restart confirmation (spec §1.2c), in whichever window the main process picks. -->
    <clarityokr-exit-confirm />
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./app.component.scss'],
})
export class AppComponent implements OnDestroy {
  private readonly destroy$ = new Subject<void>();
  private llmBusy = false;
  private currentSessionId = '';

  readonly intentControl = new FormControl('', {
    validators: [Validators.required, Validators.minLength(3)],
    nonNullable: true,
  });

  readonly showClarificationWizard = computed(
    () => this.state.workflowState() !== 'idle' || this.state.hasPrompt() || this.state.hasError(),
  );

  readonly hasStickyNote = computed(() => !!this.stickyGateway.getCurrentViewModel());

  readonly stickyViewModel = computed(() => this.stickyGateway.getCurrentViewModel());

  readonly isStickyShell =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'sticky';

  readonly newOkrCopy = COPY.newOkr;
  readonly keyCopy = COPY.llmKey;
  readonly llmKey = inject(LlmKeyStore);
  /** The current clarification already produced an OKR (the state machine stays in `ready`). */
  private readonly okrGenerated = signal(false);
  /** §4.5a: 「新建 OKR」 arrived while the wizard holds input. */
  readonly newOkrConfirm = signal(false);

  private readonly intentValue = toSignal(this.intentControl.valueChanges, { initialValue: '' });
  private readonly editor = inject(EditModeStore);
  /** The main window's note (its text edit), for 恢复 of a text edit draft (#110). */
  @ViewChild('mainNote') private mainNoteRef?: OkrStickyNoteComponent;
  private mainNote(): OkrStickyNoteComponent | undefined {
    return this.mainNoteRef;
  }
  private readonly closedLoopApi = inject(ClosedLoopApi);
  private readonly closedLoopStore = inject(ClosedLoopStore);
  private readonly zone = inject(NgZone);
  private unsubscribeNewOkr: () => void = () => undefined;

  /**
   * The wizard holds input that is not an OKR yet: a typed goal, or a clarification that started
   * and did not complete (answers, a question on screen, an error to retry).
   */
  readonly wizardDirty = computed(() => {
    const workflow = this.state.workflowState();
    if (workflow === 'completed' || (this.okrGenerated() && workflow !== 'idle')) return false;
    if (workflow !== 'idle') return true;
    return this.intentValue().trim().length > 0 || this.state.history().length > 0;
  });

  constructor(
    readonly state: ClarificationStateMachine,
    private readonly orchestrator: ClarificationOrchestratorService,
    private readonly stickyGateway: OkrStickyService,
    private readonly logger: Logger,
    private readonly renderer: Renderer2,
  ) {
    if (this.isStickyShell) return;
    inject(UnsavedReporter).watch(
      computed(() => ({
        wizard: this.wizardDirty(),
        textEdit: this.editor.isEditing() && this.editor.isDirty(),
        reviewDraft: false,
      })),
      inject(Injector),
    );
    // #110: the wizard's content, for a draft if the session ends (S3§12.1).
    watchDraftRows(
      computed<DraftRow[]>(() => {
        const rows: DraftRow[] = this.wizardDirty() ? [this.wizardDraftRow()] : [];
        // The main window's own text edit (S3§12, 产品经理 decision 2①): same rows as the sticky's.
        const okrId = this.stickyViewModel()?.id;
        if (okrId) rows.push(...textEditDraftRows(this.editor, okrId));
        return rows;
      }),
      inject(Injector),
    );
    inject(DraftRestoreHosts).register({
      targetOf: (row) => {
        if (row.kind === 'textEdit') {
          const vm = this.stickyViewModel();
          // Another OKR is shown: 恢复 switches to the draft's OKR first (its own confirm).
          if (!vm || vm.id !== row.okrId) return 'untouched';
          const saved =
            vm && vm.id === row.okrId
              ? vm.keyResults.map((kr) => ({
                  id: kr.id,
                  statement: kr.statement,
                  successMetric: kr.metricLabel ?? '',
                }))
              : null;
          return textEditTarget(row, saved, this.editor.isEditing() && this.editor.isDirty());
        }
        if (row.kind === 'objective' || row.kind === 'addedKr') {
          const vm = this.stickyViewModel();
          if (!vm || vm.id !== row.okrId) return 'untouched';
          return structuralTarget(
            row,
            { objective: vm.objective, keyResultIds: vm.keyResults.map((kr) => kr.id) },
            this.editor.isEditing() && this.editor.isDirty(),
          );
        }
        return this.wizardDirty() ? 'dirty' : 'untouched';
      },
      apply: (rows) => this.applyDraft(rows),
      focusHeading: () => document.getElementById('main-heading')?.focus(),
    });
    this.unsubscribeNewOkr = this.closedLoopApi.onEvent(IPC_CHANNELS.WIZARD_NEW_OKR, () =>
      this.zone.run(() => this.onNewOkr()),
    );
  }

  /**
   * #110 「恢复」 in the main window: the wizard goal back into its field, the key result texts
   * back into the note's text edit (all still unsaved). Focus (S3§12.3): wizard goal first, else
   * the first restored key result input. Undone by `rollback` when the draft cannot be settled.
   */
  private async applyDraft(rows: readonly DraftRow[]): Promise<DraftApplyResult> {
    const wizard = rows.find((r) => r.kind === 'wizard');
    const target = rows.find(
      (r): r is Exclude<DraftRow, { kind: 'wizard' | 'review' }> =>
        r.kind === 'textEdit' || r.kind === 'objective' || r.kind === 'addedKr',
    );
    if (target && this.stickyViewModel()?.id !== target.okrId) {
      const notSwitched = await this.switchToDraftOkr(target.okrId);
      if (notSwitched) return notSwitched;
    }
    const { krs, objective, added } = noteRowsOfShownOkr(rows, this.stickyViewModel());
    const noteRows = krs.length + added.length + (objective ? 1 : 0);
    // A note row of an OKR this window does not show cannot be put back here.
    if (target && noteRows === 0) return { ok: false };
    if (!wizard && noteRows === 0) return { ok: false };
    const intentBefore = this.intentControl.value;
    const c = this.intentControl;
    const stateBefore = { touched: c.touched, dirty: c.dirty };
    const wasEditing = this.editor.isEditing();
    const checkpoint = this.editor.checkpoint();
    if (noteRows > 0) {
      const note = this.mainNote();
      if (!note || !note.restoreDraft({ objective: objective?.draft, krs, added }))
        return { ok: false };
    }
    let undoWizardSteps: (() => void) | null = null;
    let wizardFocus = '[id="intent-input"]';
    if (wizard && wizard.kind === 'wizard') {
      ({ undo: undoWizardSteps, focus: wizardFocus } = this.restoreWizardDraft(wizard));
    }
    // Focus on the first kind restored, in bar order (S3§12.3 / §12.7 / §12.9).
    focusSoon(
      wizard
        ? wizardFocus
        : `[id="${objective ? 'edit-objective' : `edit-kr-${krs[0]?.krId ?? added[0].id}`}"]`,
    );
    return {
      ok: true,
      rollback: () => {
        if (wizard) {
          undoWizardSteps?.();
          this.restoreIntentField(intentBefore, stateBefore);
        }
        if (noteRows > 0) {
          if (!wasEditing) this.editor.cancelEdits();
          else this.editor.rollbackTo(checkpoint);
        }
      },
    };
  }

  /**
   * #110: the draft's OKR is not the one shown, so switch first. Unsaved edits of the shown OKR
   * are asked about with the existing 「放弃未保存的修改？」 (继续编辑 = nothing changes).
   * Returns the result to answer with when it could not switch, or null once switched.
   */
  private async switchToDraftOkr(okrId: string): Promise<DraftApplyResult | null> {
    if (this.editor.isEditing() && this.editor.isDirty()) {
      const leave = (await this.mainNote()?.confirmDiscard()) ?? false;
      if (!leave) return { ok: false, cancelled: true };
    }
    if (this.editor.isEditing()) this.editor.cancelEdits();
    const opened = await this.closedLoopStore.openFromHistory(okrId);
    if (!opened) return { ok: false };
    await new Promise((resolve) => setTimeout(resolve, 0));
    return null;
  }

  /**
   * #110 / #116 (S3§12.9): the wizard goal back into its field and the wizard back to the step
   * left, from the saved questions only (no model call). Returns how to undo the steps (null
   * when no step was restored) and what to focus.
   */
  private restoreWizardDraft(wizard: Extract<DraftRow, { kind: 'wizard' }>): {
    undo: (() => void) | null;
    focus: string;
  } {
    this.newOkrConfirm.set(false);
    this.intentControl.setValue(wizard.intent);
    const plan = restorableWizardSteps(wizard);
    // Steps that cannot be used were cut (and logged) by the main process already.
    if (!(plan.sessionId && plan.steps.length > 0)) {
      return { undo: null, focus: '[id="intent-input"]' };
    }
    const stateBeforeRestore = this.state.getStateSnapshot();
    const sessionBefore = this.currentSessionId;
    const okrGeneratedBefore = this.okrGenerated();
    const undo = () => {
      this.state.loadSnapshot(stateBeforeRestore);
      this.currentSessionId = sessionBefore;
      this.okrGenerated.set(okrGeneratedBefore);
    };
    this.okrGenerated.set(false);
    this.currentSessionId = plan.sessionId;
    this.state.restore({
      intent: plan.intent,
      sessionId: plan.sessionId,
      steps: plan.steps,
      ready: plan.ready,
    });
    const last = plan.steps.at(-1);
    const focus = plan.ready
      ? '.ready-state [data-testid="clarification-generate"]'
      : last?.selectedOptionId
        ? '.option-card--selected'
        : '[data-testid="clarification-option"]';
    return { undo, focus };
  }

  /** S3-05: the goal field goes back exactly as it was, validation state included (no hint). */
  private restoreIntentField(
    intentBefore: string,
    stateBefore: { touched: boolean; dirty: boolean },
  ): void {
    const c = this.intentControl;
    c.setValue(intentBefore);
    if (stateBefore.dirty) c.markAsDirty();
    else c.markAsPristine();
    if (stateBefore.touched) c.markAsTouched();
    else c.markAsUntouched();
    // the blur of the focused goal field must not mark it touched again
    (document.activeElement as HTMLElement | null)?.blur?.();
    setTimeout(() => {
      if (!stateBefore.touched) c.markAsUntouched();
    }, 0);
  }

  /**
   * #116: the wizard's draft row — the goal, the session, and every question shown with its
   * options and the chosen option id (S3§12.9), in format WIZARD_DRAFT_FORMAT.
   */
  private wizardDraftRow(): DraftRow {
    const workflow = this.state.workflowState();
    const selections = this.state.getStateSnapshot().selections;
    const steps = this.state.history().map((prompt) => ({
      prompt,
      selectedOptionId: selections[prompt.id] ?? null,
    }));
    const ready =
      steps.length > 0 &&
      ((this.state.isReadyToGenerate() && !this.state.currentPrompt()) ||
        workflow === 'generating');
    return {
      kind: 'wizard',
      step: this.wizardStep(),
      intent: this.intentValue(),
      format: WIZARD_DRAFT_FORMAT,
      ...(this.currentSessionId && steps.length > 0 ? { sessionId: this.currentSessionId } : {}),
      steps,
      ready,
    };
  }

  /** The wizard step on screen: 1 for the goal, then one per question answered. */
  wizardStep(): number {
    return this.state.workflowState() === 'idle' ? 1 : this.state.history().length + 1;
  }

  /**
   * 「返回」 / Esc in the wizard: the whole round is cleared (as before), the goal text stays, and
   * the focus goes to the goal field (S3§12.9).
   */
  onWizardBack(): void {
    this.state.reset();
    setTimeout(() => document.getElementById('intent-input')?.focus(), 0);
  }

  /** 「新建 OKR」 from the sticky window (spec §4.5 / §4.5a); the window is already shown. */
  onNewOkr(): void {
    if (this.newOkrConfirm()) return;
    if (this.wizardDirty()) {
      this.newOkrConfirm.set(true);
      return;
    }
    this.resetWizard();
  }

  /** 「继续当前向导」 / Esc: nothing is lost; the focus goes back to where it was. */
  keepWizard(): void {
    this.newOkrConfirm.set(false);
    // The dialog gives the focus back to the field that had it; when the window had no focus
    // before (the click came from the sticky window), the wizard's first field takes it.
    setTimeout(() => {
      if (document.activeElement === document.body || document.activeElement === null) {
        this.focusWizardStart();
      }
    }, 0);
  }

  /** 「重新开始」: back to step one, focus in its first field. */
  restartWizard(): void {
    this.newOkrConfirm.set(false);
    this.resetWizard();
  }

  private resetWizard(): void {
    this.okrGenerated.set(false);
    this.state.reset();
    this.intentControl.reset('');
    setTimeout(() => this.focusWizardStart(), 0);
  }

  private focusWizardStart(): void {
    const input = document.getElementById('intent-input');
    if (input) {
      input.focus();
      return;
    }
    (document.querySelector('clarityokr-clarification-wizard') as HTMLElement | null)?.focus();
  }

  beginClarification(event?: Event): void {
    event?.preventDefault();
    if (this.intentControl.invalid) {
      this.intentControl.markAsTouched();
      return;
    }

    const intent = this.intentControl.value;
    this.okrGenerated.set(false);
    this.state.reset();
    this.state.start(intent);

    this.currentSessionId = crypto.randomUUID();
    defer(() => this.orchestrator.requestPrompt(this.currentSessionId, intent))
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        error: (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.state.setError({ message, recoverable: true });
        },
      });

    // Move focus to the wizard container for screen reader users
    setTimeout(() => {
      const wizardEl = document.querySelector('clarityokr-clarification-wizard');
      if (wizardEl) {
        this.renderer.setAttribute(wizardEl, 'tabindex', '-1');
        (wizardEl as HTMLElement).focus();
      }
    }, 0);
  }

  onOptionSelected(optionId: string): void {
    if (this.llmBusy) {
      return;
    }

    const prompt = this.state.currentPrompt();
    if (!prompt) {
      return;
    }

    this.llmBusy = true;
    this.state.setLoading(true);
    // A new answer after 生成 OKR is new input again (unsaved until the next OKR).
    this.okrGenerated.set(false);

    defer(() => this.orchestrator.recordSelection(this.currentSessionId, prompt.id, optionId))
      .pipe(
        switchMap(() => this.orchestrator.requestNextQuestion(prompt.id, optionId)),
        finalize(() => {
          this.llmBusy = false;
          this.state.setLoading(false);
        }),
        takeUntil(this.destroy$),
      )
      .subscribe({
        error: (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.state.setError({ message, recoverable: true });
        },
      });
  }

  async onGenerate(): Promise<void> {
    const intent = this.intentControl.value;

    try {
      await this.stickyGateway.generate(this.currentSessionId, intent);
      // The wizard's input is an OKR now: nothing unsaved is left in it.
      this.okrGenerated.set(true);
    } catch (error) {
      this.logger.error('[renderer] generate failed', error);
    }
  }

  onRetry(): void {
    this.okrGenerated.set(false);
    const selections = this.state.getStateSnapshot().selections;
    const lastChoice = Object.entries(selections).at(-1);
    this.state.clearError();
    this.state.setLoading(true);
    const request = defer(() =>
      lastChoice
        ? this.orchestrator.requestNextQuestion(lastChoice[0], lastChoice[1])
        : this.orchestrator.requestPrompt(this.currentSessionId, this.intentControl.value),
    );
    request.pipe(takeUntil(this.destroy$)).subscribe({
      error: (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.state.setError({ message, recoverable: true });
      },
    });
  }

  /** #234: opens the key dialog; the focus comes back to opener when it closes. */
  openKeyDialog(opener: EventTarget | null): void {
    void this.llmKey.open(opener instanceof HTMLElement ? opener : null);
  }

  async reopenSticky(): Promise<void> {
    await this.stickyGateway.reopenSticky();
  }

  ngOnDestroy(): void {
    this.unsubscribeNewOkr();
    this.destroy$.next();
    this.destroy$.complete();
  }
}
