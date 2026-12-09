import { jest } from '@jest/globals';
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IPC_CHANNELS, type IpcResult, type LlmKeyStatus } from '@clarityokr/contracts';

import {
  getConfig,
  resetConfig,
  setStoredApiKeyProvider,
} from '../../../app/main/src/config/app-config.js';
import { llmKeyFile } from '../../../app/main/src/config/llm-key-file.js';
import type { SafeStoragePort } from '../../../app/main/src/config/llm-key-store.js';
import { LLM_KEY_FILE, wireLlmKey } from '../../../app/main/src/startup/llm-key.js';

const KEY = 'sk-wired-0001';
type Handler = (event: unknown, payload?: unknown) => Promise<IpcResult<LlmKeyStatus>>;

const safeStorage: SafeStoragePort = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (text) => Buffer.from([...Buffer.from(text)].map((b) => b ^ 0x5a)),
  decryptStringAsync: async (blob) => ({
    result: Buffer.from([...blob].map((b) => b ^ 0x5a)).toString(),
    shouldReEncrypt: false,
  }),
};

describe('wireLlmKey + llmKeyFile (#234)', () => {
  const originalEnv = process.env;
  let dir: string;
  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.LLM_API_KEY;
    dir = mkdtempSync(path.join(tmpdir(), 'llm-key-'));
    resetConfig();
  });
  afterEach(() => {
    process.env = originalEnv;
    setStoredApiKeyProvider(() => null);
    rmSync(dir, { recursive: true, force: true });
  });

  function wire() {
    const handlers = new Map<string, Handler>();
    const wired = wireLlmKey({
      ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) } as never,
      safeStorage,
      userDataDir: dir,
      platform: 'darwin',
      whenReady: () => Promise.resolve(),
    });
    return { ...wired, call: (c: string, p?: unknown) => handlers.get(c)!({}, p) };
  }

  it('saved key feeds getConfig; LLM_API_KEY still wins; clear removes it', async () => {
    const { call, ready } = wire();
    await ready;
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);

    await call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY });
    const file = path.join(dir, LLM_KEY_FILE);
    expect(readFileSync(file).toString()).not.toContain(KEY);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(getConfig().llm.apiKey).toBe(KEY);

    process.env.LLM_API_KEY = 'sk-env';
    resetConfig();
    expect(getConfig().llm.apiKey).toBe('sk-env');
    delete process.env.LLM_API_KEY;

    await call(IPC_CHANNELS.LLM_KEY_CLEAR);
    expect(existsSync(file)).toBe(false);
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);
  });

  it('a key saved in an earlier run is loaded at startup (after restart)', async () => {
    writeFileSync(path.join(dir, LLM_KEY_FILE), await safeStorage.encryptStringAsync(KEY));
    const { ready, call } = wire();
    await ready;
    expect(getConfig().llm.apiKey).toBe(KEY);
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { source: 'stored', stored: true },
    });
  });

  it('llmKeyFile: read null when absent, atomic write, remove is idempotent', () => {
    const file = path.join(dir, 'k.bin');
    const port = llmKeyFile(file);
    expect(port.read()).toBeNull();
    port.write(Buffer.from('abc'));
    expect(port.read()?.toString()).toBe('abc');
    expect(existsSync(`${file}.tmp`)).toBe(false);
    port.remove();
    port.remove();
    expect(port.read()).toBeNull();
  });

  it('uses process.env.LLM_API_KEY for status by default', async () => {
    process.env.LLM_API_KEY = 'sk-env-status';
    const { call } = wire();
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { source: 'env', configured: true },
    });
    jest.restoreAllMocks();
  });
});
