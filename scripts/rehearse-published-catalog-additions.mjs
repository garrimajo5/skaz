import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, realpath, rm, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual, parseArgs } from 'node:util';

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

function rehearsalOptions() {
  const usage = 'Usage: node scripts/rehearse-published-catalog-additions.mjs ABSOLUTE_RELEASE_DIRECTORY ABSOLUTE_ROLLBACK_DIRECTORY ABSOLUTE_BACKUP_FILE [--supplemental FILE.json] [--backlink ORIGIN=TARGET] [--visible-on-rollback ID]';
  const { positionals, values } = guarded(usage, () => parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      supplemental: { type: 'string', multiple: true },
      backlink: { type: 'string', multiple: true },
      'visible-on-rollback': { type: 'string', multiple: true },
    },
  }));
  const files = values.supplemental ?? [];
  const backlinks = (values.backlink ?? []).map(pair => pair.split('='));
  const visibleIds = values['visible-on-rollback'] ?? [];
  const validId = value => /^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
  if (positionals.length !== 3 || !positionals.every(isAbsolute)
    || files.some(file => !/^[a-z0-9][a-z0-9-]*\.json$/.test(file))
    || new Set(files).size !== files.length || (!files.length && (backlinks.length || visibleIds.length))
    || backlinks.some(pair => pair.length !== 2 || !pair.every(validId) || pair[0] === pair[1])
    || new Set(values.backlink).size !== backlinks.length
    || !visibleIds.every(validId) || new Set(visibleIds).size !== visibleIds.length) {
    throw new RehearsalFailure(usage);
  }
  const [releaseRoot, rollbackRoot, backupFile] = positionals;
  return { releaseRoot, rollbackRoot, backupFile, files, backlinks, visibleIds };
}

async function selectedBundle(releaseRoot, files, validateCatalog) {
  const catalogRoot = join(await realpath(releaseRoot), 'catalog');
  if (await realpath(catalogRoot) !== catalogRoot) throw new RehearsalFailure('The catalogue directory must be inside the release');
  const entries = [];
  for (const file of files) {
    const path = join(catalogRoot, file);
    if (await realpath(path) !== path || !(await stat(path)).isFile()) {
      throw new RehearsalFailure('A supplemental package must be a regular catalogue file');
    }
    const contents = await readFile(path, 'utf8');
    entries.push(...guarded('Invalid supplemental package', () => validateCatalog(JSON.parse(contents))));
  }
  return { schemaVersion: 1, entries };
}

const lookup = (reader, id) => reader.lookup(new URLSearchParams({ id }));

function hasSearchHint(reader, entry) {
  const { id, kind, name } = entry;
  const search = guarded('Reviewed backlink search failed', () => reader.search(new URLSearchParams({ kind, q: name.en })));
  assert.ok(search.entries.some(result => result.id === id), 'Backlink origin missing from search results');
  return search.relatedHints?.includes(id) ?? false;
}

function verifySupplementalRoutes(current, rollback, entries, backlinks, visibleIds) {
  for (const card of entries) {
    const found = guarded('Reviewed supplemental card failed to open', () => lookup(current, card.id));
    const links = found.related.map(({ id }) => id);
    assert.ok(card.links.every(id => links.includes(id)), 'A reviewed supplemental link is missing');
    const visibleInRollback = visibleIds.has(card.id);
    for (const q of Object.values(card.name)) {
      const results = guarded('Reviewed supplemental search failed', () => current.search(new URLSearchParams({ kind: card.kind, q })));
      assert.ok(results.entries.some(({ id }) => id === card.id), 'A reviewed supplemental card is missing from search');
      const previous = guarded('Rollback supplemental search failed', () => rollback.search(new URLSearchParams({ kind: card.kind, q })));
      assert.equal(previous.entries.some(({ id }) => id === card.id), visibleInRollback,
        'Unexpected rollback supplemental search visibility');
    }
    if (!visibleInRollback) {
      assert.throws(() => lookup(rollback, card.id), { status: 404 }, 'Rollback exposes an unrecognized supplemental card');
    }
  }
  for (const [origin, target] of backlinks) {
    const found = guarded('Reviewed backlink origin failed to open', () => lookup(current, origin));
    const links = found.related.map(({ id }) => id);
    assert.ok(!found.entry.links.includes(target) && links.filter(id => id === target).length === 1,
      'Expected one derived backlink');
    assert.ok(hasSearchHint(current, found.entry), 'Expected a search hint for the derived backlink');
    const original = guarded('Rollback backlink origin failed to open', () => lookup(rollback, origin));
    const visibleInRollback = visibleIds.has(target);
    assert.equal(original.related.some(({ id }) => id === target), visibleInRollback, 'Unexpected rollback backlink visibility');
    const hasDerivedLink = original.related.some(({ id }) => !original.entry.links.includes(id));
    assert.equal(hasSearchHint(rollback, original.entry), hasDerivedLink, 'Unexpected rollback search hint');
  }
}

async function main() {
  const { releaseRoot, rollbackRoot, backupFile, files, backlinks, visibleIds } = rehearsalOptions();
  const supplemental = files.length > 0;
  if (supplemental && await realpath(releaseRoot) === await realpath(rollbackRoot)) {
    throw new RehearsalFailure('The rollback must use a separate release directory');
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
  const { bundle: stock, version } = bundledCatalog();
  const bundle = supplemental ? await selectedBundle(releaseRoot, files, validateCatalog) : stock;
  const entries = guarded('Invalid catalogue selection', () => validateCatalog(bundle));
  const rollbackVisible = new Set(visibleIds);
  if (supplemental) {
    const ids = new Set(entries.map(({ id }) => id));
    assert.ok(entries.every(isReviewedCatalogEntry), 'A supplemental card does not match the reviewed catalogue');
    assert.ok(visibleIds.every(id => ids.has(id)), 'Rollback visibility must refer to a selected card');
    assert.ok(entries.every(entry => Boolean(isReviewedRollbackEntry(entry)) === rollbackVisible.has(entry.id)),
      'The rollback release disagrees with the declared card visibility');
  }
  const stockEntries = supplemental ? validateCatalog(stock) : entries;
  const byId = new Map(stockEntries.map(entry => [entry.id, entry]));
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
    if (!supplemental) {
      assert.ok(additions.every(entry => ['item', 'monster'].includes(entry.kind)),
        'Expected additions consist only of items and stat blocks');
    }
    const catalog = createCatalog(copy);
    const rollbackReader = createRollbackCatalog(copy, { visible: isReviewedRollbackEntry });
    for (const [origin, target] of backlinks) {
      assert.ok(entries.some(card => card.id === target && card.links.includes(origin)),
        'Backlink target must be an explicitly selected card with a forward link');
    }
    const changes = () => copy.prepare('SELECT total_changes() AS count').get().count;
    const start = changes();

    const preview = supplemental
      ? guarded('Supplemental preview encountered a collision or missing link', () => catalog.importEntries(bundle))
      : guarded('Bundled preview encountered a collision or missing link', () => catalog.previewBundled());
    assert.equal(preview.added, additions.length);
    assert.equal(preview.updated ?? 0, 0, 'This rehearsal supports additions only');
    if (!supplemental) {
      assert.throws(() => catalog.installBundled({ version: '0'.repeat(64) }), { status: 409 });
    }
    assert.equal(changes(), start, 'Preview or a stale version caused writes');
    assert.ok(isDeepStrictEqual(snapshot(copy), before), 'Preview changed restored data');

    // The usual import performs the link and identity checks in one transaction
    // and does not permit any existing ID to be overwritten.
    const importFailure = supplemental ? 'Strict supplemental import encountered a collision or missing link'
      : 'Strict bundled import encountered a collision or missing link';
    const install = () => guarded(importFailure,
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
    const currentSpells = verifyReader(currentReader, supplemental ? entries : additions, byId, verifyIndexedSpells);
    const rollbackEntries = supplemental ? entries.filter(entry => rollbackVisible.has(entry.id)) : additions;
    verifyReader(rollbackReader, rollbackEntries, byId, verifyIndexedSpells);
    if (supplemental) {
      verifySupplementalRoutes(currentReader, rollbackReader, entries, backlinks, rollbackVisible);
    }
    verifyIntegrity(copy);
    assert.ok(isDeepStrictEqual(snapshot(copy), after), 'A repeat or rollback check changed restored data');
    console.log(JSON.stringify({
      bundleVersion: version,
      tables: before.tables.length,
      previousTotal: installed.size,
      ...(supplemental ? { supplemental: {
        files,
        digest: digest({ schemaVersion: 1, entries: entries.toSorted((a, b) => a.id.localeCompare(b.id, 'en')) }),
        reviewedEntries: entries.length,
        added: additions.length,
        verifiedBacklinks: backlinks.length,
        visibleOnRollback: visibleIds.toSorted(),
        hiddenOnRollback: entries.filter(({ id }) => !rollbackVisible.has(id)).map(({ id }) => id).sort(),
      } }
        : { outsideBundle: installed.size - preview.unchanged }),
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
