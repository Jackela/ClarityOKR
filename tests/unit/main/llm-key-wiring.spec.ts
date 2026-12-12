import { jest } from '@jest/globals';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IPC_CHANNELS, type IpcResult, type LlmKeyStatus } from '@clarityokr/contracts';

import {
  getConfig,
  resetConfig,
  setStoredApiKeyProvider,
  setStoredApiKeyReady,
  whenStoredApiKeyReady,
} from '../../../app/main/src/config/app-config.js';
import { llmKeyFile } from '../../../app/main/src/config/llm-key-file.js';
import type { SafeStoragePort } from '../../../app/main/src/config/llm-key-store.js';
import { LLM_KEY_FILE, wireLlmKey } from '../../../app/main/src/startup/llm-key.js';

const KEY = 'sk-wired-0001';
type Handler = (event: unknown, payload?: unknown) => Promise<IpcResult<LlmKeyStatus>>;

const safeStorage: SafeStoragePort = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (text) =>
    Buffer.concat([Buffer.from([0xa5]), Buffer.from([...Buffer.from(text)].map((b) => b ^ 0x5a))]),
  decryptStringAsync: async (blob) => {
    if (blob[0] !== 0xa5) throw new Error('not ciphertext');
    return {
      result: Buffer.from([...blob.subarray(1)].map((b) => b ^ 0x5a)).toString(),
      shouldReEncrypt: false,
    };
  },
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
    setStoredApiKeyReady(Promise.resolve());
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

  it('LLM requests wait for a saved key that is still being decrypted at startup', async () => {
    writeFileSync(path.join(dir, LLM_KEY_FILE), await safeStorage.encryptStringAsync(KEY));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow: SafeStoragePort = {
      ...safeStorage,
      decryptStringAsync: async (blob) => {
        await gate;
        return safeStorage.decryptStringAsync(blob);
      },
    };
    wireLlmKey({
      ipcMain: { handle: () => undefined } as never,
      safeStorage: slow,
      userDataDir: dir,
      platform: 'darwin',
      whenReady: () => Promise.resolve(),
    });
    let loaded = false;
    const waiting = whenStoredApiKeyReady().then(() => {
      loaded = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loaded).toBe(false);
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);
    release();
    await waiting;
    expect(getConfig().llm.apiKey).toBe(KEY);
  });

  it('a failed startup load still settles the wait (the request then reports 缺 key)', async () => {
    setStoredApiKeyReady(Promise.reject(new Error('boom')));
    await expect(whenStoredApiKeyReady()).resolves.toBeUndefined();
  });

  it('a key saved in an earlier run is loaded at startup (after restart)', async () => {
    writeFileSync(path.join(dir, LLM_KEY_FILE), await safeStorage.encryptStringAsync(KEY));
    const { ready, call } = wire();
    await ready;
    expect(getConfig().llm.apiKey).toBe(KEY);
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: true, source: 'app', decryptFailed: false },
    });
  });

  it('restart after 清除: the file is gone, the state is 缺 key; with the env var, C stays', async () => {
    const first = wire();
    await first.ready;
    await first.call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY });
    await first.call(IPC_CHANNELS.LLM_KEY_CLEAR);
    expect(existsSync(path.join(dir, LLM_KEY_FILE))).toBe(false);
    // "restart": a new wiring over the same userData
    const second = wire();
    await second.ready;
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);
    await expect(second.call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: false, source: null, decryptFailed: false },
    });
    process.env.LLM_API_KEY = 'sk-env';
    resetConfig();
    await expect(second.call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: false, source: 'env' },
    });
    expect(getConfig().llm.apiKey).toBe('sk-env');
  });

  it('E at startup: a corrupt file → 缺 key, no crash, the file is kept; 清除 deletes it', async () => {
    const file = path.join(dir, LLM_KEY_FILE);
    writeFileSync(file, Buffer.from('this is not ciphertext'));
    const { ready, call } = wire();
    await ready;
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: false, source: null, decryptFailed: true },
    });
    expect(readFileSync(file).toString()).toBe('this is not ciphertext');
    await call(IPC_CHANNELS.LLM_KEY_CLEAR);
    expect(existsSync(file)).toBe(false);
  });

  it('C+E: corrupt file + env var → the env key is used, no 缺 key; removing the env var gives 缺 key', async () => {
    const file = path.join(dir, LLM_KEY_FILE);
    writeFileSync(file, Buffer.from('this is not ciphertext'));
    process.env.LLM_API_KEY = 'sk-env-wins';
    resetConfig();
    const { ready, call } = wire();
    await ready;
    expect(getConfig().llm.apiKey).toBe('sk-env-wins');
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: false, source: 'env', decryptFailed: true },
    });
    // a direct save is rejected and the file stays byte-identical
    const before = readFileSync(file);
    await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
      error: { code: 'STORED_KEY_UNREADABLE' },
    });
    expect(readFileSync(file).equals(before)).toBe(true);
    // the env var goes away, nothing cleared, "restart" → 缺 key (E)
    delete process.env.LLM_API_KEY;
    resetConfig();
    const again = wire();
    await again.ready;
    expect(() => getConfig()).toThrow(/llm.apiKey: Required/);
    await expect(again.call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { source: null, decryptFailed: true },
    });
  });

  it('the old ~/.clarityokr/llm-config.enc is never read or modified (new file name, new location)', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'okr-home-'));
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    try {
      const old = path.join(home, '.clarityokr', 'llm-config.enc');
      mkdirSync(path.dirname(old), { recursive: true });
      writeFileSync(old, Buffer.from('legacy-bytes'));
      utimesSync(old, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
      const before = { bytes: readFileSync(old), mtime: statSync(old).mtimeMs };
      const { ready, call } = wire();
      await ready;
      // never read: nothing is loaded from it
      await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
        data: { set: false, source: null, decryptFailed: false },
      });
      await call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY });
      await call(IPC_CHANNELS.LLM_KEY_CLEAR);
      expect(LLM_KEY_FILE).not.toBe('llm-config.enc');
      expect(readFileSync(old).equals(before.bytes)).toBe(true);
      expect(statSync(old).mtimeMs).toBe(before.mtime);
      expect(readdirSync(dir)).not.toContain('llm-config.enc');
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(home, { recursive: true, force: true });
    }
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
      data: { set: false, source: 'env', decryptFailed: false },
    });
    jest.restoreAllMocks();
  });
});
