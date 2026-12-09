import {
  ALLOWED_CHANNELS,
  IPC_CHANNELS,
  isAllowedChannel,
  okrDocumentSchema,
  validateChannel,
} from '@clarityokr/contracts';

/**
 * #250: `OKRDocument.manualEdits` (edit history, retired in #29) and the never-handled
 * `clarityokr:session:persist` channel are gone from the contract.
 */
describe('contracts leftovers removed (#250)', () => {
  const doc = {
    id: 'okr-1',
    objective: '目标',
    keyResults: [{ id: 'kr-1', statement: '关键结果' }],
    sourceSessionId: 'session-1',
    generatedAt: '2026-12-09T00:00:00.000Z',
    lastEditedAt: null,
  };

  it('parses a document without manualEdits', () => {
    expect(okrDocumentSchema.parse(doc)).toEqual(doc);
  });

  it('still accepts an older document that carries manualEdits, and drops the field', () => {
    const parsed = okrDocumentSchema.parse({
      ...doc,
      manualEdits: [
        {
          id: 'e1',
          fieldPath: 'objective',
          previousValue: 'a',
          newValue: 'b',
          editedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    });
    expect(parsed).toEqual(doc);
    expect('manualEdits' in parsed).toBe(false);
  });

  it('no longer defines or allows the session:persist channel', () => {
    expect(Object.keys(IPC_CHANNELS)).not.toContain('SESSION_PERSIST');
    expect(ALLOWED_CHANNELS as readonly string[]).not.toContain('clarityokr:session:persist');
    expect(isAllowedChannel('clarityokr:session:persist')).toBe(false);
    expect(() => validateChannel('clarityokr:session:persist')).toThrow();
  });
});
