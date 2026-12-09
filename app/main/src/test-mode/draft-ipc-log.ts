/**
 * E2E-only hook: log what the draft channels (#110) received and answered, so a test can wait
 * for "the reports reached the main process" or "this window was told there is no draft"
 * instead of sleeping. Wraps the already-registered listeners (no Electron internals). Loaded
 * only through the test-mode dynamic import.
 */
import { ipcMain } from 'electron';
import { IPC_CHANNELS, type DraftRow, type IpcResult } from '@clarityokr/contracts';

import { getDraftInvokeHandler } from '../drafts/draft-handlers.js';

export interface DraftIpcLog {
  /** Every report the main process recorded, oldest first. */
  reports: Array<{ senderId: number; rows: DraftRow[] }>;
  /** Every `app:draft-get` answer, oldest first: how many rows the window was given. */
  gets: Array<{ senderId: number; rows: number }>;
}

const log: DraftIpcLog = { reports: [], gets: [] };
let installed = false;

export function getDraftIpcLog(): DraftIpcLog {
  return structuredClone(log);
}

function senderOf(event: unknown): number {
  return (event as { sender: { id: number } }).sender.id;
}

function wrap(
  channel: string,
  after: (senderId: number, payload: unknown, reply: unknown) => void,
) {
  const original = getDraftInvokeHandler(channel);
  if (!original) {
    throw new Error(`${channel} is not registered`);
  }
  ipcMain.removeHandler(channel);
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    const reply: unknown = original(event, ...args);
    after(senderOf(event), args[0], reply);
    return reply;
  });
}

/** Wraps the draft listeners and publishes the log on `__clarityokrE2E`. */
export function installDraftIpcLogHook(): void {
  if (installed) {
    return;
  }
  wrap(IPC_CHANNELS.APP_REPORT_DRAFT, (senderId, payload, reply) => {
    const result = reply as IpcResult<{ recorded: boolean }>;
    if (result.ok && result.data.recorded) {
      log.reports.push({ senderId, rows: (payload as { rows: DraftRow[] }).rows });
    }
  });
  wrap(IPC_CHANNELS.APP_DRAFT_GET, (senderId, _payload, reply) => {
    const result = reply as IpcResult<{ rows: unknown[] }>;
    log.gets.push({ senderId, rows: result.ok ? result.data.rows.length : 0 });
  });
  installed = true;

  const existing =
    (globalThis as { __clarityokrE2E?: Record<string, unknown> }).__clarityokrE2E ?? {};
  (globalThis as { __clarityokrE2E?: Record<string, unknown> }).__clarityokrE2E = {
    ...existing,
    getDraftIpcLog,
  };
}
