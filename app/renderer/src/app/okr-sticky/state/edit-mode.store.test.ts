import { EditModeStore } from './edit-mode.store';
import { VALIDATION_LIMITS } from './edit-mode.types';

describe('Actual edit draft, validation and commit contract', () => {
  const originals = [
    { id: 'a', statement: 'First result' },
    { id: 'b', statement: 'Second result', successMetric: '90%' },
  ];
  it('keeps originals intact, saves valid edits, and resets dirty state', () => {
    const store = new EditModeStore();
    expect(() => store.saveEdits()).toThrow('not in edit mode');
    expect(() => store.cancelEdits()).toThrow('not in edit mode');
    store.enterEditMode('Original objective', originals);
    expect(store.originalObjective()).toBe('Original objective');
    expect(store.originalKeyResults()).toEqual(originals);
    expect(store.draftKeyResults()[0]).toMatchObject({ successMetric: '' });
    expect(store.draftKeyResults()[0]).not.toHaveProperty('owner');
    expect(store.isDirty()).toBe(false);
    store.updateObjective('Updated objective');
    store.updateKeyResult('a', {
      statement: 'Updated first',
      successMetric: '75%',
    });
    expect(store.isDirty()).toBe(true);
    expect(store.isValid()).toBe(true);
    expect(originals[0].statement).toBe('First result');
    const saved = store.saveEdits();
    expect(saved).toEqual({
      objective: 'Updated objective',
      keyResults: [{ id: 'a', statement: 'Updated first', successMetric: '75%' }, originals[1]],
    });
    expect(store.isEditing()).toBe(false);
    expect(store.isDirty()).toBe(false);
    store.toggleEditMode();
    expect(store.isEditing()).toBe(true);
    expect(store.draftObjective()).toBe('Updated objective');
    store.toggleEditMode();
    expect(store.isEditing()).toBe(false);
  });

  it('reverts cancelled edits, treats unchanged metadata as clean and rejects unknown result IDs', () => {
    const store = new EditModeStore();
    store.enterEditMode('Objective', originals);
    store.updateKeyResult('b', { successMetric: '90%' });
    expect(store.isDirty()).toBe(false);
    store.updateKeyResult('b', { successMetric: '80%' });
    expect(store.isDirty()).toBe(true);
    expect(() => store.updateKeyResult('missing', { statement: 'Invalid' })).toThrow('not found');
    store.updateObjective('Changed');
    store.cancelEdits();
    expect(store.getState()).toMatchObject({
      isEditing: false,
      isDirty: false,
      isValid: true,
      originalObjective: 'Objective',
      draftObjective: 'Objective',
      errors: [],
    });
    expect(store.originalKeyResults()).toEqual(originals);
    store.toggleEditMode();
    store.saveEdits();
  });

  it('provides actionable validation errors at empty and length boundaries', () => {
    const store = new EditModeStore();
    store.enterEditMode('Objective', originals);
    store.updateObjective('  ');
    store.updateKeyResult('a', { statement: '' });
    expect(store.isValid()).toBe(false);
    expect(store.errors().map((error) => error.field)).toEqual([
      'objective',
      'keyResults.a.statement',
    ]);
    store.updateObjective('A'.repeat(VALIDATION_LIMITS.objectiveMaxLength + 1));
    store.updateKeyResult('a', { statement: 'A'.repeat(VALIDATION_LIMITS.keyResultMaxLength + 1) });
    expect(
      store
        .errors()
        .map((error) => error.message)
        .join(' '),
    ).toContain('超过');
    store.updateObjective('A'.repeat(VALIDATION_LIMITS.objectiveMaxLength));
    store.updateKeyResult('a', { statement: 'A'.repeat(VALIDATION_LIMITS.keyResultMaxLength) });
    expect(store.isValid()).toBe(true);
    expect(store.errors()).toEqual([]);
    store.updateObjective('Objective');
    store.updateKeyResult('a', { statement: 'First result' });
    expect(store.isDirty()).toBe(false);
  });
});

describe('Undo / redo of text edits (spec §3.9)', () => {
  const originals = [
    { id: 'a', statement: 'First', successMetric: '10' },
    { id: 'b', statement: 'Second' },
  ];
  let store: EditModeStore;
  let now: number;

  beforeEach(() => {
    now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    store = new EditModeStore();
    store.enterEditMode('Objective', originals, 'okr-1');
  });

  afterEach(() => jest.restoreAllMocks());

  it('starts with nothing to undo or redo', () => {
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });

  it('undo restores the earlier text, redo brings the change back', () => {
    store.updateObjective('Changed');
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.draftObjective()).toBe('Objective');
    expect(store.isDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.draftObjective()).toBe('Changed');
    expect(store.isDirty()).toBe(true);
    expect(store.canRedo()).toBe(false);
  });

  it('covers objective, statement and metric edits, each a step of its own', () => {
    store.updateObjective('O2');
    store.updateKeyResult('a', { statement: 'S2' });
    store.updateKeyResult('a', { successMetric: 'M2' });
    store.undo();
    expect(store.draftKeyResults()[0]).toMatchObject({ statement: 'S2', successMetric: '10' });
    store.undo();
    expect(store.draftKeyResults()[0]).toMatchObject({ statement: 'First' });
    expect(store.draftObjective()).toBe('O2');
    store.undo();
    expect(store.draftObjective()).toBe('Objective');
  });

  it('typing in one field within a second is one step; a pause starts a new one', () => {
    store.updateObjective('O');
    store.updateObjective('Ob');
    now += 300;
    store.updateObjective('Obj');
    store.undo();
    expect(store.draftObjective()).toBe('Objective');
    expect(store.canUndo()).toBe(false);
    store.redo();
    now += 5_000;
    store.updateObjective('Obje');
    store.undo();
    expect(store.draftObjective()).toBe('Obj');
  });

  it('a new edit after an undo drops the redo branch', () => {
    store.updateObjective('One');
    now += 2_000;
    store.updateObjective('Two');
    store.undo();
    now += 2_000;
    store.updateObjective('Three');
    expect(store.canRedo()).toBe(false);
    store.undo();
    expect(store.draftObjective()).toBe('One');
  });

  it('undo and redo do nothing at the ends', () => {
    store.undo();
    store.redo();
    expect(store.draftObjective()).toBe('Objective');
    expect(store.isDirty()).toBe(false);
  });

  it('keeps the history over a save: the saved text can still be undone and is then dirty again', () => {
    store.updateObjective('Saved text');
    store.saveEdits();
    expect(store.isEditing()).toBe(false);
    store.enterEditMode('Saved text', [...originals], 'okr-1');
    expect(store.canUndo()).toBe(true);
    expect(store.isDirty()).toBe(false);
    store.undo();
    expect(store.draftObjective()).toBe('Objective');
    expect(store.isDirty()).toBe(true); // an uncommitted change against the saved text
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.draftObjective()).toBe('Saved text');
    expect(store.isDirty()).toBe(false);
  });

  it('the first edit after a save is a new step, not merged into the saved one', () => {
    store.updateObjective('Saved');
    store.saveEdits();
    store.enterEditMode('Saved', [...originals], 'okr-1');
    store.updateObjective('Saved!');
    store.undo();
    expect(store.draftObjective()).toBe('Saved');
    expect(store.isDirty()).toBe(false);
  });

  it('cancel goes back to the saved text and forgets the typed steps, older ones stay', () => {
    store.updateObjective('Saved');
    store.saveEdits();
    store.enterEditMode('Saved', [...originals], 'okr-1');
    now += 2_000;
    store.updateObjective('Typed');
    store.cancelEdits();
    store.enterEditMode('Saved', [...originals], 'okr-1');
    expect(store.draftObjective()).toBe('Saved');
    expect(store.canRedo()).toBe(false);
    store.undo();
    expect(store.draftObjective()).toBe('Objective');
  });

  it('opening another OKR starts a new history', () => {
    store.updateObjective('Changed');
    store.cancelEdits();
    store.enterEditMode('Other', [{ id: 'z', statement: 'Z' }], 'okr-2');
    expect(store.canUndo()).toBe(false);
    store.updateObjective('Other2');
    store.undo();
    expect(store.draftObjective()).toBe('Other');
    store.undo();
    expect(store.draftObjective()).toBe('Other');
  });

  it('text that changed underneath (regeneration) starts a new history', () => {
    store.updateObjective('Mine');
    store.saveEdits();
    store.enterEditMode('Regenerated', [{ id: 'n', statement: 'New' }], 'okr-1');
    expect(store.canUndo()).toBe(false);
  });

  it('clearHistory forgets everything', () => {
    store.updateObjective('Mine');
    store.saveEdits();
    store.clearHistory();
    store.enterEditMode('Mine', [...originals], 'okr-1');
    expect(store.canUndo()).toBe(false);
  });

  it('adding a key result is a step; undo removes the empty row again', () => {
    store.addKeyResult('new');
    expect(store.draftKeyResults().map((kr) => kr.id)).toEqual(['a', 'b', 'new']);
    expect(store.isDirty()).toBe(true);
    expect(store.isValid()).toBe(false); // empty text
    store.undo();
    expect(store.draftKeyResults().map((kr) => kr.id)).toEqual(['a', 'b']);
    expect(store.isDirty()).toBe(false);
    store.redo();
    expect(store.draftKeyResults()).toHaveLength(3);
  });

  it('enterEditMode can append the empty row right away', () => {
    store.cancelEdits();
    store.enterEditMode('Objective', originals, 'okr-1', 'n1');
    expect(store.draftKeyResults().at(-1)).toMatchObject({ id: 'n1', statement: '' });
    expect(store.canUndo()).toBe(true);
  });

  it('progress is not part of the history: it only holds text', () => {
    store.updateObjective('Changed');
    const keys = Object.keys(store.getState().draftKeyResults[0]!).sort();
    expect(keys).toEqual(['id', 'statement', 'successMetric']);
  });
});

describe('Limits are grapheme based (spec §3.9a)', () => {
  it('counts an emoji as one and flags 201 characters, in all three fields', () => {
    const store = new EditModeStore();
    store.enterEditMode('Objective', [{ id: 'a', statement: 'x' }], 'okr-1');
    const family = '👨‍👩‍👧‍👦';
    store.updateObjective(family.repeat(200));
    store.updateKeyResult('a', { statement: '😀'.repeat(200), successMetric: '度'.repeat(200) });
    expect(store.isValid()).toBe(true);
    store.updateKeyResult('a', { successMetric: '度'.repeat(201) });
    expect(store.errors().map((e) => e.field)).toEqual(['keyResults.a.successMetric']);
    store.updateKeyResult('a', { statement: '😀'.repeat(201), successMetric: '' });
    expect(store.errors().map((e) => e.field)).toEqual(['keyResults.a.statement']);
  });

  it('a stacked-combining cluster is invalid with the special-symbols message', () => {
    const store = new EditModeStore();
    store.enterEditMode('Objective', [{ id: 'a', statement: 'x' }], 'okr-1');
    store.updateObjective('a' + '\u0301'.repeat(40));
    expect(store.errors()).toEqual([
      { field: 'objective', message: '内容里的特殊符号过多，请删减后再保存。' },
    ]);
  });
});

describe('Undo coalescing (spec §3.9): same input, < 1000ms; every other boundary starts a step', () => {
  let now = 1_000_000;
  let store: EditModeStore;
  const type = (value: string, after = 100): void => {
    now += after;
    store.updateObjective(value);
  };

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    store = new EditModeStore();
    store.enterEditMode('Start', [{ id: 'a', statement: 'First' }], 'okr-1');
  });
  afterEach(() => jest.restoreAllMocks());

  it('consecutive typing in the same input within 1000ms is ONE step', () => {
    type('S1');
    type('S12');
    type('S123', 999);
    store.undo();
    expect(store.draftObjective()).toBe('Start');
    expect(store.canUndo()).toBe(false);
  });

  it('a gap of 1000ms or more starts a new step (the boundary is exclusive)', () => {
    type('S1');
    type('S12', 1000);
    store.undo();
    expect(store.draftObjective()).toBe('S1');
    store.undo();
    expect(store.draftObjective()).toBe('Start');
  });

  it('switching to another input starts a new step, and coming back does too', () => {
    type('S1');
    now += 100;
    store.updateKeyResult('a', { statement: 'First!' });
    type('S12');
    store.undo();
    expect(store.draftObjective()).toBe('S1');
    store.undo();
    expect(store.draftKeyResults()[0]?.statement).toBe('First');
    store.undo();
    expect(store.draftObjective()).toBe('Start');
  });

  it('the metric and the text of one key result are different inputs', () => {
    now += 10;
    store.updateKeyResult('a', { statement: 'First!' });
    now += 10;
    store.updateKeyResult('a', { successMetric: 'm' });
    store.undo();
    expect(store.draftKeyResults()[0]).toMatchObject({ statement: 'First!', successMetric: '' });
  });

  it('typing right after an undo starts a new step (it never merges into the undone one)', () => {
    type('S1');
    type('S12', 1000);
    store.undo();
    type('S1x', 10);
    store.undo();
    expect(store.draftObjective()).toBe('S1');
    expect(store.canRedo()).toBe(true);
  });

  it('typing right after a redo starts a new step', () => {
    type('S1');
    type('S12', 1000);
    store.undo();
    store.redo();
    type('S12x', 10);
    store.undo();
    expect(store.draftObjective()).toBe('S12');
  });

  it('breakCoalescing() (blur, paste) starts a new step even within 1000ms in the same input', () => {
    type('S1');
    store.breakCoalescing();
    type('S12', 10);
    store.undo();
    expect(store.draftObjective()).toBe('S1');
    store.undo();
    expect(store.draftObjective()).toBe('Start');
  });

  it('without a boundary the very same sequence is one step (control for the test above)', () => {
    type('S1');
    type('S12', 10);
    store.undo();
    expect(store.draftObjective()).toBe('Start');
  });
});

describe('#117 checkpoint / rollbackTo (S3-05: undo a restore exactly)', () => {
  it('rolls objective, KR texts and added KRs back to the checkpoint and drops later steps', () => {
    const store = new EditModeStore();
    store.enterEditMode('Goal', [{ id: 'a', statement: 'First' }]);
    store.updateKeyResult('a', { statement: 'Typed before' });
    store.breakCoalescing();
    const before = {
      objective: store.draftObjective(),
      krs: store.draftKeyResults().map((kr) => ({ ...kr })),
    };
    const point = store.checkpoint();
    store.updateObjective('Restored goal');
    store.updateKeyResult('a', { statement: 'Restored first' });
    store.addKeyResult('n1');
    store.updateKeyResult('n1', { statement: 'Restored added' });
    store.rollbackTo(point);
    expect(store.draftObjective()).toBe(before.objective);
    expect(store.draftKeyResults()).toEqual(before.krs);
    expect(store.canRedo()).toBe(false);
    expect(store.isDirty()).toBe(true);
  });

  it('an unknown checkpoint does nothing', () => {
    const store = new EditModeStore();
    store.enterEditMode('Goal', [{ id: 'a', statement: 'First' }]);
    store.updateObjective('Changed');
    store.rollbackTo(99);
    expect(store.draftObjective()).toBe('Changed');
  });
});

/**
 * #119 (decision.md 12-09 A/B/C/D, spec §3.9 / §3.9b): delete and move are draft steps of the text
 * edit. They only reach the database with 保存, 取消 drops them, and each is one undo step.
 */
describe('#119 delete / move key results in the text edit (§3.9b)', () => {
  const three = [
    { id: 'a', statement: 'First' },
    { id: 'b', statement: 'Second' },
    { id: 'c', statement: 'Third' },
  ];
  let store: EditModeStore;
  let now: number;
  const ids = (): string[] => store.draftKeyResults().map((kr) => kr.id);

  beforeEach(() => {
    now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    store = new EditModeStore();
    store.enterEditMode('Objective', three, 'okr-1');
  });

  afterEach(() => jest.restoreAllMocks());

  it('delete drops the key result from the draft, is dirty and is one undo step', () => {
    expect(store.deleteKeyResult('b')).toBe(true);
    expect(ids()).toEqual(['a', 'c']);
    expect(store.isDirty()).toBe(true);
    store.undo();
    expect(ids()).toEqual(['a', 'b', 'c']);
    store.redo();
    expect(ids()).toEqual(['a', 'c']);
  });

  it('at least one key result stays: deleting the last one does nothing', () => {
    store.deleteKeyResult('a');
    store.deleteKeyResult('b');
    expect(store.deleteKeyResult('c')).toBe(false);
    expect(ids()).toEqual(['c']);
    expect(store.deleteKeyResult('missing')).toBe(false);
  });

  it('two deletes in a row are two steps (never coalesced)', () => {
    store.deleteKeyResult('a');
    store.deleteKeyResult('b');
    store.undo();
    expect(ids()).toEqual(['b', 'c']);
  });

  it('move swaps with the neighbour, one step each; edges do nothing', () => {
    expect(store.moveKeyResult('a', -1)).toBe(false);
    expect(store.moveKeyResult('c', 1)).toBe(false);
    expect(store.moveKeyResult('missing', 1)).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.moveKeyResult('a', 1)).toBe(true);
    expect(ids()).toEqual(['b', 'a', 'c']);
    expect(store.moveKeyResult('a', 1)).toBe(true);
    expect(ids()).toEqual(['b', 'c', 'a']);
    store.undo();
    expect(ids()).toEqual(['b', 'a', 'c']);
    store.undo();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  it('dirty compares with the state on entering edit: delete then undo is not dirty', () => {
    store.deleteKeyResult('b');
    store.undo();
    expect(store.isDirty()).toBe(false);
  });

  it('dirty compares with the state on entering edit: up then down is not dirty', () => {
    store.moveKeyResult('b', -1);
    expect(store.isDirty()).toBe(true);
    store.moveKeyResult('b', 1);
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(store.isDirty()).toBe(false);
  });

  it('cancel drops deletes and moves', () => {
    store.deleteKeyResult('a');
    store.moveKeyResult('c', -1);
    store.cancelEdits();
    expect(store.originalKeyResults().map((kr) => kr.id)).toEqual(['a', 'b', 'c']);
    store.toggleEditMode();
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(store.isDirty()).toBe(false);
  });

  it('save writes the draft order without the deleted key result', () => {
    store.deleteKeyResult('a');
    store.moveKeyResult('c', -1);
    expect(store.saveEdits().keyResults.map((kr) => kr.id)).toEqual(['c', 'b']);
  });

  it('N undos and N redos walk text, delete and move steps exactly', () => {
    store.updateKeyResult('a', { statement: 'First!' });
    store.deleteKeyResult('b');
    store.moveKeyResult('c', -1);
    const states: string[] = [];
    const snap = (): string =>
      store
        .draftKeyResults()
        .map((kr) => kr.id + ':' + kr.statement)
        .join(',');
    states.push(snap());
    for (let i = 0; i < 3; i++) {
      store.undo();
      states.push(snap());
    }
    expect(states).toEqual([
      'c:Third,a:First!',
      'a:First!,c:Third',
      'a:First!,b:Second,c:Third',
      'a:First,b:Second,c:Third',
    ]);
    expect(store.canUndo()).toBe(false);
    for (let i = 0; i < 3; i++) store.redo();
    expect(snap()).toBe('c:Third,a:First!');
    expect(store.canRedo()).toBe(false);
  });

  it('reorderKeyResults (draft restore) puts the given order, one step; same order does nothing', () => {
    expect(store.reorderKeyResults(['a', 'b', 'c'])).toBe(false);
    expect(store.reorderKeyResults(['c', 'x', 'a'])).toBe(true);
    expect(ids()).toEqual(['c', 'a', 'b']);
    store.undo();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  describe('section D: a save that writes removed_at clears the whole history', () => {
    it('(1) delete + save: undo and redo are both disabled afterwards', () => {
      store.deleteKeyResult('b');
      store.saveEdits();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(store.originalKeyResults().map((kr) => kr.id)).toEqual(['a', 'c']);
    });

    it('(2) text + delete in one save: the text steps are cleared too', () => {
      store.updateKeyResult('a', { statement: 'First!' });
      store.deleteKeyResult('b');
      store.saveEdits();
      store.toggleEditMode();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(store.draftKeyResults()[0].statement).toBe('First!');
    });

    it('(3) text and reorder saves keep the history; undo restores and is dirty again', () => {
      store.updateKeyResult('a', { statement: 'First!' });
      store.moveKeyResult('c', -1);
      store.saveEdits();
      store.toggleEditMode();
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(ids()).toEqual(['a', 'b', 'c']);
      expect(store.isDirty()).toBe(true);
      store.undo();
      expect(store.draftKeyResults()[0].statement).toBe('First');
      expect(store.isDirty()).toBe(true);
    });

    it('(3) text-only and reorder-only saves keep the history as well', () => {
      store.updateKeyResult('a', { statement: 'First!' });
      store.saveEdits();
      expect(store.canUndo()).toBe(true);
      store.toggleEditMode();
      store.moveKeyResult('b', 1);
      store.saveEdits();
      expect(store.canUndo()).toBe(true);
    });

    it('(4) a delete undone before saving does not count: history kept, nothing removed', () => {
      store.updateKeyResult('a', { statement: 'First!' });
      store.deleteKeyResult('b');
      store.undo();
      const saved = store.saveEdits();
      expect(saved.keyResults.map((kr) => kr.id)).toEqual(['a', 'b', 'c']);
      expect(store.canUndo()).toBe(true);
    });

    it('(a) add, delete it again, save: nothing written as removed, history kept', () => {
      store.addKeyResult('new-1');
      store.deleteKeyResult('new-1');
      const saved = store.saveEdits();
      expect(saved.keyResults.map((kr) => kr.id)).toEqual(['a', 'b', 'c']);
      expect(store.canUndo()).toBe(true);
    });
  });
});
