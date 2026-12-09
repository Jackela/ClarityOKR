import {
  combineRestoreActions,
  draftFileSchema,
  draftRowKey,
  draftsEnabled,
  filterDraftRows,
  planKrOrder,
  restoreAction,
  sameRelativeOrder,
  restorableWizardSteps,
  WIZARD_DRAFT_FORMAT,
  sortDraftRows,
  truncateDraftTitle,
  type DraftRow,
} from '@clarityokr/contracts';

/** #110 (new-1) decision logic shared by the main process and the renderer (spec S3§12). */
describe('S3§12.5 v3.3 OKR title truncation (9 grapheme clusters + 「…」)', () => {
  it.each([
    ['提升团队交付效率与质量', '提升团队交付效率与…'],
    ['Q4 提升 API 稳定性', 'Q4 提升 API…'],
    ['👨‍👩‍👧家庭与🚀增长双线目标', '👨‍👩‍👧家庭与🚀增长双线…'],
    ['提升团队交付效率与质', '提升团队交付效率与质'],
    ['提升团队交付效率 OK 计划', '提升团队交付效率…'],
    ['提升团队交付效率', '提升团队交付效率'],
  ])('%s → %s', (title, shown) => {
    expect(truncateDraftTitle(title)).toBe(shown);
  });

  it('strips trailing U+3000 too, and never adds clusters back', () => {
    expect(truncateDraftTitle('提升团队交付效率\u3000\u3000计划')).toBe('提升团队交付效率…');
  });

  it('never splits a ZWJ sequence: a family emoji counts 1', () => {
    expect(truncateDraftTitle('👨‍👩‍👧'.repeat(10))).toBe('👨‍👩‍👧'.repeat(10));
    expect(truncateDraftTitle('👨‍👩‍👧'.repeat(11))).toBe(`${'👨‍👩‍👧'.repeat(9)}…`);
  });
});

describe('when a draft is written / offered', () => {
  it('in-memory database mode: no drafts, no prompt', () => {
    expect(draftsEnabled('memory')).toBe(false);
    expect(draftsEnabled('normal')).toBe(true);
    expect(draftsEnabled('fresh-file')).toBe(true);
  });

  const rows: DraftRow[] = [
    {
      kind: 'review',
      okrId: 'o1',
      base: { wentWell: '', fellShort: '', nextSteps: '' },
      draft: { wentWell: 'a', fellShort: '', nextSteps: '' },
    },
    { kind: 'wizard', step: 2, intent: '目标' },
    {
      kind: 'textEdit',
      okrId: 'o1',
      krId: 'k1',
      base: { statement: 'a', successMetric: '' },
      draft: { statement: 'b', successMetric: '' },
    },
  ];

  it('lines are in the fixed order wizard, text edit, review', () => {
    expect(sortDraftRows(rows.map((row) => ({ row }))).map((r) => r.row.kind)).toEqual([
      'wizard',
      'textEdit',
      'review',
    ]);
  });

  it('drops rows whose OKR / KR is gone (counted) and rows saved since (voided)', () => {
    const result = filterDraftRows(rows, (row) =>
      row.kind === 'review'
        ? { exists: false }
        : row.kind === 'textEdit'
          ? { exists: true, unchangedSinceDraft: false }
          : { exists: true, unchangedSinceDraft: true },
    );
    expect(result.valid.map(draftRowKey)).toEqual(['wizard']);
    expect(result.deletedCount).toBe(1);
    expect(result.voidedCount).toBe(1);
  });

  it('#117: lines in bar order wizard, objective, KR text, added KRs, review; keys per OKR', () => {
    const more: DraftRow[] = [
      { kind: 'addedKr', okrId: 'o1', krs: [{ id: 'n1', statement: '', successMetric: '' }] },
      ...rows,
      { kind: 'objective', okrId: 'o1', base: 'a', draft: 'b' },
    ];
    expect(sortDraftRows(more.map((row) => ({ row }))).map((r) => r.row.kind)).toEqual([
      'wizard',
      'objective',
      'textEdit',
      'addedKr',
      'review',
    ]);
    expect(draftRowKey(more[0])).toBe('addedKr:o1');
    expect(draftRowKey(more[more.length - 1])).toBe('objective:o1');
  });

  it('#117: objective / added rows are valid in the draft file; an empty added list is not', () => {
    const base = { version: 1, window: 'main', savedAt: 'x' };
    const objective = { kind: 'objective', okrId: 'o1', base: 'a', draft: 'b' };
    const added = {
      kind: 'addedKr',
      okrId: 'o1',
      krs: [{ id: 'n1', statement: 'c', successMetric: '' }],
    };
    expect(draftFileSchema.safeParse({ ...base, rows: [objective, added] }).success).toBe(true);
    expect(draftFileSchema.safeParse({ ...base, rows: [{ ...added, krs: [] }] }).success).toBe(
      false,
    );
  });

  it('every row gone → nothing valid (no bar)', () => {
    expect(filterDraftRows(rows, () => ({ exists: false })).valid).toEqual([]);
  });

  it('the draft file is versioned and validated', () => {
    const file = { version: 1, window: 'sticky', savedAt: 'x', rows };
    expect(draftFileSchema.safeParse(file).success).toBe(true);
    expect(draftFileSchema.safeParse({ ...file, version: 2 }).success).toBe(false);
    expect(draftFileSchema.safeParse({ ...file, rows: [] }).success).toBe(false);
    expect(draftFileSchema.safeParse({ ...file, extra: 1 }).success).toBe(false);
  });
});

describe('S3§12.3 restore over a spot (one case each)', () => {
  it('case 1: the spot has new unsaved edits → confirm first', () => {
    expect(restoreAction('dirty')).toBe('confirm');
  });
  it('case 2: the spot is untouched → restore at once', () => {
    expect(restoreAction('untouched')).toBe('restore');
  });
  it('case 3: the user already saved that spot → the row is voided', () => {
    expect(restoreAction('saved')).toBe('void');
  });
  it('several spots: one with new edits asks for the whole restore', () => {
    expect(combineRestoreActions(['restore', 'confirm'])).toBe('confirm');
    expect(combineRestoreActions(['restore'])).toBe('restore');
  });
});

describe('#116 S3§12.9 restorableWizardSteps (which saved wizard steps come back)', () => {
  const step = (n: number, selected: boolean) => ({
    prompt: {
      id: `q${n}`,
      sequence: n - 1,
      question: `问题 ${n}`,
      context: '目标',
      options: [
        { id: `q${n}-a`, label: 'A', scopeTag: 'llm' },
        { id: `q${n}-b`, label: 'B', scopeTag: 'llm' },
      ],
    },
    selectedOptionId: selected ? `q${n}-a` : null,
  });
  const row = (steps: unknown[], extra: Record<string, unknown> = {}) =>
    ({
      kind: 'wizard',
      step: 1,
      intent: '目标',
      format: WIZARD_DRAFT_FORMAT,
      sessionId: 's1',
      steps,
      ...extra,
    }) as Extract<DraftRow, { kind: 'wizard' }>;

  it('every step complete, last unanswered → all of them, not ready', () => {
    const plan = restorableWizardSteps(row([step(1, true), step(2, false)]));
    expect(plan).toMatchObject({ sessionId: 's1', ready: false, fallback: null });
    expect(plan.steps).toHaveLength(2);
  });
  it('ready only when nothing was cut and every step is answered', () => {
    expect(restorableWizardSteps(row([step(1, true)], { ready: true })).ready).toBe(true);
    expect(restorableWizardSteps(row([step(1, false)], { ready: true })).ready).toBe(false);
  });
  it.each([
    ['unreadable', { prompt: 1 }],
    ['chosen option not among its options', { ...step(2, false), selectedOptionId: 'zz' }],
  ])('step 2 damaged (%s) → step 1 only', (_name, bad) => {
    const plan = restorableWizardSteps(row([step(1, true), bad, step(3, false)], { ready: true }));
    expect(plan.steps.map((s) => s.prompt.id)).toEqual(['q1']);
    expect(plan).toMatchObject({ fallback: 'damaged', ready: false });
  });
  it('an earlier step with no answer counts as damaged from there', () => {
    const plan = restorableWizardSteps(row([step(1, false), step(2, false)]));
    expect(plan).toMatchObject({ steps: [], sessionId: null, fallback: 'damaged' });
  });
  it('steps but no session id → goal text only (damaged)', () => {
    expect(restorableWizardSteps(row([step(1, true)], { sessionId: undefined }))).toMatchObject({
      steps: [],
      fallback: 'damaged',
    });
  });
  it('format mismatch → goal text only (version); old #115 row → goal text only, no fallback', () => {
    expect(restorableWizardSteps(row([step(1, true)], { format: 99 }))).toMatchObject({
      steps: [],
      intent: '目标',
      fallback: 'version',
    });
    expect(restorableWizardSteps({ kind: 'wizard', step: 2, intent: '目标' })).toMatchObject({
      steps: [],
      fallback: null,
    });
  });
  it('a format-2 row with only the goal typed (no steps) → goal only, nothing logged', () => {
    expect(restorableWizardSteps(row([], { sessionId: undefined }))).toMatchObject({
      steps: [],
      fallback: null,
    });
  });
  it('a damaged step never breaks the draft file schema', () => {
    const file = {
      version: 1,
      window: 'main',
      savedAt: 'x',
      rows: [row([{ junk: true }])],
    };
    expect(draftFileSchema.safeParse(file).success).toBe(true);
  });
});

describe('#119 S3§12.7z delete / order draft rows (contracts)', () => {
  const base = { version: 1, window: 'sticky', savedAt: 'x' };
  const deleted: DraftRow = { kind: 'deletedKr', okrId: 'o1', krIds: ['k1', 'k2'] };
  const order: DraftRow = {
    kind: 'krOrder',
    okrId: 'o1',
    base: ['k1', 'k2', 'k3'],
    order: ['k3', 'k1'],
  };

  it('both rows are valid in the draft file; empty lists and a one-item order are not', () => {
    expect(draftFileSchema.safeParse({ ...base, rows: [deleted, order] }).success).toBe(true);
    expect(draftFileSchema.safeParse({ ...base, rows: [{ ...deleted, krIds: [] }] }).success).toBe(
      false,
    );
    expect(
      draftFileSchema.safeParse({ ...base, rows: [{ ...order, order: ['k1'] }] }).success,
    ).toBe(false);
  });

  it('keys per OKR, and the bar order is wizard → objective → KR text → added → delete → order → review', () => {
    expect(draftRowKey(deleted)).toBe('deletedKr:o1');
    expect(draftRowKey(order)).toBe('krOrder:o1');
    const all: DraftRow[] = [
      order,
      {
        kind: 'review',
        okrId: 'o1',
        base: { wentWell: '', fellShort: '', nextSteps: '' },
        draft: { wentWell: 'a', fellShort: '', nextSteps: '' },
      },
      deleted,
      { kind: 'addedKr', okrId: 'o1', krs: [{ id: 'n1', statement: '', successMetric: '' }] },
      { kind: 'objective', okrId: 'o1', base: 'a', draft: 'b' },
    ];
    expect(sortDraftRows(all.map((row) => ({ row }))).map((r) => r.row.kind)).toEqual([
      'objective',
      'addedKr',
      'deletedKr',
      'krOrder',
      'review',
    ]);
  });

  describe('planKrOrder (order after the KR set changed)', () => {
    it('kept ones in the drafted relative order, new ones last in the current order', () => {
      expect(planKrOrder(['c', 'a', 'b'], ['a', 'b', 'c', 'd', 'e'])).toEqual([
        'c',
        'a',
        'b',
        'd',
        'e',
      ]);
    });
    it('ones no longer there are skipped', () => {
      expect(planKrOrder(['c', 'x', 'a'], ['a', 'c'])).toEqual(['c', 'a']);
    });
    it('fewer than 2 kept → null (a gone row)', () => {
      expect(planKrOrder(['c', 'x'], ['a', 'c'])).toBeNull();
    });
    it('drafted added ones are placed where the draft had them', () => {
      expect(planKrOrder(['n1', 'b', 'a'], ['a', 'b', 'n1'])).toEqual(['n1', 'b', 'a']);
    });
  });

  it('sameRelativeOrder compares only the shared ids', () => {
    expect(sameRelativeOrder(['a', 'b', 'c'], ['a', 'x', 'c'])).toBe(true);
    expect(sameRelativeOrder(['a', 'b', 'c'], ['c', 'a'])).toBe(false);
    expect(sameRelativeOrder([], ['a'])).toBe(true);
  });
});
