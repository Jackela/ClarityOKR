/**
 * In-app LLM API key (#234). The key is entered in the renderer, sent once to the main process
 * and stored there encrypted with Electron safeStorage. The renderer never gets it back: every
 * reply only says whether a key is saved, where the key in use comes from, and whether the saved one is unreadable.
 */
import { ipcFail, type Parsed } from './closed-loop-ipc/result.js';

/**
 * Where the key used for LLM calls comes from.
 * - `env`: the `LLM_API_KEY` environment variable (non-blank). It always wins over a saved key,
 *   so CI, development and anyone who already starts the app with the variable see no change.
 * - `app`: the key saved in the app (encrypted with safeStorage).
 */
export type LlmKeySource = 'env' | 'app';

/**
 * Reply of `LLM_KEY_STATUS`, `LLM_KEY_SET` and `LLM_KEY_CLEAR`: exactly these four fields, no
 * key content (not even a part of it or a mask) and no raw error text.
 */
export interface LlmKeyStatus {
  /** A key is saved in the app and can be read (it may be shadowed by `env`). */
  set: boolean;
  /** The key used for LLM calls: the env var, else the saved key, else `null` (缺 key). */
  source: LlmKeySource | null;
  /**
   * A saved key exists on disk but cannot be read (corrupt file, keyring changed or gone). It is
   * not used and not overwritten: the user has to clear it first (E / C+E).
   */
  decryptFailed: boolean;
  /**
   * The OS can encrypt the key (Keychain, DPAPI, or a Linux secret service). When false the app
   * refuses to save a key and never falls back to plain text (state D).
   */
  canStore: boolean;
}

export interface SetLlmKeyRequest {
  apiKey: string;
}

/** Longest key accepted. Real provider keys are well under 300 characters. */
export const LLM_KEY_MAX_LENGTH = 512;

/**
 * Validates an `LLM_KEY_SET` payload: exactly `{ apiKey }`, a non-empty string of at most
 * {@link LLM_KEY_MAX_LENGTH} printable ASCII characters without spaces. Surrounding whitespace
 * (a pasted newline) is trimmed. The failure message never echoes the value.
 */
export function parseSetLlmKeyRequest(payload: unknown): Parsed<SetLlmKeyRequest> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return ipcFail('INVALID_REQUEST', 'Request must be an object', {
      field: 'apiKey',
      reason: 'wrong_type',
    });
  }
  const keys = Object.keys(payload);
  const unknown = keys.find((key) => key !== 'apiKey');
  if (unknown !== undefined) {
    return ipcFail('INVALID_REQUEST', 'Unknown field', { field: unknown, reason: 'unknown_field' });
  }
  const raw = (payload as { apiKey?: unknown }).apiKey;
  if (raw === undefined) {
    return ipcFail('INVALID_REQUEST', 'apiKey is required', { field: 'apiKey', reason: 'missing' });
  }
  if (typeof raw !== 'string') {
    return ipcFail('INVALID_REQUEST', 'apiKey must be a string', {
      field: 'apiKey',
      reason: 'wrong_type',
    });
  }
  const apiKey = raw.trim();
  if (apiKey.length === 0) {
    return ipcFail('INVALID_REQUEST', 'apiKey is empty', { field: 'apiKey', reason: 'empty' });
  }
  if (apiKey.length > LLM_KEY_MAX_LENGTH) {
    return ipcFail('INVALID_REQUEST', 'apiKey is too long', {
      field: 'apiKey',
      reason: 'too_long',
    });
  }
  if (!/^[\x21-\x7e]+$/.test(apiKey)) {
    return ipcFail('INVALID_REQUEST', 'apiKey has characters that are not allowed', {
      field: 'apiKey',
      reason: 'invalid_value',
    });
  }
  return { ok: true, value: { apiKey } };
}

/**
 * Whether an error message from an LLM call says that no API key is configured (缺 key): the
 * main process reads its configuration on use and fails with 'Invalid configuration: llm.apiKey:
 * Required' when neither LLM_API_KEY nor a readable saved key exists. A saved key that cannot be
 * decrypted (E) ends up here too. The renderer shows its own sentence for it, never the raw text.
 */
export function isLlmKeyMissingMessage(message: string): boolean {
  return /Invalid configuration:[^]*\bllm\.apiKey\b/.test(message);
}

/**
 * Reads a reply of the three key channels. Strict on purpose: exactly the four fields of
 * {@link LlmKeyStatus} with the right types; anything else (an extra field could carry a key or an
 * error text) is rejected as null.
 */
export function readLlmKeyStatus(value: unknown): LlmKeyStatus | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join(',') !== 'canStore,decryptFailed,set,source') return null;
  const { set, source, decryptFailed, canStore } = record;
  if (typeof set !== 'boolean' || typeof decryptFailed !== 'boolean') return null;
  if (typeof canStore !== 'boolean') return null;
  if (source !== null && source !== 'env' && source !== 'app') return null;
  return { set, source, decryptFailed, canStore };
}
