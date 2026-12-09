/**
 * In-app LLM API key (#234). The key is entered in the renderer, sent once to the main process
 * and stored there encrypted with Electron safeStorage. The renderer never gets it back: every
 * reply only says whether a key is configured and where it comes from.
 */
import { ipcFail, type Parsed } from './closed-loop-ipc/result.js';

/**
 * Where the key used for LLM calls comes from.
 * - `env`: the `LLM_API_KEY` environment variable. It always wins over a stored key, so CI,
 *   development and anyone who already starts the app with the variable see no change.
 * - `stored`: the key saved in the app (encrypted with safeStorage).
 * - `none`: no key; LLM features fail with "LLM API key is required".
 */
export type LlmKeySource = 'env' | 'stored' | 'none';

/** Reply of `LLM_KEY_STATUS`, `LLM_KEY_SET` and `LLM_KEY_CLEAR`. Never contains the key. */
export interface LlmKeyStatus {
  /** A key is available for LLM calls (`source !== 'none'`). */
  configured: boolean;
  source: LlmKeySource;
  /** A key is saved in the app and could be decrypted (it may be shadowed by `env`). */
  stored: boolean;
  /** A saved key exists on disk but could not be decrypted (keyring changed or unavailable). */
  storedUnreadable: boolean;
  /**
   * The OS can encrypt the key (Keychain, DPAPI, or a Linux secret service). When false the app
   * refuses to save a key; it never falls back to plain text.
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
