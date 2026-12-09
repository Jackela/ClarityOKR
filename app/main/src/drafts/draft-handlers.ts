import {
  IPC_CHANNELS,
  draftReportSchema,
  draftSettleSchema,
  filterDraftRows,
  planKrOrder,
  sameRelativeOrder,
  ipcFail,
  ipcOk,
  sortDraftRows,
  trimWizardDraftRow,
  draftRowKey,
  type DraftGetReply,
  type DraftRow,
  type DraftSettleReply,
  type DraftTargetState,
  type DraftWindow,
  type IpcResult,
  type ResolvedDraftRow,
} from '@clarityokr/contracts';
import type { IpcMain } from 'electron';

import type { LocalLogFile } from '../core/local-log-file.js';
import { Logger } from '../core/logger.js';
import type { OkrStore } from '../persistence/okr-store/okr-store.js';
import type { SessionDraftStore } from './session-draft-store.js';

export interface DraftHandlerDeps {
  drafts: SessionDraftStore;
  store: Pick<OkrStore, 'getObjective' | 'getReview' | 'listObjectivesBySession'>;
  /** Which window an IPC sender is (`null`: neither, e.g. a closed one). */
  windowOf: (senderId: number) => DraftWindow | null;
  /** #116: the main process log file (wizard steps cut back on restore). */
  log?: Pick<LocalLogFile, 'warn'>;
}

interface Sender {
  sender: { id: number };
}

function liveKrs(store: DraftHandlerDeps['store'], okrId: string) {
  const objective = store.getObjective(okrId);
  if (!objective) return null;
  return { objective, krs: objective.keyResults.filter((kr) => kr.removedAt === null) };
}

/** Where a row would go back to: still there? unchanged since the draft? (S3§12.4 / §12.3) */
export function targetState(
  store: DraftHandlerDeps['store'],
  row: DraftRow,
  siblings: readonly DraftRow[] = [],
): DraftTargetState {
  if (row.kind === 'wizard') {
    // #116: an OKR generated from this wizard session was saved after the draft (e.g. the
    // session ended between saving the OKR and closing the wizard) → void, no duplicate OKR.
    // Decided by the wizard session id only, never by the title.
    const saved = row.sessionId ? store.listObjectivesBySession(row.sessionId).length > 0 : false;
    return { exists: true, unchangedSinceDraft: !saved };
  }
  const found = liveKrs(store, row.okrId);
  if (!found) return { exists: false };
  if (row.kind === 'objective') {
    return { exists: true, unchangedSinceDraft: found.objective.title === row.base };
  }
  if (row.kind === 'addedKr') {
    // Saved since the draft: the added key results are in the OKR now (#117 rule 1).
    const saved = new Set(found.objective.keyResults.map((kr) => kr.id));
    return { exists: true, unchangedSinceDraft: !row.krs.some((kr) => saved.has(kr.id)) };
  }
  if (row.kind === 'deletedKr') {
    // S3§12.7z: still-active ones are restored (partial = the actual count); ones removed since
    // (saved) are dropped silently; ones that are not in the OKR at all are gone.
    const active = new Set(found.krs.map((kr) => kr.id));
    const known = new Set(found.objective.keyResults.map((kr) => kr.id));
    if (row.krIds.some((krId) => active.has(krId)))
      return { exists: true, unchangedSinceDraft: true };
    const anyGone = row.krIds.some((krId) => !known.has(krId));
    return anyGone ? { exists: false } : { exists: true, unchangedSinceDraft: false };
  }
  if (row.kind === 'krOrder') {
    const activeIds = found.krs.map((kr) => kr.id);
    // The order was saved since the draft → void.
    if (!sameRelativeOrder(row.base, activeIds))
      return { exists: true, unchangedSinceDraft: false };
    const form = formAfterRestore(found, row.okrId, siblings);
    const plan = planKrOrder(row.order, form);
    if (!plan) return { exists: false };
    return { exists: true, unchangedSinceDraft: plan.some((id, i) => id !== form[i]) };
  }
  if (row.kind === 'textEdit') {
    const kr = found.krs.find((k) => k.id === row.krId);
    if (!kr) return { exists: false };
    const saved = { statement: kr.statement, successMetric: kr.successMetric ?? '' };
    return {
      exists: true,
      unchangedSinceDraft:
        saved.statement === row.base.statement && saved.successMetric === row.base.successMetric,
    };
  }
  const review = store.getReview(row.okrId);
  const saved = review
    ? { wentWell: review.wentWell, fellShort: review.fellShort, nextSteps: review.nextSteps }
    : { wentWell: '', fellShort: '', nextSteps: '' };
  return {
    exists: true,
    unchangedSinceDraft:
      saved.wentWell === row.base.wentWell &&
      saved.fellShort === row.base.fellShort &&
      saved.nextSteps === row.base.nextSteps,
  };
}

/**
 * The key result ids in the form once the earlier kinds of the same draft are restored: the
 * active ones, minus those the draft deletes, plus the drafted added ones (S3§12.7z: the order
 * is computed last).
 */
function formAfterRestore(
  found: NonNullable<ReturnType<typeof liveKrs>>,
  okrId: string,
  siblings: readonly DraftRow[],
): string[] {
  const deleted = new Set(
    siblings.flatMap((r) => (r.kind === 'deletedKr' && r.okrId === okrId ? r.krIds : [])),
  );
  const added = siblings.flatMap((r) =>
    r.kind === 'addedKr' && r.okrId === okrId ? r.krs.map((kr) => kr.id) : [],
  );
  return [...found.krs.map((kr) => kr.id).filter((id) => !deleted.has(id)), ...added];
}

function resolve(store: DraftHandlerDeps['store'], row: DraftRow): ResolvedDraftRow {
  const key = draftRowKey(row);
  if (row.kind === 'wizard') return { key, row };
  const found = liveKrs(store, row.okrId);
  if (!found) throw new Error('resolve() is only called for rows whose OKR exists');
  if (row.kind === 'objective' || row.kind === 'addedKr' || row.kind === 'krOrder') {
    return { key, row, okrTitle: found.objective.title };
  }
  if (row.kind === 'deletedKr') {
    // Partial: only the ones still there are offered, {n} = their number (S3§12.7z).
    const active = new Set(found.krs.map((kr) => kr.id));
    return {
      key,
      row: { ...row, krIds: row.krIds.filter((krId) => active.has(krId)) },
      okrTitle: found.objective.title,
    };
  }
  if (row.kind === 'textEdit') {
    return {
      key,
      row,
      okrTitle: found.objective.title,
      krIndex: found.krs.findIndex((k) => k.id === row.krId) + 1,
    };
  }
  return { key, row, okrTitle: found.objective.title, period: found.objective.period };
}

/**
 * #110 channels: `app:report-draft` (the window's unsaved input, in memory), `app:draft-get`
 * (the draft this window left; gone / already-saved rows dropped from the file) and
 * `app:draft-settle` (rows restored, voided or discarded). In in-memory database mode
 * every reply is empty and nothing is kept.
 */
export function registerDraftHandlers(ipcMain: Pick<IpcMain, 'handle'>, deps: DraftHandlerDeps) {
  ipcMain.handle(
    IPC_CHANNELS.APP_REPORT_DRAFT,
    (event, payload: unknown): IpcResult<{ recorded: boolean }> => {
      const parsed = draftReportSchema.safeParse(payload);
      if (!parsed.success) return ipcFail('INVALID_REQUEST', 'Invalid draft report');
      const window = deps.windowOf((event as Sender).sender.id);
      if (window === null || !deps.drafts.enabled) return ipcOk({ recorded: false });
      deps.drafts.report(window, parsed.data.rows);
      return ipcOk({ recorded: true });
    },
  );

  ipcMain.handle(IPC_CHANNELS.APP_DRAFT_GET, (event): IpcResult<DraftGetReply> => {
    const window = deps.windowOf((event as Sender).sender.id);
    const empty = ipcOk<DraftGetReply>({ rows: [], deletedCount: 0 });
    if (window === null || !deps.drafts.enabled) return empty;
    try {
      const loaded = deps.drafts.load(window);
      if (loaded.kind !== 'ok') return empty;
      const { valid, deletedCount, voidedCount } = filterDraftRows(loaded.rows, (row) =>
        targetState(deps.store, row, loaded.rows),
      );
      if (deletedCount > 0 || voidedCount > 0) {
        Logger.info('[drafts] Rows dropped at launch', { window, deletedCount, voidedCount });
        const keep = new Set(valid.map(draftRowKey));
        deps.drafts.settle(window, {
          keys: loaded.rows.map(draftRowKey).filter((key) => !keep.has(key)),
        });
      }
      // S3§12.4: every row gone → no bar, the draft is cleared silently.
      if (valid.length === 0) return empty;
      // #116 (S3§12.9): wizard steps that cannot be put back are cut here and logged once in
      // the main process log file — the step, the reason and the format only, never user text.
      // #124: after the first fallback, persist the trimmed row so showing the bar, clicking
      // 「恢复」, and later restarts do not append another wizard-draft-fallback line.
      let fallbackLogged = false;
      const usable = valid.map((row) => {
        if (row.kind !== 'wizard') return row;
        const trimmed = trimWizardDraftRow(row);
        if (trimmed.damage) {
          deps.log?.warn('[drafts] wizard-draft-fallback', {
            step: trimmed.damage.step,
            reason: trimmed.damage.reason,
            format: row.format ?? null,
          });
          fallbackLogged = true;
        }
        return trimmed.row;
      });
      if (fallbackLogged) {
        deps.drafts.replace(window, usable);
      }
      return ipcOk({
        rows: sortDraftRows(usable.map((row) => resolve(deps.store, row))),
        deletedCount,
      });
    } catch (error) {
      Logger.error('[drafts] Could not read the draft', error);
      return empty;
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.APP_DRAFT_SETTLE,
    (event, payload: unknown): IpcResult<DraftSettleReply> => {
      const parsed = draftSettleSchema.safeParse(payload);
      if (!parsed.success || (!parsed.data.all && !parsed.data.keys)) {
        return ipcFail('INVALID_REQUEST', 'Invalid draft settle request');
      }
      const window = deps.windowOf((event as Sender).sender.id);
      if (window === null || !deps.drafts.enabled) return ipcOk({ remaining: 0 });
      try {
        const remaining = parsed.data.all
          ? deps.drafts.settle(window, { all: true })
          : deps.drafts.settle(window, { keys: parsed.data.keys ?? [] });
        return ipcOk({ remaining });
      } catch (error) {
        Logger.error('[drafts] Could not update the draft', error);
        return ipcFail('INTERNAL', 'Something went wrong');
      }
    },
  );
}
