import { jest } from '@jest/globals';

import {
  LlmKeyStore,
  type KeyFilePort,
  type SafeStoragePort,
} from '../../../app/main/src/config/llm-key-store.js';
import { Logger } from '../../../app/main/src/core/logger.js';

const KEY = 'sk-test-0123456789';

/** Reversible fake "encryption" so a test can see what was written without an OS keyring. */
function fakeSafeStorage(overrides: Partial<SafeStoragePort> = {}): SafeStoragePort {
  return {
    isAsyncEncryptionAvailable: jest.fn(async () => true),
    encryptStringAsync: jest.fn(async (text: string) => Buffer.from(`enc:${text}`)),
    decryptStringAsync: jest.fn(async (blob: Buffer) => {
      const text = blob.toString();
      if (!text.startsWith('enc:')) throw new Error('bad blob');
      return { result: text.slice(4), shouldReEncrypt: false };
    }),
    ...overrides,
  };
}

function memoryFile(initial: Buffer | null = null): KeyFilePort & { data: Buffer | null } {
  const file = {
    data: initial,
    read: jest.fn(() => file.data),
    write: jest.fn((data: Buffer) => {
      file.data = data;
    }),
    remove: jest.fn(() => {
      file.data = null;
    }),
  };
  return file;
}

describe('LlmKeyStore (#234)', () => {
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
    // The key must never reach a log line, whatever the path.
    expect(logs.join('\n')).not.toContain(KEY);
  });

  it('saves encrypted (never the plain key) and keeps it in memory', async () => {
    const file = memoryFile();
    const store = new LlmKeyStore({ safeStorage: fakeSafeStorage(), file, platform: 'darwin' });
    await expect(store.save(KEY)).resolves.toBe('saved');
    expect(file.data?.toString()).toBe(`enc:${KEY}`);
    expect(store.getKey()).toBe(KEY);
    expect(store.storedState()).toEqual({ stored: true, storedUnreadable: false });
  });

  it('replaces a saved key', async () => {
    const file = memoryFile(Buffer.from('enc:old-key'));
    const store = new LlmKeyStore({ safeStorage: fakeSafeStorage(), file, platform: 'win32' });
    await store.load();
    expect(store.getKey()).toBe('old-key');
    await store.save(KEY);
    expect(store.getKey()).toBe(KEY);
    expect(file.data?.toString()).toBe(`enc:${KEY}`);
  });

  it('loads nothing when no file exists', async () => {
    const store = new LlmKeyStore({
      safeStorage: fakeSafeStorage(),
      file: memoryFile(),
      platform: 'darwin',
    });
    await store.load();
    expect(store.getKey()).toBeNull();
    expect(store.storedState()).toEqual({ stored: false, storedUnreadable: false });
  });

  it('clears the file and the key in memory', async () => {
    const file = memoryFile(Buffer.from(`enc:${KEY}`));
    const store = new LlmKeyStore({ safeStorage: fakeSafeStorage(), file, platform: 'darwin' });
    await store.load();
    store.clear();
    expect(file.remove).toHaveBeenCalledTimes(1);
    expect(file.data).toBeNull();
    expect(store.getKey()).toBeNull();
    expect(store.storedState()).toEqual({ stored: false, storedUnreadable: false });
  });

  it.each(['basic_text', 'unknown'])(
    'refuses to save on Linux with the "%s" backend (would be plain text)',
    async (backend) => {
      const file = memoryFile();
      const safeStorage = fakeSafeStorage({ getSelectedStorageBackend: () => backend });
      const store = new LlmKeyStore({ safeStorage, file, platform: 'linux' });
      await expect(store.canEncrypt()).resolves.toBe(false);
      await expect(store.save(KEY)).resolves.toBe('encryption-unavailable');
      expect(file.write).not.toHaveBeenCalled();
      expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
      expect(store.getKey()).toBeNull();
    },
  );

  it('treats a Linux build without getSelectedStorageBackend as unknown (refuses)', async () => {
    const store = new LlmKeyStore({
      safeStorage: fakeSafeStorage(),
      file: memoryFile(),
      platform: 'linux',
    });
    await expect(store.canEncrypt()).resolves.toBe(false);
  });

  it('saves on Linux with a real secret service backend', async () => {
    const store = new LlmKeyStore({
      safeStorage: fakeSafeStorage({ getSelectedStorageBackend: () => 'gnome_libsecret' }),
      file: memoryFile(),
      platform: 'linux',
    });
    await expect(store.save(KEY)).resolves.toBe('saved');
  });

  it('refuses when safeStorage says async encryption is unavailable or throws', async () => {
    const off = new LlmKeyStore({
      safeStorage: fakeSafeStorage({ isAsyncEncryptionAvailable: async () => false }),
      file: memoryFile(),
      platform: 'win32',
    });
    await expect(off.save(KEY)).resolves.toBe('encryption-unavailable');
    const broken = new LlmKeyStore({
      safeStorage: fakeSafeStorage({
        isAsyncEncryptionAvailable: async () => {
          throw new Error('no keychain');
        },
      }),
      file: memoryFile(),
      platform: 'darwin',
    });
    await expect(broken.canEncrypt()).resolves.toBe(false);
  });

  it('keeps an undecryptable file and reports it as unreadable', async () => {
    const file = memoryFile(Buffer.from('garbage'));
    const store = new LlmKeyStore({ safeStorage: fakeSafeStorage(), file, platform: 'darwin' });
    await store.load();
    expect(store.getKey()).toBeNull();
    expect(store.storedState()).toEqual({ stored: false, storedUnreadable: true });
    expect(file.remove).not.toHaveBeenCalled();
    // Saving is refused until the unreadable file is cleared (#234 C+E rule).
    await expect(store.save(KEY)).resolves.toBe('stored-key-unreadable');
    expect(file.write).not.toHaveBeenCalled();
    store.clear();
    expect(file.remove).toHaveBeenCalled();
    await store.save(KEY);
    expect(store.storedState()).toEqual({ stored: true, storedUnreadable: false });
  });

  it('reports a saved file as unreadable when encryption became unavailable', async () => {
    const store = new LlmKeyStore({
      safeStorage: fakeSafeStorage({ getSelectedStorageBackend: () => 'basic_text' }),
      file: memoryFile(Buffer.from(`enc:${KEY}`)),
      platform: 'linux',
    });
    await store.load();
    expect(store.getKey()).toBeNull();
    expect(store.storedState().storedUnreadable).toBe(true);
  });

  it('reports a file that cannot be read as unreadable', async () => {
    const file = memoryFile();
    file.read.mockImplementation(() => {
      throw new Error('EACCES');
    });
    const store = new LlmKeyStore({ safeStorage: fakeSafeStorage(), file, platform: 'darwin' });
    await store.load();
    expect(store.storedState()).toEqual({ stored: false, storedUnreadable: true });
  });

  it('re-encrypts when safeStorage asks for it, and keeps the old blob if that fails', async () => {
    const decrypt = async () => ({ result: KEY, shouldReEncrypt: true });
    const file = memoryFile(Buffer.from('old-blob'));
    const store = new LlmKeyStore({
      safeStorage: fakeSafeStorage({ decryptStringAsync: decrypt }),
      file,
      platform: 'darwin',
    });
    await store.load();
    expect(store.getKey()).toBe(KEY);
    expect(file.data?.toString()).toBe(`enc:${KEY}`);

    const kept = memoryFile(Buffer.from('old-blob'));
    const failing = new LlmKeyStore({
      safeStorage: fakeSafeStorage({
        decryptStringAsync: decrypt,
        encryptStringAsync: async () => {
          throw new Error('rotate failed');
        },
      }),
      file: kept,
      platform: 'darwin',
    });
    await failing.load();
    expect(failing.getKey()).toBe(KEY);
    expect(kept.data?.toString()).toBe('old-blob');
  });
});
