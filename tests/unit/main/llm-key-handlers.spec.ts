import { jest } from '@jest/globals';
import { IPC_CHANNELS, type IpcResult, type LlmKeyStatus } from '@clarityokr/contracts';

import {
  LlmKeyStore,
  type KeyFilePort,
  type SafeStoragePort,
} from '../../../app/main/src/config/llm-key-store.js';
import { Logger } from '../../../app/main/src/core/logger.js';
import { hasEnvKey, registerLlmKeyHandlers } from '../../../app/main/src/ipc/llm-key-handlers.js';

const KEY = 'sk-handler-secret-42';
type Handler = (event: unknown, payload?: unknown) => Promise<IpcResult<LlmKeyStatus>>;

function setup(
  options: { canEncrypt?: boolean; env?: string; initial?: string; corrupt?: boolean } = {},
) {
  const safeStorage: SafeStoragePort = {
    isAsyncEncryptionAvailable: async () => options.canEncrypt ?? true,
    encryptStringAsync: async (text) => Buffer.from(`enc:${text}`),
    decryptStringAsync: async (blob) => {
      if (!blob.toString().startsWith('enc:')) throw new Error('cannot decrypt');
      return { result: blob.toString().slice(4), shouldReEncrypt: false };
    },
  };
  let data: Buffer | null = options.corrupt
    ? Buffer.from('corrupted-bytes')
    : options.initial
      ? Buffer.from(`enc:${options.initial}`)
      : null;
  const file: KeyFilePort = {
    read: () => data,
    write: (next) => {
      data = next;
    },
    remove: () => {
      data = null;
    },
  };
  const store = new LlmKeyStore({ safeStorage, file, platform: 'darwin' });
  const handlers = new Map<string, Handler>();
  const onChanged = jest.fn();
  let env = options.env;
  registerLlmKeyHandlers(
    { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as never,
    {
      store,
      ready: store.load(),
      envKey: () => env,
      onChanged,
    },
  );
  const call = (channel: string, payload?: unknown) => handlers.get(channel)!({}, payload);
  return {
    store,
    onChanged,
    call,
    file: () => data,
    setEnv: (value: string | undefined) => {
      env = value;
    },
  };
}

describe('LLM key IPC handlers (#234)', () => {
  let logs: string[];
  beforeEach(() => {
    logs = [];
    for (const level of ['info', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(Logger, level).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      });
    }
  });
  afterEach(() => {
    jest.restoreAllMocks();
    expect(logs.join('\n')).not.toContain(KEY);
  });

  it('registers exactly the three settings channels', () => {
    const channels: string[] = [];
    registerLlmKeyHandlers({ handle: (c: string) => channels.push(c) } as never, {
      store: {} as LlmKeyStore,
      ready: Promise.resolve(),
      envKey: () => undefined,
      onChanged: () => undefined,
    });
    expect(channels).toEqual([
      IPC_CHANNELS.LLM_KEY_STATUS,
      IPC_CHANNELS.LLM_KEY_SET,
      IPC_CHANNELS.LLM_KEY_CLEAR,
    ]);
  });

  it('status: nothing configured', async () => {
    const { call } = setup();
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS, { anything: true })).resolves.toEqual({
      ok: true,
      data: { set: false, source: null, decryptFailed: false, canStore: true },
    });
  });

  it('set: saves, notifies, and replies with status only (never the key)', async () => {
    const { call, onChanged, file } = setup();
    const reply = await call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: `  ${KEY}\n` });
    expect(reply).toEqual({
      ok: true,
      data: { set: true, source: 'app', decryptFailed: false, canStore: true },
    });
    expect(JSON.stringify(reply)).not.toContain(KEY);
    expect(file()?.toString()).toBe(`enc:${KEY}`);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('the environment variable wins over a saved key', async () => {
    const { call, setEnv } = setup({ initial: KEY, env: 'sk-from-env' });
    const status = await call(IPC_CHANNELS.LLM_KEY_STATUS);
    expect(status).toMatchObject({
      ok: true,
      data: { set: true, source: 'env' },
    });
    setEnv('   ');
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { set: true, source: 'app' },
    });
  });

  it('set: refuses when the OS cannot encrypt, writes nothing', async () => {
    const { call, onChanged, file } = setup({ canEncrypt: false });
    await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
      ok: false,
      error: { code: 'ENCRYPTION_UNAVAILABLE' },
    });
    expect(file()).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { canStore: false, set: false, source: null },
    });
  });

  it.each([
    [undefined, 'wrong_type'],
    ['sk-raw-string', 'wrong_type'],
    [{}, 'missing'],
    [{ apiKey: 42 }, 'wrong_type'],
    [{ apiKey: '   ' }, 'empty'],
    [{ apiKey: 'a b' }, 'invalid_value'],
    [{ apiKey: 'x'.repeat(513) }, 'too_long'],
    [{ apiKey: KEY, extra: 1 }, 'unknown_field'],
  ])('set: rejects %p with %s and saves nothing', async (payload, reason) => {
    const { call, file } = setup();
    const reply = await call(IPC_CHANNELS.LLM_KEY_SET, payload);
    expect(reply).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST', reason } });
    expect(JSON.stringify(reply)).not.toContain(KEY);
    expect(file()).toBeNull();
  });

  it('clear: removes the saved key', async () => {
    const { call, onChanged, file } = setup({ initial: KEY });
    const reply = await call(IPC_CHANNELS.LLM_KEY_CLEAR);
    expect(reply).toMatchObject({ ok: true, data: { set: false, source: null } });
    expect(file()).toBeNull();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('never throws across IPC: an unexpected failure is a generic INTERNAL error', async () => {
    const { call, store } = setup();
    jest.spyOn(store, 'save').mockRejectedValue(new Error(`boom ${KEY}`));
    const reply = await call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY });
    expect(reply).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'The LLM key setting could not be changed' },
    });
    jest.spyOn(store, 'clear').mockImplementation(() => {
      throw 'not an Error';
    });
    await expect(call(IPC_CHANNELS.LLM_KEY_CLEAR)).resolves.toMatchObject({
      error: { code: 'INTERNAL' },
    });
  });

  it('status has exactly the four fields, whatever the state', async () => {
    const states = [
      setup(),
      setup({ initial: KEY }),
      setup({ initial: KEY, env: 'sk-from-env' }),
      setup({ corrupt: true }),
      setup({ corrupt: true, env: 'sk-from-env' }),
      setup({ canEncrypt: false }),
    ];
    for (const { call } of states) {
      const reply = await call(IPC_CHANNELS.LLM_KEY_STATUS);
      expect(reply.ok && Object.keys(reply.data).sort()).toEqual([
        'canStore',
        'decryptFailed',
        'set',
        'source',
      ]);
    }
  });

  it('E: a saved key that cannot be read → decryptFailed, no key in use, nothing thrown', async () => {
    const { call } = setup({ corrupt: true });
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toEqual({
      ok: true,
      data: { set: false, source: null, decryptFailed: true, canStore: true },
    });
  });

  it('C+E: the env var wins and is reported; the unreadable saved key is still reported', async () => {
    const { call } = setup({ corrupt: true, env: 'sk-from-env' });
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toEqual({
      ok: true,
      data: { set: false, source: 'env', decryptFailed: true, canStore: true },
    });
  });

  it('E and C+E: a direct IPC save is rejected and the file stays byte-identical', async () => {
    for (const env of [undefined, 'sk-from-env']) {
      const { call, file, onChanged } = setup({ corrupt: true, env });
      const before = Buffer.from(file()!);
      await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
        ok: false,
        error: { code: 'STORED_KEY_UNREADABLE' },
      });
      expect(file()!.equals(before)).toBe(true);
      expect(onChanged).not.toHaveBeenCalled();
    }
  });

  it('E: 清除 deletes the file, then saving works and the status is B', async () => {
    const { call, file } = setup({ corrupt: true });
    await expect(call(IPC_CHANNELS.LLM_KEY_CLEAR)).resolves.toEqual({
      ok: true,
      data: { set: false, source: null, decryptFailed: false, canStore: true },
    });
    expect(file()).toBeNull();
    await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
      ok: true,
      data: { set: true, source: 'app', decryptFailed: false },
    });
  });

  it('C+E: 清除 returns to plain C (env still in use) and saving works again', async () => {
    const { call } = setup({ corrupt: true, env: 'sk-from-env' });
    await expect(call(IPC_CHANNELS.LLM_KEY_CLEAR)).resolves.toMatchObject({
      data: { set: false, source: 'env', decryptFailed: false },
    });
    await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
      data: { set: true, source: 'env', decryptFailed: false },
    });
  });

  it('D: encryption unavailable with a saved file → decryptFailed, clear still works, save rejected with ENCRYPTION_UNAVAILABLE', async () => {
    const { call, file } = setup({ canEncrypt: false, initial: KEY });
    await expect(call(IPC_CHANNELS.LLM_KEY_STATUS)).resolves.toMatchObject({
      data: { canStore: false, decryptFailed: true },
    });
    const before = Buffer.from(file()!);
    await expect(call(IPC_CHANNELS.LLM_KEY_SET, { apiKey: KEY })).resolves.toMatchObject({
      error: { code: 'ENCRYPTION_UNAVAILABLE' },
    });
    expect(file()!.equals(before)).toBe(true);
    await call(IPC_CHANNELS.LLM_KEY_CLEAR);
    expect(file()).toBeNull();
  });

  it('hasEnvKey treats unset and blank as absent', () => {
    expect(hasEnvKey(undefined)).toBe(false);
    expect(hasEnvKey('')).toBe(false);
    expect(hasEnvKey(' \t')).toBe(false);
    expect(hasEnvKey('sk')).toBe(true);
  });
});
