/**
 * In-app LLM API key storage (#234).
 *
 * The key is encrypted with Electron `safeStorage` (Keychain on macOS, DPAPI on Windows, the
 * secret service / KWallet on Linux) and written to `userData/llm-key.bin` with mode 0600.
 * It is never stored in plain text: when the OS cannot encrypt (Linux without a keyring, where
 * Chromium would fall back to its hard-coded "basic_text" password) saving is refused.
 *
 * The decrypted key only lives in this object's memory. It is never logged and never sent to a
 * renderer; callers outside the main process only see {@link LlmKeyStore.storedState}.
 */
import { Logger } from '../core/logger.js';

/** The part of Electron's `safeStorage` this store uses (injected so tests never touch the OS). */
export interface SafeStoragePort {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
  /** Linux only in Electron; absent elsewhere. */
  getSelectedStorageBackend?(): string;
}

/** File access for the encrypted blob. `write` must replace the file atomically with mode 0600. */
export interface KeyFilePort {
  read(): Buffer | null;
  write(data: Buffer): void;
  remove(): void;
}

export interface LlmKeyStoreDeps {
  safeStorage: SafeStoragePort;
  file: KeyFilePort;
  platform: NodeJS.Platform;
}

/**
 * `stored-key-unreadable`: a saved key exists but cannot be read. Saving is refused so that the
 * file is never overwritten silently; the user clears it first.
 */
export type SaveOutcome = 'saved' | 'encryption-unavailable' | 'stored-key-unreadable';

/** Linux backends that do not really encrypt (`basic_text`) or are not known yet. */
const LINUX_PLAINTEXT_BACKENDS = new Set(['basic_text', 'unknown']);

export class LlmKeyStore {
  private key: string | null = null;
  private unreadable = false;

  constructor(private readonly deps: LlmKeyStoreDeps) {}

  /** Whether a key can be saved encrypted on this machine right now. */
  async canEncrypt(): Promise<boolean> {
    const { safeStorage, platform } = this.deps;
    if (platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend?.() ?? 'unknown';
      if (LINUX_PLAINTEXT_BACKENDS.has(backend)) {
        return false;
      }
    }
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  /**
   * Reads and decrypts the saved key, if any (call after `app` is ready). A file that cannot be
   * decrypted is kept (the keyring may come back) and reported as unreadable.
   */
  async load(): Promise<void> {
    this.key = null;
    this.unreadable = false;
    let blob: Buffer | null;
    try {
      blob = this.deps.file.read();
    } catch {
      Logger.warn('[LlmKeyStore] The saved LLM key file could not be read');
      this.unreadable = true;
      return;
    }
    if (blob === null) {
      return;
    }
    if (!(await this.canEncrypt())) {
      Logger.warn('[LlmKeyStore] A saved LLM key exists but encryption is not available');
      this.unreadable = true;
      return;
    }
    try {
      const { result, shouldReEncrypt } = await this.deps.safeStorage.decryptStringAsync(blob);
      this.key = result;
      if (shouldReEncrypt) {
        await this.reEncrypt(result);
      }
    } catch {
      Logger.warn('[LlmKeyStore] The saved LLM key could not be decrypted');
      this.unreadable = true;
    }
  }

  /** The decrypted key for LLM calls, or null. Main process only. */
  getKey(): string | null {
    return this.key;
  }

  /** What the UI may know: whether a key is saved and readable. Never the key itself. */
  storedState(): { stored: boolean; storedUnreadable: boolean } {
    return { stored: this.key !== null, storedUnreadable: this.unreadable };
  }

  /** Encrypts and saves the key (replacing any saved one). Refuses when it cannot encrypt. */
  async save(apiKey: string): Promise<SaveOutcome> {
    if (!(await this.canEncrypt())) {
      return 'encryption-unavailable';
    }
    if (this.unreadable) {
      return 'stored-key-unreadable';
    }
    const blob = await this.deps.safeStorage.encryptStringAsync(apiKey);
    this.deps.file.write(blob);
    this.key = apiKey;
    this.unreadable = false;
    return 'saved';
  }

  /** Deletes the saved key (a no-op when there is none). */
  clear(): void {
    this.deps.file.remove();
    this.key = null;
    this.unreadable = false;
  }

  private async reEncrypt(apiKey: string): Promise<void> {
    try {
      this.deps.file.write(await this.deps.safeStorage.encryptStringAsync(apiKey));
    } catch {
      // Keep the old blob: it still decrypts. Try again on the next start.
      Logger.warn('[LlmKeyStore] Re-encrypting the saved LLM key failed; keeping the old file');
    }
  }
}
