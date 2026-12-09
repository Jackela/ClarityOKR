import type { ResolvedDraftRow } from '@clarityokr/contracts';

import { deleteOrderTarget, draftLine, noteFocusId, textEditDraftRows } from './draft-restore';

/** #119 S3§12.7z delete / order draft rows on the renderer side (one test per branch). */
describe('#119 S3§12.7z delete / order drafts (renderer)', () => {
  const originals = [
    { id: 'a', statement: 'A' },
    { id: 'b', statement: 'B' },
    { id: 'c', statement: 'C' },
  ];
  const editor = (draft: { id: string; statement: string }[]) => ({
    isEditing: () => true,
    isDirty: () => true,
    originalObjective: () => 'O',
    draftObjective: () => 'O',
    originalKeyResults: () => originals,
    draftKeyResults: () => draft,
  });

  it('a deleted saved key result → one deletedKr row; no order row when the rest keeps its order', () => {
    expect(textEditDraftRows(editor([originals[0], originals[2]]), 'o1')).toEqual([
      { kind: 'deletedKr', okrId: 'o1', krIds: ['b'] },
    ]);
  });

  it('a moved key result → one krOrder row with the saved order as base', () => {
    expect(textEditDraftRows(editor([originals[1], originals[0], originals[2]]), 'o1')).toEqual([
      { kind: 'krOrder', okrId: 'o1', base: ['a', 'b', 'c'], order: ['b', 'a', 'c'] },
    ]);
  });

  it('delete + move + added: added row, delete row and order row (added ones placed as drafted)', () => {
    const rows = textEditDraftRows(
      editor([{ id: 'n1', statement: 'N' }, originals[2], originals[0]]),
      'o1',
    );
    expect(rows.map((r) => r.kind)).toEqual(['addedKr', 'deletedKr', 'krOrder']);
    expect(rows[2]).toEqual({
      kind: 'krOrder',
      okrId: 'o1',
      base: ['a', 'b', 'c'],
      order: ['n1', 'c', 'a'],
    });
  });

  it('an added key result deleted again leaves no row at all (never saved)', () => {
    const e = { ...editor(originals), isDirty: () => false };
    expect(textEditDraftRows(e, 'o1')).toEqual([]);
  });

  it('bar lines: 「{title}」删掉 {n} 个关键结果的操作 / 「{title}」调整过的关键结果顺序, both may wrap', () => {
    const del = draftLine({
      key: 'deletedKr:o1',
      row: { kind: 'deletedKr', okrId: 'o1', krIds: Array.from({ length: 12 }, (_, i) => 'k' + i) },
      okrTitle: '一个非常非常长的目标标题用来截断',
    } as ResolvedDraftRow);
    expect(del.full).toBe('「一个非常非常长的目标标题用来截断」删掉 12 个关键结果的操作');
    expect(del.visible).toBe('「一个非常非常长的目…」删掉 12 个关键结果的操作');
    expect(del.wrap).toEqual({
      before: '「一个非常非常长的目…」删掉 ',
      count: '12 个',
      after: '关键结果的操作',
    });
    const order = draftLine({
      key: 'krOrder:o1',
      row: { kind: 'krOrder', okrId: 'o1', base: ['a', 'b'], order: ['b', 'a'] },
      okrTitle: '短标题',
    } as ResolvedDraftRow);
    expect(order.full).toBe('「短标题」调整过的关键结果顺序');
    expect(order.wrap).toBe(true);
  });

  describe('deleteOrderTarget (S3§12.3 at 恢复 time)', () => {
    it('delete row: none of them saved now → saved (void); some still there → untouched / dirty', () => {
      const row = { kind: 'deletedKr' as const, okrId: 'o1', krIds: ['a'] };
      expect(deleteOrderTarget(row, ['b', 'c'], false)).toBe('saved');
      expect(deleteOrderTarget(row, ['a', 'b'], false)).toBe('untouched');
      expect(deleteOrderTarget(row, ['a', 'b'], true)).toBe('dirty');
    });

    it('order row: the saved order changed → saved (void); unchanged → untouched; another OKR → by edits', () => {
      const row = { kind: 'krOrder' as const, okrId: 'o1', base: ['a', 'b'], order: ['b', 'a'] };
      expect(deleteOrderTarget(row, ['b', 'a'], false)).toBe('saved');
      expect(deleteOrderTarget(row, ['a', 'b'], false)).toBe('untouched');
      expect(deleteOrderTarget(row, null, true)).toBe('dirty');
    });
  });

  it('focus after 恢复: objective, else the first KR text, else the 「关键结果」 heading', () => {
    expect(noteFocusId(true, 'k1')).toBe('edit-objective');
    expect(noteFocusId(false, 'k1')).toBe('edit-kr-k1');
    expect(noteFocusId(false, undefined)).toBe('edit-krs-heading');
  });
});
