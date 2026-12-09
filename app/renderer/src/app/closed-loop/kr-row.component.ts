import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  EventEmitter,
  Input,
  type OnChanges,
  type OnDestroy,
  Output,
  type SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import type {
  KeyResultRecord,
  KrProgressInfo,
  KrStatus,
  ProgressChangeReply,
} from '@clarityokr/contracts';

import { KrProgressHistoryComponent } from './kr-progress-history.component';
import { MeterBarComponent } from '../shared/components/meter-bar.component';
import {
  PopupSelectComponent,
  type PopupOption,
} from '../shared/components/popup-select.component';
import { COPY, STATUS_ICON, STATUS_LABEL, STATUS_ORDER } from './copy';
import { ClosedLoopStore, STALE_CODES, type WriteResult } from './closed-loop.store';
import {
  describeLatestUpdate,
  isDoneButNot100,
  stepProgressText,
  validateProgressInput,
} from './progress-logic';

type EditorMode = 'none' | 'set' | 'replace';

const SLOW_SAVE_MS = 300;

/**
 * One key result: text, metric, status menu, progress bar, inline progress input, the
 * "latest update" row with edit / revert, and the "done but not 100%" hint (spec §3.2–§3.6).
 * Every write goes through {@link ClosedLoopStore}; the row only owns transient UI state.
 */
@Component({
  selector: 'li[clarityokr-kr-row]',
  standalone: true,
  imports: [MeterBarComponent, PopupSelectComponent, KrProgressHistoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kr-row.component.html',
  styleUrls: ['./kr-row.component.scss'],
})
export class KrRowComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) kr!: KeyResultRecord;
  @Input({ required: true }) n = 1;
  @Input() info: KrProgressInfo | undefined;
  /** Editing is blocked (text edit open, regeneration running...). */
  @Input() blocked = false;
  @Input() now: Date = new Date();
  /** The user asked to add a metric: the note opens the text editor. */
  @Output() addMetric = new EventEmitter<string>();
  /** §3.7 selection mode: a checkbox replaces the number. */
  @Input() selecting = false;
  @Input() selected = false;
  /** Added by the last regeneration (the 「新增」 tag). */
  @Input() isNew = false;
  /** #54: no progress for 7×24h (S1§11.2); clears with the next update. */
  @Input() stale = false;
  @Output() toggle = new EventEmitter<string>();
  /** #53 「进度记录」: hidden on a row that is being regenerated (its skeleton). */
  @Input() history = true;
  readonly historyOpen = signal(false);

  readonly copy = COPY;
  get historyButtonId(): string {
    return `kr-history-btn-${this.kr.id}`;
  }
  get historyPanelId(): string {
    return `kr-history-${this.kr.id}`;
  }
  readonly mode = signal<EditorMode>('none');
  readonly draft = signal('');
  readonly saving = signal(false);
  readonly slow = signal(false);
  readonly failure = signal<(() => Promise<void>) | null>(null);
  readonly announcement = signal('');

  readonly statusOptions: readonly PopupOption[] = STATUS_ORDER.map((status) => ({
    value: status,
    label: STATUS_LABEL[status],
    icon: STATUS_ICON[status],
  }));

  @ViewChild('statusMenu') private statusMenu?: PopupSelectComponent;

  private inputRef?: ElementRef<HTMLInputElement>;
  private focusInput = false;
  private focusButton = false;
  private cancelling = false;
  private hadHint: boolean | null = null;
  private slowTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly store = inject(ClosedLoopStore);

  @ViewChild('valueButton') set valueButton(ref: ElementRef<HTMLButtonElement> | undefined) {
    if (ref && this.focusButton) {
      this.focusButton = false;
      ref.nativeElement.focus();
    }
  }

  @ViewChild('valueInput') set valueInput(ref: ElementRef<HTMLInputElement> | undefined) {
    this.inputRef = ref;
    if (ref && this.focusInput) {
      this.focusInput = false;
      ref.nativeElement.focus();
      ref.nativeElement.select();
    }
  }

  get errorId(): string {
    return `kr-${this.kr.id}-error`;
  }

  get reasonId(): string {
    return `kr-${this.kr.id}-reason`;
  }

  get doneHint(): boolean {
    return isDoneButNot100(this.kr.status, this.kr.progress);
  }

  get lastDisabled(): boolean {
    return this.blocked || !this.info?.canRevert;
  }

  validation(): ReturnType<typeof validateProgressInput> {
    return validateProgressInput(this.draft());
  }

  errorMessage(): string | null {
    if (this.mode() === 'none') return null;
    const result = this.validation();
    return result.ok ? null : result.message;
  }

  updateLine(): ReturnType<typeof describeLatestUpdate> {
    return this.info ? describeLatestUpdate(this.info, this.now) : null;
  }

  statusIcon(status: KrStatus): string {
    return STATUS_ICON[status];
  }

  statusLabel(status: KrStatus): string {
    return STATUS_LABEL[status];
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['kr']) {
      const hint = this.doneHint;
      // Announce once, only when the hint appears (not on first render, not while it stays).
      if (this.hadHint === false && hint) this.announcement.set(COPY.kr.doneNot100Spoken(this.n));
      this.hadHint = hint;
    }
  }

  ngOnDestroy(): void {
    this.stopSlowTimer();
  }

  onAddMetric(): void {
    if (this.blocked) return;
    this.addMetric.emit(this.kr.id);
  }

  startEdit(mode: 'set' | 'replace'): void {
    if (this.blocked || this.mode() !== 'none') return;
    this.failure.set(null);
    this.draft.set(this.kr.progress === null ? '' : String(this.kr.progress));
    this.focusInput = true;
    this.mode.set(mode);
  }

  onInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  onInputKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      void this.commit(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelEdit();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
      this.draft.set(stepProgressText(this.draft(), step));
    }
  }

  onInputBlur(): void {
    if (this.cancelling || this.mode() === 'none' || this.saving()) return;
    // A valid value is committed when focus leaves; an invalid one stays open with its error.
    if (this.validation().ok) void this.commit(false);
  }

  private cancelEdit(): void {
    this.cancelling = true;
    this.focusButton = true;
    this.mode.set('none');
    this.draft.set('');
    queueMicrotask(() => (this.cancelling = false));
  }

  private async commit(refocus: boolean): Promise<void> {
    const parsed = this.validation();
    if (!parsed.ok || this.saving()) return;
    const mode = this.mode();
    const value = parsed.value;
    this.closeEditor(refocus);
    if (mode === 'replace') {
      await this.run(
        () => this.store.replaceProgress({ krId: this.kr.id, value }),
        COPY.kr.progressUpdated(this.n, value),
      );
    } else {
      await this.run(
        () => this.store.setProgress({ krId: this.kr.id, status: this.kr.status, value }),
        COPY.kr.progressUpdated(this.n, value),
      );
    }
  }

  private closeEditor(refocus: boolean): void {
    this.cancelling = true;
    this.focusButton = refocus;
    this.mode.set('none');
    queueMicrotask(() => (this.cancelling = false));
  }

  onStatusSelected(value: string | null): void {
    if (this.blocked || value === null || value === this.kr.status) return;
    const status = value as KrStatus;
    void this.run(
      () => this.store.setProgress({ krId: this.kr.id, status }),
      COPY.kr.statusUpdated(this.n, status),
    );
  }

  onSetTo100(): void {
    if (this.blocked) return;
    void this.run(
      () => this.store.setProgress({ krId: this.kr.id, status: this.kr.status, value: 100 }),
      COPY.kr.progressUpdated(this.n, 100),
    );
  }

  onEditLast(): void {
    if (this.lastDisabled) return;
    this.startEdit('replace');
  }

  onRevertLast(): void {
    if (this.lastDisabled) return;
    void this.run(
      () => this.store.revertProgress({ krId: this.kr.id }),
      null,
      (reply) => COPY.kr.reverted(this.n, reply.keyResult.progress, reply.keyResult.status),
    );
  }

  retry(action: () => Promise<void>): void {
    this.failure.set(null);
    void action();
  }

  /** Runs a write; on failure shows the retry row, on success announces the change. */
  private async run(
    write: () => Promise<WriteResult<ProgressChangeReply>>,
    message: string | null,
    describe?: (reply: ProgressChangeReply) => string,
  ): Promise<void> {
    this.failure.set(null);
    this.saving.set(true);
    this.startSlowTimer();
    try {
      const result = await write();
      if (result.ok) {
        if (result.data.changed) {
          this.announcement.set(describe ? describe(result.data) : (message ?? ''));
        }
      } else if (STALE_CODES.has(result.error.code)) {
        // The store reloads the OKR; a retry of the same request could never succeed.
        this.announcement.set(COPY.kr.stale);
      } else {
        this.failure.set(() => this.run(write, message, describe));
      }
    } finally {
      this.saving.set(false);
      this.stopSlowTimer();
    }
  }

  private startSlowTimer(): void {
    this.stopSlowTimer();
    this.slowTimer = setTimeout(() => this.slow.set(true), SLOW_SAVE_MS);
  }

  private stopSlowTimer(): void {
    if (this.slowTimer !== undefined) clearTimeout(this.slowTimer);
    this.slowTimer = undefined;
    this.slow.set(false);
  }

  /** Focus helper for tests / parents. */
  focusStatus(): void {
    this.statusMenu?.focus();
  }
}
