/**
 * Characterization tests (golden master) for the two longest OKR store write paths, written
 * BEFORE they are split into smaller functions: `syncObjective` (upsertSyncedObjective) and
 * `importObjectives` (insertImportedObjectives). They pin the exact rows each path writes
 * (ids replaced by stable labels), so a pure refactor must leave the snapshots unchanged.
 */
import BetterSqlite3 from 'better-sqlite3';
import type { Database } from 'better-sqlite3';
import { ValidationError } from '@clarityokr/contracts';
import { OkrStore, applySchema } from '../../../../app/main/src/persistence/okr-store/index.js';
import type { ImportObjectiveInput } from '../../../../app/main/src/persistence/okr-store/okr-store-types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Every row of the OKR tables, with generated UUIDs replaced by labels in first-seen order. */
function dump(db: Database): Record<string, unknown[]> {
  const labels = new Map<string, string>();
  const label = (value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    if (UUID.test(value)) {
      if (!labels.has(value)) labels.set(value, `<uuid-${labels.size + 1}>`);
      return labels.get(value);
    }
    if (value.startsWith('[')) {
      // review snapshots: JSON with key result ids inside
      return JSON.stringify(
        (JSON.parse(value) as Array<Record<string, unknown>>).map((item) =>
          Object.fromEntries(Object.entries(item).map(([k, v]) => [k, label(v)])),
        ),
      );
    }
    return value;
  };
  const table = (name: string, order: string): unknown[] =>
    (
      db.prepare(`SELECT * FROM ${name} ORDER BY ${order}`).all() as Array<Record<string, unknown>>
    ).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, label(v)])));
  return {
    objectives: table('objectives', 'rowid'),
    key_results: table('key_results', 'rowid'),
    progress_entries: table('progress_entries', 'id'),
    reviews: table('reviews', 'rowid'),
  };
}

describe('OkrStore write paths: characterization (before the refactor)', () => {
  let db: Database;
  let store: OkrStore;
  let now: Date;
  const at = (iso: string): void => {
    now = new Date(iso);
  };

  beforeEach(() => {
    db = new BetterSqlite3(':memory:');
    applySchema(db);
    at('2026-11-01T00:00:00.000Z');
    store = new OkrStore(db, () => now);
  });
  afterEach(() => db.close());

  describe('syncObjective', () => {
    it.each([
      ['an empty title', { id: 'o1', title: '  ', keyResults: [] }, 'Objective must not be empty'],
      [
        'a malformed period',
        { id: 'o1', title: 'T', period: '2026-Q5' as never, keyResults: [] },
        'Period must look like 2026-Q4',
      ],
      [
        'an empty key result',
        { id: 'o1', title: 'T', keyResults: [{ id: 'k1', statement: ' ' }] },
        'Key result must not be empty',
      ],
      [
        'duplicate key result ids',
        {
          id: 'o1',
          title: 'T',
          keyResults: [
            { id: 'k1', statement: 'a' },
            { id: 'k1', statement: 'b' },
          ],
        },
        'Key result ids must be unique',
      ],
    ])('rejects %s and writes nothing', (_what, input, message) => {
      expect(() => store.syncObjective(input)).toThrow(new ValidationError(message));
      expect(dump(db)).toEqual({
        objectives: [],
        key_results: [],
        progress_entries: [],
        reviews: [],
      });
    });

    it('inserts, then updates, reorders, adds, removes and restores key results', () => {
      store.syncObjective({
        id: 'o1',
        title: 'First',
        period: '2026-Q4',
        sourceSessionId: null,
        createdAt: '2026-10-31T00:00:00.000Z',
        keyResults: [
          { id: 'k1', statement: 'one', successMetric: 'm1' },
          { id: 'k2', statement: 'two', successMetric: '  ' },
          { id: 'k3', statement: 'three' },
        ],
      });
      const afterInsert = dump(db);
      store.setProgress('k1', { value: 40, status: 'in_progress' });

      at('2026-11-02T00:00:00.000Z');
      // title changes, period omitted (kept), k3 dropped (removed), k2 moves up, k4 is new
      store.syncObjective({
        id: 'o1',
        title: 'Second',
        keyResults: [
          { id: 'k2', statement: 'two!', successMetric: 'm2' },
          { id: 'k1', statement: 'one', successMetric: 'm1' },
          { id: 'k4', statement: 'four', successMetric: null },
        ],
      });
      const afterUpdate = dump(db);

      at('2026-11-03T00:00:00.000Z');
      // period cleared, k3 restored, k4 dropped; the already-removed k3 row is reused
      store.syncObjective({
        id: 'o1',
        title: 'Second',
        period: null,
        keyResults: [
          { id: 'k3', statement: 'three again' },
          { id: 'k1', statement: 'one' },
          { id: 'k2', statement: 'two!' },
        ],
      });
      const afterRestore = dump(db);

      at('2026-11-04T00:00:00.000Z');
      // k4 is still absent: an already-removed row keeps its removed_at and updated_at
      store.syncObjective({
        id: 'o1',
        title: 'Second',
        keyResults: [
          { id: 'k3', statement: 'three again' },
          { id: 'k1', statement: 'one' },
          { id: 'k2', statement: 'two!' },
        ],
      });
      expect({ afterInsert, afterUpdate, afterRestore, afterRepeat: dump(db) }).toMatchSnapshot();
    });

    it('pins a newly created objective only when it is new', () => {
      store.syncObjective({ id: 'o1', title: 'A', keyResults: [{ id: 'a1', statement: 'x' }] });
      at('2026-11-02T00:00:00.000Z');
      store.syncObjective({ id: 'o2', title: 'B', keyResults: [{ id: 'b1', statement: 'y' }] });
      store.pinObjective('o1');
      at('2026-11-03T00:00:00.000Z');
      store.syncObjective({ id: 'o2', title: 'B2', keyResults: [{ id: 'b1', statement: 'y' }] });
      expect(dump(db).objectives).toMatchSnapshot();
    });
  });

  describe('importObjectives', () => {
    const okr = (title: string, pinned: boolean): ImportObjectiveInput => ({
      objective: {
        title,
        period: '2026-Q3',
        pinned,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-20T00:00:00.000Z',
      },
      keyResults: [
        {
          id: 'old-k1',
          statement: 'kept',
          successMetric: 'metric',
          progress: 50,
          status: 'in_progress',
          removedAt: null,
        },
        {
          id: 'old-k2',
          statement: 'removed',
          successMetric: '',
          progress: null,
          status: 'not_started',
          removedAt: '2026-07-10T00:00:00.000Z',
        },
      ],
      progressEntries: [
        // out of id order on purpose: written by id, and the revert points at entry 3
        {
          id: 7,
          krId: 'old-k1',
          kind: 'revert',
          value: 20,
          status: 'in_progress',
          revertsEntryId: 3,
          recordedAt: '2026-07-05T00:00:00.000Z',
        },
        {
          id: 3,
          krId: 'old-k1',
          kind: 'set',
          value: 50,
          status: 'in_progress',
          revertsEntryId: null,
          recordedAt: '2026-07-04T00:00:00.000Z',
        },
        {
          id: 1,
          krId: 'old-k1',
          kind: 'set',
          value: 20,
          status: 'in_progress',
          revertsEntryId: null,
          recordedAt: '2026-07-03T00:00:00.000Z',
        },
      ],
      review: {
        wentWell: 'w',
        fellShort: 'f',
        nextSteps: 'n',
        snapshot: [
          {
            krId: 'old-k1',
            statement: 'kept',
            successMetric: 'metric',
            progress: 50,
            status: 'in_progress',
            removed: false,
            extra: 'dropped',
          } as never,
        ],
        savedAt: '2026-07-21T00:00:00.000Z',
        snapshotAt: '2026-07-21T00:00:00.000Z',
      },
    });

    it('writes new rows with remapped ids; only the first pinned OKR keeps its pin', () => {
      const ids = store.importObjectives([
        { input: okr('A', true), title: 'A (imported)' },
        { input: { ...okr('B', true), review: null }, title: 'B' },
      ]);
      expect(ids).toHaveLength(2);
      expect(dump(db)).toMatchSnapshot();
    });

    it('keeps no pin when an OKR is already pinned', () => {
      store.createObjective({ title: 'Existing', keyResults: [{ statement: 'e' }] });
      const [existing] = store.listObjectives();
      store.pinObjective(existing!.id);
      store.importObjectives([{ input: okr('A', true), title: 'A' }]);
      expect(
        db.prepare('SELECT title, pinned FROM objectives ORDER BY rowid').all() as unknown[],
      ).toEqual([
        { title: 'Existing', pinned: 1 },
        { title: 'A', pinned: 0 },
      ]);
    });

    it.each([
      [
        'an unknown key result',
        (input: ImportObjectiveInput): ImportObjectiveInput => ({
          ...input,
          progressEntries: [{ ...input.progressEntries[2]!, krId: 'nope' }],
        }),
        'Unknown key result reference',
      ],
      [
        'an unknown reverted entry',
        (input: ImportObjectiveInput): ImportObjectiveInput => ({
          ...input,
          progressEntries: [input.progressEntries[0]!],
        }),
        'Unknown progress entry reference',
      ],
      [
        'an unknown snapshot key result',
        (input: ImportObjectiveInput): ImportObjectiveInput => ({
          ...input,
          review: { ...input.review!, snapshot: [{ ...input.review!.snapshot[0]!, krId: 'nope' }] },
        }),
        'Unknown key result reference',
      ],
    ])('rejects %s and writes none of the OKRs', (_what, breakIt, message) => {
      expect(() =>
        store.importObjectives([
          { input: okr('fine', false), title: 'fine' },
          { input: breakIt(okr('broken', false)), title: 'broken' },
        ]),
      ).toThrow(new ValidationError(message));
      expect(dump(db)).toEqual({
        objectives: [],
        key_results: [],
        progress_entries: [],
        reviews: [],
      });
    });
  });
});
