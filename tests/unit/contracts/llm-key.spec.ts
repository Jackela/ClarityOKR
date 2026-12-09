import { LLM_KEY_MAX_LENGTH, parseSetLlmKeyRequest } from '@clarityokr/contracts';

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
