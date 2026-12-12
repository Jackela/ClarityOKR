import {
  type AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  type QueryList,
  ViewChildren,
  inject,
  signal,
} from '@angular/core';

import type { DraftKeyResult } from '../okr-sticky/state/edit-mode.store';
import { ButtonComponent } from '../shared/components/button.component';
import { COPY } from './copy';
import { TextFieldComponent } from './text-field.component';
import { evaluateText } from './text-limit';
import { TEXT_LIMITS } from '@clarityokr/contracts';

import { announceAgain } from './announce';

export type TextSaveFailure = 'none' | 'failed' | 'over_limit';

/**
 * Text edit mode (spec §3.9): objective, key result text and the metric of every key result
 * in text areas with live limit checks, and a bottom bar with undo / redo / cancel / save.
 * Progress, status and period are not editable here. It is purely presentational: the draft,
 * the undo history and the save request live with the parent.
 */
@Component({
  selector: 'clarityokr-text-edit',
  standalone: true,
  imports: [ButtonComponent, TextFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="edit"
      role="group"
      [attr.aria-label]="t.formLabel"
      data-testid="text-edit"
      (keydown)="onKeydown($event)"
      (focusout)="onFocusOut($event)"
      (paste)="onPaste($event)"
    >
      <div class="edit__body">
        <p class="edit__explain" data-testid="edit-explain">{{ t.explain }}</p>
        <p class="edit__explain">{{ t.progressNote }}</p>

        <clarityokr-text-field
          id="edit-objective"
          [label]="t.objective"
          [value]="objective"
          [maxLength]="limits.objective"
          [rows]="2"
          [readonly]="saving"
          [required]="true"
          [emptyError]="showEmpty('objective') ? t.objectiveEmpty : ''"
          testId="edit-objective"
          (valueChange)="onObjective($event)"
        />

        <!-- #119 S3§12.7z (decision.md C): the container of all key results; the focus goes here
             after restoring a delete / order draft. Same flex gap as .edit__body, so no layout shift. -->
        <div
          id="edit-krs"
          class="edit__krs"
          role="group"
          tabindex="-1"
          data-testid="edit-krs"
          [attr.aria-label]="t.krsLabel"
        >
          @for (kr of keyResults; track kr.id; let i = $index; let last = $last) {
            <div
              class="edit__kr"
              data-testid="edit-kr"
              role="group"
              [attr.aria-labelledby]="'edit-kr-' + kr.id + '-label'"
            >
              <clarityokr-text-field
                [id]="'edit-kr-' + kr.id"
                [label]="t.keyResult(i + 1)"
                [labelActions]="true"
                [value]="kr.statement"
                [maxLength]="limits.keyResult"
                [rows]="2"
                [readonly]="saving"
                [required]="true"
                [placeholder]="t.krPlaceholder"
                [emptyError]="showEmpty(kr.id) ? t.krEmpty : ''"
                [testId]="'edit-kr-' + i"
                (valueChange)="onStatement(kr.id, $event)"
              >
                <div fieldLabelActions class="kr-actions" data-testid="kr-actions">
                  <span class="kr-tip-wrap">
                    <button
                      type="button"
                      class="kr-btn"
                      [attr.data-testid]="'kr-up-' + i"
                      [attr.aria-label]="t.moveUpKr(i + 1)"
                      [attr.aria-disabled]="i === 0 ? 'true' : null"
                      [attr.aria-describedby]="i === 0 ? 'kr-up-tip-' + kr.id : null"
                      [attr.title]="i === 0 ? t.firstHint : t.moveUpKr(i + 1)"
                      (click)="onMove(kr.id, i, -1)"
                    >
                      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                        <path
                          d="M8 13V3 M4 7l4-4 4 4"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                    <span class="kr-tip" role="tooltip" [id]="'kr-up-tip-' + kr.id">{{
                      i === 0 ? t.firstHint : t.moveUpKr(i + 1)
                    }}</span>
                  </span>
                  <span class="kr-tip-wrap">
                    <button
                      type="button"
                      class="kr-btn"
                      [attr.data-testid]="'kr-down-' + i"
                      [attr.aria-label]="t.moveDownKr(i + 1)"
                      [attr.aria-disabled]="last ? 'true' : null"
                      [attr.aria-describedby]="last ? 'kr-down-tip-' + kr.id : null"
                      [attr.title]="last ? t.lastHint : t.moveDownKr(i + 1)"
                      (click)="onMove(kr.id, i, 1)"
                    >
                      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                        <path
                          d="M8 3v10 M4 9l4 4 4-4"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                    <span class="kr-tip" role="tooltip" [id]="'kr-down-tip-' + kr.id">{{
                      last ? t.lastHint : t.moveDownKr(i + 1)
                    }}</span>
                  </span>
                  <span class="kr-tip-wrap kr-tip-wrap--delete">
                    <button
                      type="button"
                      class="kr-btn kr-btn--delete"
                      [attr.data-testid]="'kr-delete-' + i"
                      [attr.aria-label]="t.deleteKr(i + 1)"
                      [attr.aria-disabled]="keyResults.length <= 1 ? 'true' : null"
                      [attr.aria-describedby]="
                        keyResults.length <= 1 ? 'kr-delete-tip-' + kr.id : null
                      "
                      [attr.title]="keyResults.length <= 1 ? t.deleteLastHint : t.deleteKr(i + 1)"
                      (click)="onDelete(kr.id, i)"
                    >
                      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                        <path
                          d="M3 4.5h10 M6.5 4.5V3h3v1.5 M4.5 4.5l.6 8.5h5.8l.6-8.5 M7 7v4 M9 7v4"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                    <span class="kr-tip" role="tooltip" [id]="'kr-delete-tip-' + kr.id">{{
                      keyResults.length <= 1 ? t.deleteLastHint : t.deleteKr(i + 1)
                    }}</span>
                  </span>
                </div>
              </clarityokr-text-field>
              <clarityokr-text-field
                [id]="'edit-metric-' + kr.id"
                [label]="t.metricShort"
                [srPrefix]="'关键结果 ' + (i + 1) + ' 的'"
                [value]="kr.successMetric"
                [maxLength]="limits.successMetric"
                [rows]="1"
                [readonly]="saving"
                [placeholder]="t.metricPlaceholder"
                [testId]="'edit-metric-' + i"
                (valueChange)="onMetric(kr.id, $event)"
              />
            </div>
          }
        </div>
      </div>

      @if (saveError !== 'none') {
        <div class="edit__fail" role="alert" data-testid="edit-save-failed">
          {{ saveError === 'over_limit' ? t.saveOverLimit : t.saveFailed }}
        </div>
      }
      @if (saving) {
        <span class="sr-only" role="status">{{ t.saving }}</span>
      }
      <span class="sr-only" role="status" data-testid="kr-live">{{ krLive() }}</span>
      <span id="edit-save-hint" class="sr-only">{{ hint() }}</span>

      <div class="edit__bar" data-testid="edit-bar">
        <div class="edit__bar-side">
          <clarityokr-button
            variant="ghost"
            size="sm"
            testId="edit-undo"
            [attr.title]="t.undoTitle"
            [ariaLabel]="t.undo + '编辑'"
            [disabled]="saving"
            [ariaDisabled]="!canUndo && !saving"
            (onClick)="undo.emit()"
          >
            <svg class="edit__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M6 3 2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            {{ t.undo }}
          </clarityokr-button>
          <clarityokr-button
            variant="ghost"
            size="sm"
            testId="edit-redo"
            [attr.title]="t.redoTitle"
            [ariaLabel]="t.redo + '编辑'"
            [disabled]="saving"
            [ariaDisabled]="!canRedo && !saving"
            (onClick)="redo.emit()"
          >
            <svg class="edit__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M10 3l3.5 3.5L10 10M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            {{ t.redo }}
          </clarityokr-button>
        </div>
        <div class="edit__bar-side">
          <clarityokr-button
            variant="secondary"
            size="sm"
            testId="edit-cancel"
            [disabled]="saving"
            (onClick)="cancel.emit()"
          >
            {{ t.cancel }}
          </clarityokr-button>
          <clarityokr-button
            variant="primary"
            size="sm"
            testId="edit-save"
            [disabled]="!canSave"
            [loading]="saving"
            [ariaDescribedBy]="canSave ? undefined : describedBy()"
            (onClick)="save.emit()"
          >
            {{ t.save }}
          </clarityokr-button>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./text-edit.component.scss'],
})
export class TextEditComponent implements AfterViewInit {
  @Input({ required: true }) objective = '';
  @Input({ required: true }) keyResults: readonly DraftKeyResult[] = [];
  @Input() canUndo = false;
  @Input() canRedo = false;
  @Input() canSave = false;
  @Input() saving = false;
  @Input() saveError: TextSaveFailure = 'none';
  /**
   * Where the focus goes on open: the new key result's text (add flow), a key result's metric
   * (「添加度量」); otherwise the objective.
   */
  @Input() focusTarget: { id: string; field: 'statement' | 'metric' } | null = null;

  @Output() objectiveChange = new EventEmitter<string>();
  @Output() statementChange = new EventEmitter<{ id: string; value: string }>();
  @Output() metricChange = new EventEmitter<{ id: string; value: string }>();
  @Output() undo = new EventEmitter<void>();
  @Output() redo = new EventEmitter<void>();
  @Output() save = new EventEmitter<void>();
  /** The current undo step ends here (blur, paste): the next typing starts a new one. */
  @Output() boundary = new EventEmitter<void>();
  @Output() cancel = new EventEmitter<void>();
  /** #119 §3.9b: delete this key result from the draft (never emitted for a disabled button). */
  @Output() deleteKr = new EventEmitter<string>();
  /** #119 §3.9b: move this key result one place up (-1) or down (+1). */
  @Output() moveKr = new EventEmitter<{ id: string; direction: -1 | 1 }>();

  /** #119: the role=status sentence after a delete / move. */
  readonly krLive = signal('');

  readonly t = COPY.edit;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly limits = TEXT_LIMITS;

  @ViewChildren(TextFieldComponent) private fields!: QueryList<TextFieldComponent>;

  /** Fields the user has touched: an empty one only shows its error after that. */
  private readonly touched = signal<ReadonlySet<string>>(new Set());

  ngAfterViewInit(): void {
    const list = this.fields.toArray();
    const target = this.focusTarget
      ? list.find(
          (field) =>
            field.id ===
            `${this.focusTarget?.field === 'metric' ? 'edit-metric' : 'edit-kr'}-${this.focusTarget?.id}`,
        )
      : list[0];
    (target ?? list[0])?.focus();
  }

  showEmpty(key: string): boolean {
    if (!this.touched().has(key)) return false;
    return key === 'objective'
      ? this.objective.trim().length === 0
      : (this.keyResults.find((kr) => kr.id === key)?.statement.trim().length ?? 1) === 0;
  }

  private touch(key: string): void {
    if (this.touched().has(key)) return;
    this.touched.update((set) => new Set(set).add(key));
  }

  onObjective(value: string): void {
    this.touch('objective');
    this.objectiveChange.emit(value);
    this.endPaste();
  }

  onStatement(id: string, value: string): void {
    this.touch(id);
    this.statementChange.emit({ id, value });
    this.endPaste();
  }

  onMetric(id: string, value: string): void {
    this.metricChange.emit({ id, value });
    this.endPaste();
  }

  private pasting = false;

  /** A paste is its own undo step: end the running one before the pasted text arrives. */
  onPaste(event: ClipboardEvent): void {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    this.boundary.emit();
    this.pasting = true;
    // The `input` event of the paste follows at once; if there is none, forget the flag.
    setTimeout(() => (this.pasting = false), 0);
  }

  /** ...and so is the typing after it: the pasted text is never merged into later input. */
  private endPaste(): void {
    if (!this.pasting) return;
    this.pasting = false;
    this.boundary.emit();
  }

  /** Leaving a field marks it touched (so an empty new key result shows its error). */
  onFocusOut(event: FocusEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    this.boundary.emit();
    if (target.id === 'edit-objective') this.touch('objective');
    else if (target.id.startsWith('edit-kr-')) this.touch(target.id.slice('edit-kr-'.length));
  }

  /**
   * #119 「删除关键结果 {n}」. A disabled button (only one key result left, or saving) does
   * nothing at all: no change, no undo step, no announcement (G10 ③b). The focus goes to the
   * delete button of the key result now in this place, or of the new last one.
   */
  onDelete(id: string, index: number): void {
    if (this.saving || this.keyResults.length <= 1) return;
    this.deleteKr.emit(id);
    announceAgain(this.krLive, this.t.deletedLive(index + 1));
    this.focusLater(() => `kr-delete-${Math.min(index, this.keyResults.length - 1)}`);
  }

  /**
   * #119 「上移 / 下移关键结果 {n}」. Disabled at the first / last place (and while saving): does
   * nothing. The focus follows the key result and stays on the same kind of button.
   */
  onMove(id: string, index: number, direction: -1 | 1): void {
    const target = index + direction;
    if (this.saving || target < 0 || target >= this.keyResults.length) return;
    this.moveKr.emit({ id, direction });
    announceAgain(
      this.krLive,
      direction < 0 ? this.t.movedUpLive(target + 1) : this.t.movedDownLive(target + 1),
    );
    this.focusLater(() => `kr-${direction < 0 ? 'up' : 'down'}-${target}`);
  }

  /** Focus a button by test id once the list has been re-rendered. */
  private focusLater(testId: () => string): void {
    setTimeout(() => {
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-testid="${testId()}"]`)
        ?.focus({ focusVisible: true } as FocusOptions);
    }, 0);
  }

  /** Explains the disabled save button: the first thing that is empty or over its limit. */
  describedBy(): string {
    const invalid = (text: string, limit: number): boolean => evaluateText(text, limit).invalid;
    if (invalid(this.objective, this.limits.objective)) return 'edit-objective-error';
    for (const kr of this.keyResults) {
      if (invalid(kr.statement, this.limits.keyResult)) return `edit-kr-${kr.id}-error`;
      if (invalid(kr.successMetric, this.limits.successMetric)) return `edit-metric-${kr.id}-error`;
    }
    return 'edit-save-hint';
  }

  hint(): string {
    return this.describedBy() === 'edit-save-hint' && !this.canSave ? this.t.needFill : '';
  }

  onKeydown(event: KeyboardEvent): void {
    // An IME is composing: Esc ends the composition, Ctrl/⌘+Z belongs to the IME. None of it is
    // ours (no cancel, no undo, no save) until the composition is over.
    if (event.isComposing || event.keyCode === 229) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !event.altKey) {
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        if (this.canUndo && !this.saving) this.undo.emit();
        return;
      }
      if ((key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.shiftKey)) {
        event.preventDefault();
        if (this.canRedo && !this.saving) this.redo.emit();
        return;
      }
      if (key === 'enter' || (key === 's' && !event.shiftKey)) {
        event.preventDefault();
        if (this.canSave) this.save.emit();
        return;
      }
    }
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      if (!this.saving) this.cancel.emit();
    }
  }
}
