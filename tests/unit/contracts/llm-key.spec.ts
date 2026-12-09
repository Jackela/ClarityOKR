import {
  LLM_KEY_MAX_LENGTH,
  isLlmKeyMissingMessage,
  parseSetLlmKeyRequest,
  readLlmKeyStatus,
} from '@clarityokr/contracts';

describe('parseSetLlmKeyRequest (#234)', () => {
  it.each([null, [], 'k', 1, undefined])('rejects a non-object payload %p', (payload) => {
    expect(parseSetLlmKeyRequest(payload)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST', field: 'apiKey', reason: 'wrong_type' },
    });
  });

  it('trims surrounding whitespace and accepts the longest allowed key', () => {
    expect(parseSetLlmKeyRequest({ apiKey: '\n sk-abc \t' })).toEqual({
      ok: true,
      value: { apiKey: 'sk-abc' },
    });
    const longest = 'k'.repeat(LLM_KEY_MAX_LENGTH);
    expect(parseSetLlmKeyRequest({ apiKey: longest })).toEqual({
      ok: true,
      value: { apiKey: longest },
    });
  });

  it.each([
    [{ apiKey: 'k'.repeat(LLM_KEY_MAX_LENGTH + 1) }, 'too_long'],
    [{ apiKey: 'sk-\u00e9' }, 'invalid_value'],
    [{ apiKey: 'sk-\u0000x' }, 'invalid_value'],
    [{ apiKey: '' }, 'empty'],
    [{ other: 'x' }, 'unknown_field'],
  ])('rejects %p (%s) without echoing the value', (payload, reason) => {
    const result = parseSetLlmKeyRequest(payload);
    expect(result).toMatchObject({ ok: false, error: { reason } });
    expect(JSON.stringify(result)).not.toContain('sk-');
  });
});

describe('isLlmKeyMissingMessage (#234)', () => {
  it('recognises the main process message for a missing key, also behind the Electron prefix', () => {
    expect(isLlmKeyMissingMessage('Invalid configuration: llm.apiKey: Required')).toBe(true);
    expect(
      isLlmKeyMissingMessage(
        "Error invoking remote method 'clarityokr:llm:next-question': Error: Invalid configuration: llm.apiKey: Required",
      ),
    ).toBe(true);
    expect(
      isLlmKeyMissingMessage('Invalid configuration: llm.apiKey: LLM API key is required'),
    ).toBe(true);
  });

  it.each([
    'Invalid configuration: llm.baseUrl: Invalid URL',
    'network error',
    'LLM request timed out',
    'apiKey is invalid',
    '',
  ])('does not take %p for a missing key', (message) => {
    expect(isLlmKeyMissingMessage(message)).toBe(false);
  });
});

describe('readLlmKeyStatus (#234)', () => {
  const ok = { set: true, source: 'app', decryptFailed: false, canStore: true };

  it('accepts exactly the four fields', () => {
    expect(readLlmKeyStatus(ok)).toEqual(ok);
    expect(readLlmKeyStatus({ ...ok, set: false, source: null })).toEqual({
      ...ok,
      set: false,
      source: null,
    });
    expect(readLlmKeyStatus({ ...ok, source: 'env' })?.source).toBe('env');
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'sk-secret'],
    ['an extra field', { ...ok, last4: 'abcd' }],
    ['an extra error text', { ...ok, message: 'boom' }],
    ['a missing field', { set: true, source: 'app', decryptFailed: false }],
    ['a wrong type', { ...ok, set: 'yes' }],
    ['an unknown source', { ...ok, source: 'file' }],
  ])('rejects %s', (_name, value) => {
    expect(readLlmKeyStatus(value)).toBeNull();
  });
});
