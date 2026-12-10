import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, realpath, rm, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

class RehearsalFailure extends Error {}

const examples = [
  'srd51:2014:item:staff-of-power',
  'srd51:2014:item:plate-armor-of-etherealness',
  'srd51:2014:monster:giant-owl',
];

async function standaloneBackupInfo(backup) {
  const file = await stat(backup, { bigint: true });
  assert.ok(file.isFile() && file.size > 0n, 'A complete backup file is required');
  assert.equal(file.nlink, 1n, 'Backup must have a single filesystem link');
  for (const extension of ['-wal', '-journal']) {
    const sidecar = await stat(backup + extension).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    assert.ok(!sidecar || sidecar.size === 0, 'Backup has a pending SQLite journal');
  }
  return [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs];
}

function verifyIntegrity(db) {
  const integrity = db.prepare('PRAGMA integrity_check').all();
  assert.ok(integrity.length === 1 && integrity[0].integrity_check === 'ok', 'SQLite integrity check failed');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0, 'Foreign-key check failed');
}

function digest(value) {
  const json = JSON.stringify(value, (_, field) => (
    typeof field === 'bigint' ? { integer: String(field) } : field
  ));
  return createHash('sha256').update(json).digest('hex');
}

function snapshot(db, excludedCatalogIds = new Set()) {
  const schema = db.prepare('SELECT name, type, sql FROM sqlite_schema ORDER BY name').all();
  const tables = schema.filter(row => row.type === 'table').map(({ name }) => {
    const statement = db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"');
    statement.setReadBigInts(true);
    const rows = [];
    for (const row of statement.iterate()) {
      if (name === 'catalog_entries' && excludedCatalogIds.has(row.id)) continue;
      rows.push(digest(row));
    }
    return { name, count: rows.length, digest: digest(rows.sort()) };
  });
  return { schema: digest(schema), tables };
}

function guarded(message, operation) {
  try {
    return operation();
  } catch {
    // SQLite errors and JSON fragments may contain private values from the backup.
    throw new RehearsalFailure(message);
  }
}

function verifyReader(reader, reviewedEntries, byId, verifyIndexedSpells) {
  for (const entry of reviewedEntries) {
    const actual = guarded('Reviewed entry failed to open', () => reader.lookup(new URLSearchParams({ id: entry.id })).entry);
    assert.ok(isDeepStrictEqual(actual, entry), 'A reviewed entry changed');
  }
  for (const id of examples) {
    const entry = byId.get(id);
    const results = guarded('Public catalogue search failed', () => reader.search(
      new URLSearchParams({ kind: entry.kind, q: entry.name.en }),
    ));
    assert.ok(results.entries.some(candidate => candidate.id === id), 'Public example missing from search results');
  }
  return guarded('Indexed spells are missing or have changed', () => verifyIndexedSpells(reader));
}

async function main() {
  const [releaseRoot, rollbackRoot, backupFile, ...extra] = process.argv.slice(2);
  if (!releaseRoot || !rollbackRoot || !backupFile || extra.length
    || ![releaseRoot, rollbackRoot, backupFile].every(isAbsolute)) {
    throw new RehearsalFailure('Usage: node scripts/rehearse-published-catalog-additions.mjs ABSOLUTE_RELEASE_DIRECTORY ABSOLUTE_ROLLBACK_DIRECTORY ABSOLUTE_BACKUP_FILE');
  }

  const load = (root, path) => import(pathToFileURL(join(root, path)));
  const { privateDatabaseBackup } = await load(releaseRoot, 'scripts/private-backup.mjs');
  const { bundledCatalog } = await load(releaseRoot, 'server/bundled-catalog.mjs');
  const { createCatalog, validateCatalog, isReviewedCatalogEntry } = await load(releaseRoot, 'server/catalog.mjs');
  const { createCatalog: createRollbackCatalog, isReviewedCatalogEntry: isReviewedRollbackEntry } =
    await load(rollbackRoot, 'server/catalog.mjs');
  const { assertPlayableIndexedSpells } = await load(releaseRoot, 'tests/playable-indexed-spell-coverage-2014.mjs');
  const verifiedSpellCounts = [46, 79, 88, 74, 53, 62, 48, 28, 24, 22];
  const verifyIndexedSpells = (reader) => assertPlayableIndexedSpells(reader, verifiedSpellCounts);
  const { bundle, version } = bundledCatalog();
  const entries = validateCatalog(bundle);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'skaz-catalog-rehearsal-'));
  const stagedBackup = join(temporaryDirectory, 'backup.sqlite');
  const restored = join(temporaryDirectory, 'restored.sqlite');
  let original;
  let copy;

  try {
    // Even a read-only SQLite connection may create sidecars for a WAL-mode file.
    // Open only a private copy of the complete backup.
    const source = await realpath(backupFile);
    const originalInfo = await standaloneBackupInfo(source);
    await copyFile(source, stagedBackup);
    assert.deepEqual(await standaloneBackupInfo(source), originalInfo, 'Backup changed during staging');
    original = new DatabaseSync(stagedBackup, { readOnly: true });
    original.exec('PRAGMA query_only=ON; BEGIN;');
    verifyIntegrity(original);
    const before = snapshot(original);
    await privateDatabaseBackup(stagedBackup, restored);
    copy = new DatabaseSync(restored);
    copy.exec('PRAGMA foreign_keys=ON');
    assert.ok(isDeepStrictEqual(snapshot(copy), before), 'The restored copy differs from the original backup');

    const installed = new Set(copy.prepare('SELECT id FROM catalog_entries').all().map(row => row.id));
    const additions = entries.filter(entry => !installed.has(entry.id));
    const additionIds = new Set(additions.map(entry => entry.id));
    assert.ok(additions.every(entry => ['item', 'monster'].includes(entry.kind)),
      'Expected additions consist only of items and stat blocks');
    const catalog = createCatalog(copy);
    const changes = () => copy.prepare('SELECT total_changes() AS count').get().count;
    const start = changes();

    const preview = guarded('Bundled preview encountered a collision or missing link', () => catalog.previewBundled());
    assert.equal(preview.added, additions.length);
    assert.equal(preview.updated, 0, 'This rehearsal supports additions only');
    assert.throws(() => catalog.installBundled({ version: '0'.repeat(64) }), { status: 409 });
    assert.equal(changes(), start, 'Preview or a stale version caused writes');
    assert.ok(isDeepStrictEqual(snapshot(copy), before), 'Preview changed restored data');

    // The usual import performs the link and identity checks in one transaction
    // and does not permit any existing ID to be overwritten.
    const install = () => guarded('Strict bundled import encountered a collision or missing link',
      () => catalog.importEntries(bundle, { apply: true }));
    const first = install();
    assert.equal(first.added, additions.length);
    assert.equal(first.total, installed.size + first.added);
    assert.ok(isDeepStrictEqual(snapshot(copy, additionIds), before), 'Existing rows or schema changed');
    const after = snapshot(copy);
    const repeat = install();
    assert.equal(repeat.added, 0);
    assert.equal(repeat.unchanged, entries.length);
    assert.equal(changes() - start, additions.length, 'Install caused extra writes');

    const currentReader = createCatalog(copy, { visible: isReviewedCatalogEntry });
    const rollbackReader = createRollbackCatalog(copy, { visible: isReviewedRollbackEntry });
    const currentSpells = verifyReader(currentReader, additions, byId, verifyIndexedSpells);
    verifyReader(rollbackReader, additions, byId, verifyIndexedSpells);
    verifyIntegrity(copy);
    assert.ok(isDeepStrictEqual(snapshot(copy), after), 'A repeat or rollback check changed restored data');
    console.log(JSON.stringify({
      bundleVersion: version,
      tables: before.tables.length,
      previousTotal: installed.size,
      outsideBundle: installed.size - preview.unchanged,
      itemsAdded: additions.filter(entry => entry.kind === 'item').length,
      statBlocksAdded: additions.filter(entry => entry.kind === 'monster').length,
      total: first.total,
      repeatAdded: repeat.added,
      verifiedSpells: currentSpells.length,
      throughFifth: currentSpells.filter(({ card }) => card.spell.level <= 5).length,
    }));
  } finally {
    copy?.close();
    original?.close();
    for (const file of [stagedBackup, restored]) {
      for (const extension of ['', '-wal', '-shm', '-journal']) {
        await rm(file + extension, { force: true });
      }
    }
    await rmdir(temporaryDirectory);
  }
}

await main().catch(error => {
  const reportable = error instanceof RehearsalFailure || error instanceof assert.AssertionError;
  console.error(reportable ? error.message : 'Catalogue rehearsal failed while preparing or reading the backup');
  process.exitCode = 1;
});
