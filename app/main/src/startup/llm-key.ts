import path from 'node:path';

import type { IpcMain } from 'electron';

import {
  resetConfig,
  setStoredApiKeyProvider,
  setStoredApiKeyReady,
} from '../config/app-config.js';
import { llmKeyFile } from '../config/llm-key-file.js';
import { LlmKeyStore, type SafeStoragePort } from '../config/llm-key-store.js';
import { registerLlmKeyHandlers } from '../ipc/llm-key-handlers.js';

/** File name of the encrypted key inside `userData`. */
export const LLM_KEY_FILE = 'llm-key.bin';

export interface WireLlmKeyDeps {
  ipcMain: Pick<IpcMain, 'handle'>;
  safeStorage: SafeStoragePort;
  userDataDir: string;
  platform: NodeJS.Platform;
  /** `app.whenReady()`: safeStorage may only be used after it. */
  whenReady: () => Promise<unknown>;
  envKey?: () => string | undefined;
}

/**
 * #234: in-app LLM key. Loads the saved key once the app is ready, makes it the fallback for
 * `getConfig().llm.apiKey` (`LLM_API_KEY` still wins) and registers the settings channels.
 */
export function wireLlmKey(deps: WireLlmKeyDeps): { store: LlmKeyStore; ready: Promise<void> } {
  const store = new LlmKeyStore({
    safeStorage: deps.safeStorage,
    file: llmKeyFile(path.join(deps.userDataDir, LLM_KEY_FILE)),
    platform: deps.platform,
  });
  const ready = deps.whenReady().then(async () => {
    await store.load();
    resetConfig();
  });
  setStoredApiKeyProvider(() => store.getKey());
  setStoredApiKeyReady(ready);
  registerLlmKeyHandlers(deps.ipcMain, {
    store,
    ready,
    envKey: deps.envKey ?? (() => process.env.LLM_API_KEY),
    onChanged: resetConfig,
  });
  return { store, ready };
}
