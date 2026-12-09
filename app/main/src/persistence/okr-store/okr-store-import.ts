/** Import write path of the OKR store (#49) (split from okr-store.ts, #164). */

import { randomUUID } from 'node:crypto';
import type { Database, Statement } from 'better-sqlite3';

import { ValidationError, type ReviewKrSnapshot } from '@clarityokr/contracts';

import { normalizeSuccessMetric } from './okr-store-rows.js';
import type { ImportObjectiveInput } from './okr-store-types.js';

/** Prepared statements shared by every imported OKR of one batch. */
interface ImportStatements {
  insertObjective: Statement;
  insertKr: Statement;
  insertEntry: Statement;
  insertReview: Statement;
  hasPinned: Statement;
}

function prepareImportStatements(db: Database): ImportStatements {
  return {
    insertObjective: db.prepare(
      `INSERT INTO objectives (id, title, period, pinned, source_session_id, created_at, updated_at)
   VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    ),
    insertKr: db.prepare(
      `INSERT INTO key_results
     (id, objective_id, position, statement, success_metric, progress, status, removed_at, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertEntry: db.prepare(
      `INSERT INTO progress_entries (kr_id, kind, value, status, reverts_entry_id, recorded_at)
   VALUES (?, ?, ?, ?, ?, ?)`,
    ),
    insertReview: db.prepare(
      `INSERT INTO reviews (objective_id, went_well, fell_short, next_steps, snapshot, saved_at, snapshot_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    hasPinned: db.prepare('SELECT 1 FROM objectives WHERE pinned = 1 LIMIT 1'),
  };
}

/** Maps a key result id from the file to its new id; unknown ids are rejected. */
type KrIdMapper = (oldId: string) => string;

/** Inserts the key results under a new id each and returns the old → new id mapper. */
function insertImportedKeyResults(
  statements: ImportStatements,
  objectiveId: string,
  input: ImportObjectiveInput,
): KrIdMapper {
  const { objective } = input;
  const krIds = new Map<string, string>();
  input.keyResults.forEach((kr, position) => {
    const krId = randomUUID();
    krIds.set(kr.id, krId);
    statements.insertKr.run(
      krId,
      objectiveId,
      position,
      kr.statement,
      normalizeSuccessMetric(kr.successMetric),
      kr.progress,
      kr.status,
      kr.removedAt,
      objective.createdAt,
      kr.removedAt ?? objective.updatedAt,
    );
  });
  return (old: string): string => {
    const mapped = krIds.get(old);
    if (mapped === undefined) throw new ValidationError('Unknown key result reference');
    return mapped;
  };
}

/** Inserts progress entries in file id order so a revert can point at its new entry id. */
function insertImportedProgressEntries(
  statements: ImportStatements,
  entries: ImportObjectiveInput['progressEntries'],
  mapKr: KrIdMapper,
): void {
  const entryIds = new Map<number, number>();
  [...entries]
    .sort((a, b) => a.id - b.id)
    .forEach((entry) => {
      const reverts = entry.revertsEntryId === null ? null : entryIds.get(entry.revertsEntryId);
      if (reverts === undefined) throw new ValidationError('Unknown progress entry reference');
      const result = statements.insertEntry.run(
        mapKr(entry.krId),
        entry.kind,
        entry.value,
        entry.status,
        reverts,
        entry.recordedAt,
      );
      entryIds.set(entry.id, Number(result.lastInsertRowid));
    });
}

function insertImportedReview(
  statements: ImportStatements,
  objectiveId: string,
  review: NonNullable<ImportObjectiveInput['review']>,
  mapKr: KrIdMapper,
): void {
  // Field by field: nothing from the file beyond the known keys is stored.
  const snapshot: ReviewKrSnapshot[] = review.snapshot.map((item) => ({
    krId: mapKr(item.krId),
    statement: item.statement,
    successMetric: item.successMetric,
    progress: item.progress,
    status: item.status,
    removed: item.removed,
  }));
  statements.insertReview.run(
    objectiveId,
    review.wentWell,
    review.fellShort,
    review.nextSteps,
    JSON.stringify(snapshot),
    review.savedAt,
    review.snapshotAt,
  );
}

/** Writes one imported OKR under a new id and returns that id. */
function insertImportedObjective(
  statements: ImportStatements,
  input: ImportObjectiveInput,
  title: string,
): string {
  const { objective } = input;
  const id = randomUUID();
  const pinned = objective.pinned && statements.hasPinned.get() === undefined ? 1 : 0;
  statements.insertObjective.run(
    id,
    title,
    objective.period,
    pinned,
    objective.createdAt,
    objective.updatedAt,
  );
  const mapKr = insertImportedKeyResults(statements, id, input);
  insertImportedProgressEntries(statements, input.progressEntries, mapKr);
  if (input.review !== null) {
    insertImportedReview(statements, id, input.review, mapKr);
  }
  return id;
}

/** Body of `OkrStore.importObjectives`: see that method for the contract. */
export function insertImportedObjectives(
  db: Database,
  items: ReadonlyArray<{ input: ImportObjectiveInput; title: string }>,
): string[] {
  const statements = prepareImportStatements(db);
  const run = db.transaction((): string[] =>
    items.map(({ input, title }) => insertImportedObjective(statements, input, title)),
  );
  return run();
}
