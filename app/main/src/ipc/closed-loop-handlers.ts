import {
  IPC_CHANNELS,
  ValidationError,
  ipcFail,
  ipcOk,
  parseExportRequest,
  parseImportCommitRequest,
  parseImportTokenRequest,
  parseKrIdRequest,
  parseOkrIdRequest,
  parseReplaceProgressRequest,
  parseRegenerateKrsRequest,
  parseRevealRequest,
  parseSaveReviewRequest,
  parseSetPeriodRequest,
  parseSetProgressRequest,
  type BackupReply,
  type ProgressHistoryReply,
  type ImportReply,
  type IpcFailure,
  type IpcResult,
  type KeyResultRecord,
  type KrProgressInfo,
  type CopyReply,
  type OkrDetail,
  type OkrListReply,
  type Parsed,
  type PinReply,
  type ProgressChangeReply,
  type RegenerateKrsReply,
  type RegenerateKrsRequest,
  type ReviewReply,
  type SetPeriodReply,
} from '@clarityokr/contracts';
import type { Clipboard, IpcMain } from 'electron';

import { Logger } from '../core/logger.js';
import type { ExportService } from '../export/export-service.js';
import type { ImportService } from '../import/import-service.js';
import type { OkrStore } from '../persistence/okr-store/okr-store.js';

export interface ClosedLoopHandlerDeps {
  store: OkrStore;
  exportService: ExportService;
  /** #49; optional so older test harnesses keep working. */
  importService?: ImportService;
  /** The system clipboard (injected so tests never touch it). */
  clipboard: Pick<Clipboard, 'writeText'>;
  /** §3.7 regeneration (absent in tests that do not need it). */
  regenerate?: (request: RegenerateKrsRequest) => Promise<IpcResult<RegenerateKrsReply>>;
}

const NOT_FOUND_OKR = 'The OKR does not exist';
const NOT_FOUND_KR = 'The key result does not exist';

function notFound(message: string): IpcResult<never> {
  return ipcFail('NOT_FOUND', message);
}

function progressInfo(store: OkrStore, krId: string): KrProgressInfo {
  const summary = store.getProgressSummary(krId);
  return { latest: summary.latest, before: summary.before, canRevert: summary.canRevert };
}

/** Reads one OKR with everything the sticky note and the review tab need. */
export function readOkrDetail(store: OkrStore, okrId: string): OkrDetail | null {
  const objective = store.getObjective(okrId);
  if (!objective) {
    return null;
  }
  const progress: Record<string, KrProgressInfo> = {};
  for (const kr of objective.keyResults) {
    progress[kr.id] = progressInfo(store, kr.id);
  }
  return { objective, progress, review: store.getReview(okrId) };
}

function progressReply(
  store: OkrStore,
  kr: KeyResultRecord,
  changed: boolean,
): ProgressChangeReply {
  const objective = store.getObjective(kr.objectiveId);
  return {
    changed,
    keyResult: kr,
    overallProgress: objective ? objective.overallProgress : null,
    progress: progressInfo(store, kr.id),
  };
}

/** Looks up a key result that may still be edited. */
function editableKeyResult(store: OkrStore, krId: string): KeyResultRecord | IpcResult<never> {
  const kr = store.findKeyResult(krId);
  if (!kr) {
    return notFound(NOT_FOUND_KR);
  }
  if (kr.removedAt !== null) {
    return ipcFail('KEY_RESULT_REMOVED', 'The key result was removed and cannot be edited');
  }
  return kr;
}

function isFailure(value: unknown): value is IpcResult<never> {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
}

/** Why the latest entry cannot be reverted, or null when it can. */
function revertBlocker(store: OkrStore, krId: string): IpcResult<never> | null {
  const summary = store.getProgressSummary(krId);
  if (summary.latest === null) {
    return ipcFail('NOTHING_TO_REVERT', 'The key result has no progress entry to revert');
  }
  if (!summary.canRevert) {
    return ipcFail('LATEST_IS_REVERT', 'The latest entry is a revert and cannot be reverted again');
  }
  return null;
}

/**
 * Registers the closed-loop channels. Every handler validates its payload first, never
 * throws across IPC, and answers with `IpcResult`. Errors carry a code (and for validation
 * the field and reason) but never a filesystem path or a raw error message.
 */
const closedLoopInvokeHandlers = new Map<
  string,
  (event: unknown, payload: unknown) => Promise<unknown>
>();

/** The listener last registered for a closed-loop channel (for test-mode wrapping). */
export function getClosedLoopInvokeHandler(
  channel: string,
): ((event: unknown, payload: unknown) => Promise<unknown>) | undefined {
  return closedLoopInvokeHandlers.get(channel);
}

/** Registers one validated closed-loop channel (see the contract above). */
type RegisterChannel = <Req, Res>(
  channel: string,
  parse: (payload: unknown) => Parsed<Req>,
  run: (request: Req) => IpcResult<Res> | Promise<IpcResult<Res>>,
) => void;

function channelRegistrar(ipcMain: Pick<IpcMain, 'handle'>): RegisterChannel {
  return function register<Req, Res>(
    channel: string,
    parse: (payload: unknown) => Parsed<Req>,
    run: (request: Req) => IpcResult<Res> | Promise<IpcResult<Res>>,
  ): void {
    const listener = async (_event: unknown, payload: unknown): Promise<unknown> => {
      const parsed = parse(payload);
      if (!parsed.ok) {
        return parsed;
      }
      try {
        return await run(parsed.value);
      } catch (error) {
        if (error instanceof ValidationError) {
          return ipcFail('INVALID_REQUEST', 'The request was rejected', {
            field: 'request',
            reason: 'invalid_value',
          });
        }
        Logger.error(`[ipc] ${channel} failed`, error);
        return ipcFail('INTERNAL', 'Something went wrong');
      }
    };
    closedLoopInvokeHandlers.set(channel, listener);
    ipcMain.handle(channel, listener);
  };
}

/** The OKR list, §3.7 regeneration (when wired), open, pin and period. */
function registerOkrChannels(
  register: RegisterChannel,
  store: OkrStore,
  regenerate: ClosedLoopHandlerDeps['regenerate'],
): void {
  // The list ignores whatever the renderer sends.
  register<void, OkrListReply>(
    IPC_CHANNELS.OKR_LIST,
    () => ({ ok: true, value: undefined }),
    () => ipcOk({ items: store.listObjectiveSummaries() }),
  );

  if (regenerate) {
    register(IPC_CHANNELS.OKR_REGENERATE_KRS, parseRegenerateKrsRequest, (request) =>
      regenerate(request),
    );
  }

  register(IPC_CHANNELS.OKR_OPEN, parseOkrIdRequest, ({ okrId }) => {
    const detail = readOkrDetail(store, okrId);
    return detail ? ipcOk(detail) : notFound(NOT_FOUND_OKR);
  });

  register(IPC_CHANNELS.OKR_PIN, parseOkrIdRequest, ({ okrId }): IpcResult<PinReply> => {
    if (!store.getObjective(okrId)) {
      return notFound(NOT_FOUND_OKR);
    }
    store.pinObjective(okrId);
    return ipcOk({ okrId, pinned: true });
  });

  register(
    IPC_CHANNELS.OKR_SET_PERIOD,
    parseSetPeriodRequest,
    ({ okrId, period }): IpcResult<SetPeriodReply> => {
      if (!store.getObjective(okrId)) {
        return notFound(NOT_FOUND_OKR);
      }
      store.setPeriod(okrId, period);
      const updated = store.getObjective(okrId);
      return ipcOk({ okrId, period, updatedAt: updated ? updated.updatedAt : '' });
    },
  );
}

/** Key-result progress: set, revert, history and replace. */
function registerProgressChannels(register: RegisterChannel, store: OkrStore): void {
  register(
    IPC_CHANNELS.KR_SET_PROGRESS,
    parseSetProgressRequest,
    (request): IpcResult<ProgressChangeReply> => {
      const kr = editableKeyResult(store, request.krId);
      if (isFailure(kr)) return kr;
      const value = request.value === undefined ? kr.progress : request.value;
      if (value === kr.progress && request.status === kr.status) {
        return ipcOk(progressReply(store, kr, false));
      }
      const updated = store.setProgress(kr.id, { value, status: request.status });
      return ipcOk(progressReply(store, updated, true));
    },
  );

  register(
    IPC_CHANNELS.KR_REVERT_PROGRESS,
    parseKrIdRequest,
    ({ krId }): IpcResult<ProgressChangeReply> => {
      const kr = editableKeyResult(store, krId);
      if (isFailure(kr)) return kr;
      const blocked = revertBlocker(store, krId);
      if (blocked) return blocked;
      const updated = store.revertLastProgress(krId);
      return ipcOk(progressReply(store, updated, true));
    },
  );

  // #53: read-only, so removed key results are allowed and nothing is locked during regeneration.
  register(
    IPC_CHANNELS.KR_PROGRESS_HISTORY,
    parseKrIdRequest,
    ({ krId }): IpcResult<ProgressHistoryReply> => {
      const kr = store.findKeyResult(krId);
      if (!kr) return notFound(NOT_FOUND_KR);
      return ipcOk({ krId, entries: store.listProgressEntries(krId) });
    },
  );

  register(
    IPC_CHANNELS.KR_REPLACE_PROGRESS,
    parseReplaceProgressRequest,
    (request): IpcResult<ProgressChangeReply> => {
      const kr = editableKeyResult(store, request.krId);
      if (isFailure(kr)) return kr;
      const blocked = revertBlocker(store, kr.id);
      if (blocked) return blocked;
      const status = request.status ?? kr.status;
      // Same value (and status) as now: write nothing.
      if (request.value === kr.progress && status === kr.status) {
        return ipcOk(progressReply(store, kr, false));
      }
      const updated = store.replaceLastProgress(kr.id, { value: request.value, status });
      return ipcOk(progressReply(store, updated, true));
    },
  );
}

/** The review tab: read and save. */
function registerReviewChannels(register: RegisterChannel, store: OkrStore): void {
  register(IPC_CHANNELS.REVIEW_GET, parseOkrIdRequest, ({ okrId }): IpcResult<ReviewReply> => {
    if (!store.getObjective(okrId)) {
      return notFound(NOT_FOUND_OKR);
    }
    return ipcOk({ review: store.getReview(okrId) });
  });

  register(
    IPC_CHANNELS.REVIEW_SAVE,
    parseSaveReviewRequest,
    ({ okrId, wentWell, fellShort, nextSteps }): IpcResult<ReviewReply> => {
      if (!store.getObjective(okrId)) {
        return notFound(NOT_FOUND_OKR);
      }
      const review = store.saveReview(okrId, { wentWell, fellShort, nextSteps });
      return ipcOk({ review });
    },
  );
}

/** Export to a file, the backup, and 「复制为 Markdown」. */
function registerExportChannels(
  register: RegisterChannel,
  exportService: ExportService,
  clipboard: ClosedLoopHandlerDeps['clipboard'],
): void {
  register(IPC_CHANNELS.EXPORT_SAVE, parseExportRequest, async ({ okrId, format }) => {
    const outcome = await exportService.export(okrId, format);
    return outcome ? ipcOk(outcome) : notFound(NOT_FOUND_OKR);
  });

  register<void, BackupReply>(
    IPC_CHANNELS.EXPORT_BACKUP,
    () => ({ ok: true, value: undefined }),
    async () => ipcOk(await exportService.exportBackup()),
  );

  // 「复制为 Markdown」: the same text as the .md file, read from the store (no path, no dialog).
  register(IPC_CHANNELS.CLIPBOARD_EXPORT, parseOkrIdRequest, ({ okrId }): IpcResult<CopyReply> => {
    const markdown = exportService.renderMarkdownFor(okrId);
    if (markdown === null) {
      return notFound(NOT_FOUND_OKR);
    }
    clipboard.writeText(markdown);
    return ipcOk({ copied: true });
  });
}

/** #49 import: pick, commit, retry and discard. */
function registerImportChannels(register: RegisterChannel, importService: ImportService): void {
  const expired = (): IpcFailure => ipcFail('NOT_FOUND', 'The import token is unknown or expired');
  register<void, ImportReply>(
    IPC_CHANNELS.IMPORT_PICK,
    () => ({ ok: true, value: undefined }),
    async () => ipcOk(await importService.pick()),
  );
  register(
    IPC_CHANNELS.IMPORT_COMMIT,
    parseImportCommitRequest,
    async ({ token, onConflict, choices }) => {
      const reply = await importService.commit(token, onConflict, choices);
      return reply ? ipcOk(reply) : expired();
    },
  );
  register(IPC_CHANNELS.IMPORT_RETRY, parseImportTokenRequest, async ({ token }) => {
    const reply = await importService.retry(token);
    return reply ? ipcOk(reply) : expired();
  });
  register(IPC_CHANNELS.IMPORT_DISCARD, parseImportTokenRequest, ({ token }) =>
    ipcOk({ discarded: importService.discard(token) }),
  );
}

/** Reveal the file that was just exported. */
function registerRevealChannel(register: RegisterChannel, exportService: ExportService): void {
  register(IPC_CHANNELS.EXPORT_REVEAL, parseRevealRequest, ({ path }) => {
    if (!exportService.reveal(path)) {
      return ipcFail('PATH_NOT_ALLOWED', 'Only the file that was just exported can be revealed');
    }
    return ipcOk({ revealed: true as const });
  });
}

export function registerClosedLoopHandlers(
  ipcMain: Pick<IpcMain, 'handle'>,
  deps: ClosedLoopHandlerDeps,
): void {
  const { store, exportService, clipboard } = deps;
  const register = channelRegistrar(ipcMain);
  // Same channels in the same order as before the split.
  registerOkrChannels(register, store, deps.regenerate);
  registerProgressChannels(register, store);
  registerReviewChannels(register, store);
  registerExportChannels(register, exportService, clipboard);
  if (deps.importService) {
    registerImportChannels(register, deps.importService);
  }
  registerRevealChannel(register, exportService);
}
