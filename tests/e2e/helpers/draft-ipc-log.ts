import type { ElectronApplication } from '@playwright/test';

/** What the main process's draft channels saw (test-mode hook `getDraftIpcLog`, #110). */
export interface DraftIpcLog {
  reports: Array<{ senderId: number; rows: Array<{ kind: string; steps?: unknown[] }> }>;
  gets: Array<{ senderId: number; rows: number }>;
}

export async function draftIpcLog(app: ElectronApplication): Promise<DraftIpcLog> {
  return app.evaluate(() => {
    const hook = (globalThis as { __clarityokrE2E?: { getDraftIpcLog?: () => DraftIpcLog } })
      .__clarityokrE2E;
    return hook?.getDraftIpcLog?.() ?? { reports: [], gets: [] };
  });
}

/** The rows each window reported last (one list per window), as sorted row kinds. */
export async function latestDraftKinds(app: ElectronApplication): Promise<string[][]> {
  const latest = new Map<number, string[]>();
  for (const report of (await draftIpcLog(app)).reports) {
    latest.set(report.senderId, report.rows.map((row) => row.kind).sort());
  }
  return [...latest.values()].filter((kinds) => kinds.length > 0).sort();
}

/** `webContents.id` of the sticky note window (the always-on-top one). */
export async function stickySenderId(app: ElectronApplication): Promise<number | null> {
  return app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.isAlwaysOnTop())?.webContents.id ?? null,
  );
}
