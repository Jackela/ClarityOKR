import {
  IPC_CHANNELS,
  ipcFail,
  ipcOk,
  parseSetLlmKeyRequest,
  type IpcResult,
  type LlmKeySource,
  type LlmKeyStatus,
} from '@clarityokr/contracts';
import type { IpcMain } from 'electron';

import { Logger } from '../core/logger.js';
import type { LlmKeyStore } from '../config/llm-key-store.js';

export interface LlmKeyHandlerDeps {
  store: LlmKeyStore;
  /** Resolves once the store has loaded the saved key (after `app` is ready). */
  ready: Promise<void>;
  /** The `LLM_API_KEY` environment variable as the app sees it. */
  envKey: () => string | undefined;
  /** Called after the saved key changed, so the next LLM call reads the new one. */
  onChanged: () => void;
}

/** True when `LLM_API_KEY` is set to something other than whitespace; it then wins. */
export function hasEnvKey(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

async function status(deps: LlmKeyHandlerDeps): Promise<LlmKeyStatus> {
  const { stored, storedUnreadable } = deps.store.storedState();
  const source: LlmKeySource | null = hasEnvKey(deps.envKey()) ? 'env' : stored ? 'app' : null;
  // Exactly these four fields, built one by one: nothing else can leak into the reply.
  return {
    set: stored,
    source,
    decryptFailed: storedUnreadable,
    canStore: await deps.store.canEncrypt(),
  };
}

/**
 * #234 settings channels. Every reply is an `IpcResult<LlmKeyStatus>`; the key itself is never
 * returned, logged or put in an error message. Handlers never throw across IPC.
 */
export function registerLlmKeyHandlers(
  ipcMain: Pick<IpcMain, 'handle'>,
  deps: LlmKeyHandlerDeps,
): void {
  const guarded =
    (name: string, run: (payload: unknown) => Promise<IpcResult<LlmKeyStatus>>) =>
    async (_event: unknown, payload: unknown): Promise<IpcResult<LlmKeyStatus>> => {
      try {
        await deps.ready;
        return await run(payload);
      } catch (error) {
        // Only the error class: a message could, in theory, carry input.
        Logger.error(`[llm-key] ${name} failed:`, error instanceof Error ? error.name : 'unknown');
        return ipcFail('INTERNAL', 'The LLM key setting could not be changed');
      }
    };

  ipcMain.handle(
    IPC_CHANNELS.LLM_KEY_STATUS,
    guarded('status', async () => ipcOk(await status(deps))),
  );

  ipcMain.handle(
    IPC_CHANNELS.LLM_KEY_SET,
    guarded('set', async (payload) => {
      const parsed = parseSetLlmKeyRequest(payload);
      if (!parsed.ok) {
        return parsed;
      }
      const outcome = await deps.store.save(parsed.value.apiKey);
      if (outcome === 'encryption-unavailable') {
        return ipcFail(
          'ENCRYPTION_UNAVAILABLE',
          'This system cannot encrypt the key; it was not saved',
        );
      }
      if (outcome === 'stored-key-unreadable') {
        return ipcFail(
          'STORED_KEY_UNREADABLE',
          'The saved key cannot be read; clear it before saving a new one',
        );
      }
      deps.onChanged();
      Logger.info('[llm-key] A key was saved');
      return ipcOk(await status(deps));
    }),
  );

  ipcMain.handle(
    IPC_CHANNELS.LLM_KEY_CLEAR,
    guarded('clear', async () => {
      deps.store.clear();
      deps.onChanged();
      Logger.info('[llm-key] The saved key was removed');
      return ipcOk(await status(deps));
    }),
  );
}
