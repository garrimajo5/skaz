import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog } from '../server/catalog.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts', 'rehearse-published-catalog-additions.mjs');
const source = name => JSON.parse(readFileSync(join(root, 'catalog', name + '.json'), 'utf8'));
const legacySpells = [
  'legacy-2014-greater-steed-forms', 'eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries',
  'eepc-2014-spell-summaries-2-5', 'phb-2014-low-circle-summaries', 'phb-2014-spell-summaries-2-5',
  'legacy-2014-cantrip-summaries', 'legacy-2014-first-circle-summaries',
  'legacy-2014-second-circle-summaries', 'legacy-2014-third-circle-summaries',
  'legacy-2014-fourth-circle-summaries', 'legacy-2014-fifth-circle-summaries',
  'legacy-2014-sixth-circle-summaries', 'legacy-2014-seventh-circle-summaries', 'legacy-2014-upper-circle-summaries',
];

const operationsFiles = [
  'legacy-2014-spelljammer-wildspace-operations',
  'legacy-2014-spelljammer-wildspace-temperature',
];
const operationsRoutes = [
  'srd51:2014:item:fishing-tackle=legacy:2014:mechanic:spelljammer-astral-fishing',
  'srd51:2014:spell:mending=legacy:2014:mechanic:spelljammer-ship-repairs',
  'legacy:2014:mechanic:spelljammer-helm-and-pilots=legacy:2014:mechanic:spelljammer-shipboard-weapons',
];
const operationsArgs = [
  ...operationsFiles.flatMap(file => ['--supplemental', file + '.json']),
  ...operationsRoutes.flatMap(route => ['--backlink', route]),
];

function installOperationsPrerequisites(catalog) {
  for (const pack of [
    'srd51-ordinary-adventuring-gear',
    'legacy-2014-spelljammer-action-speed-errata',
    'legacy-2014-spelljammer-wildspace',
    'legacy-2014-planar-and-astral-travel',
    'srd51-character-abilities-and-adventuring',
    'srd51-traps-and-objects',
    'srd51-fighter-class-and-champion',
    'srd51-turn-rules',
    'srd51-damage-and-hits-rules',
  ]) catalog.importEntries(source(pack), { apply: true, withBundledLinks: true });
  catalog.importEntries(source('srd51-potion-of-resistance'), { apply: true });
}

function scenario(t, { collide = false, changeLegacySpell = false, operations = false, collideSupplement = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'skaz-rehearsal-test-'));
  const filename = join(dir, 'fixture.sqlite');
  t.after(() => {
    for (const name of readdirSync(dir)) rmSync(join(dir, name));
    rmdirSync(dir);
  });

  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA journal_mode=WAL');
    const catalog = createCatalog(db);
    const { bundle } = bundledCatalog();
    const target = 'srd51:2014:item:staff-of-power';
    const entries = operations || collideSupplement ? bundle.entries : bundle.entries.filter(entry => entry.id !== target);
    catalog.importEntries({ ...bundle, entries }, { apply: true });
    for (const pack of legacySpells) catalog.importEntries(source(pack), { apply: true });
    if (operations || collideSupplement) installOperationsPrerequisites(catalog);
    if (collideSupplement) {
      const expected = source(operationsFiles[0]).entries[0];
      db.prepare('INSERT INTO catalog_entries VALUES (?,?)').run(expected.id, JSON.stringify({
        ...expected, text: 'Do not expose a conflicting supplemental player card',
      }));
    }
    db.exec('CREATE TABLE teaching_fixture (id INTEGER PRIMARY KEY, payload BLOB)');
    db.prepare('INSERT INTO teaching_fixture VALUES (?,?)').run(7, Buffer.from('Never print the fixture contents'));
    if (changeLegacySpell) {
      const id = 'eepc:2014:spell:create-bonfire';
      const original = catalog.lookup(new URLSearchParams({ id })).entry;
      db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(
        JSON.stringify({ ...original, text: 'Never count this as an official spell' }), id,
      );
    }
    if (collide) {
      const expected = bundle.entries.find(entry => entry.id === target);
      db.prepare('INSERT INTO catalog_entries VALUES (?,?)').run(target, JSON.stringify({
        ...expected, text: 'Do not expose a conflicting player card',
      }));
    }
  } finally {
    db.close();
  }
  return { dir, filename };
}

function run({ dir, filename }, args = [], rollbackRoot = root) {
  return spawnSync(process.execPath, [script, root, rollbackRoot, filename, ...args], {
    env: { ...process.env, TMP: dir, TMPDIR: dir, TEMP: dir },
    encoding: 'utf8',
  });
}

test('rehearsal protects the full backup, verifies addition and duplicate-free retry', t => {
  const fixture = scenario(t);
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.tables, 2);
  assert.equal(report.itemsAdded, 1);
  assert.equal(report.statBlocksAdded, 0);
  assert.equal(report.repeatAdded, 0);
  assert.equal(report.verifiedSpells, 524);
  assert.equal(report.throughFifth, 402);
  assert.ok(report.outsideBundle > 0);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('rehearsal rejects a divergent occupied ID and hides private values', t => {
  const fixture = scenario(t, { collide: true });
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Bundled preview encountered a collision or missing link/);
  assert.doesNotMatch(result.stderr, /conflicting player card|fixture contents/);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('rehearsal rejects an open backup with pending WAL without touching its sidecars', t => {
  const fixture = scenario(t);
  const writer = new DatabaseSync(fixture.filename);
  try {
    writer.exec('UPDATE teaching_fixture SET payload = zeroblob(4)');
    const before = readdirSync(fixture.dir).map(filename => ({
      filename, bytes: readFileSync(join(fixture.dir, filename)),
    }));
    assert.ok(before.some(file => file.filename.endsWith('-wal') && file.bytes.length > 0));
    const result = run(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Backup has a pending SQLite journal/);
    assert.deepEqual(readdirSync(fixture.dir), before.map(file => file.filename));
    for (const file of before) assert.deepEqual(readFileSync(join(fixture.dir, file.filename)), file.bytes);
  } finally { writer.close(); }
});

test('rehearsal excludes a same-ID spell with a changed text from official coverage', t => {
  const fixture = scenario(t, { changeLegacySpell: true });
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Indexed spells are missing or have changed/);
  assert.doesNotMatch(result.stderr, /count this as an official spell/);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('rehearsal fails closed for an ambiguous backup path and hides paths on read failure', t => {
  const fixture = scenario(t);
  const alias = join(fixture.dir, 'alias.sqlite');
  linkSync(fixture.filename, alias);
  const linked = run({ ...fixture, filename: alias });
  assert.equal(linked.status, 1);
  assert.match(linked.stderr, /Backup must have a single filesystem link/);
  const missing = run({ ...fixture, filename: join(fixture.dir, 'private-backup-path.sqlite') });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Catalogue rehearsal failed while preparing or reading the backup/);
  assert.doesNotMatch(missing.stderr, /private-backup-path/);
  assert.deepEqual(readdirSync(fixture.dir), ['alias.sqlite', 'fixture.sqlite']);
});

function rollbackWithoutOperations(t, { additionallyVisible, erroneousHint = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'skaz-rehearsal-older-reader-'));
  const server = join(dir, 'server');
  const module = join(server, 'catalog.mjs');
  mkdirSync(server);
  t.after(() => {
    rmSync(module);
    rmdirSync(server);
    rmdirSync(dir);
  });
  const url = pathToFileURL(join(root, 'server', 'catalog.mjs')).href;
  const ids = operationsFiles.flatMap(file => source(file).entries.map(({ id }) => id))
    .filter(id => id !== additionallyVisible);
  writeFileSync(module, [
    'import { createCatalog as createCurrent } from ' + JSON.stringify(url) + ';',
    'import { isReviewedCatalogEntry as current } from ' + JSON.stringify(url) + ';',
    'const excluded = new Set(' + JSON.stringify(ids) + ');',
    'export const isReviewedCatalogEntry = entry => current(entry) && !excluded.has(entry.id);',
    'export function createCatalog(...args) {',
    '  const catalog = createCurrent(...args);',
    ...(additionallyVisible ? [
      '  const lookup = catalog.lookup;',
      '  const search = catalog.search;',
      '  const origin = "srd51:2014:item:fishing-tackle";',
      '  const target = ' + JSON.stringify(additionallyVisible) + ';',
      '  catalog.lookup = params => {',
      '    const result = lookup(params);',
      '    return result.entry.id === origin ? { ...result, related: result.related.filter(row => row.id !== target) } : result;',
      '  };',
      '  catalog.search = params => {',
      '    const result = search(params);',
      '    return { ...result, relatedHints: result.relatedHints?.filter(id => id !== origin) };',
      '  };',
    ] : []),
    ...(erroneousHint ? [
      '  const search = catalog.search;',
      '  catalog.search = params => {',
      '    const result = search(params);',
      '    const origin = "srd51:2014:item:fishing-tackle";',
      '    return result.entries.some(row => row.id === origin) ? { ...result, relatedHints: [origin] } : result;',
      '  };',
    ] : []),
    '  return catalog;',
    '}',
  ].join('\n'));
  return dir;
}

test('supplemental rehearsal checks a four-card batch, three backlinks, replay and older visibility', t => {
  const fixture = scenario(t, { operations: true });
  const older = rollbackWithoutOperations(t);
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture, operationsArgs, older);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const { digest: packetDigest, ...selection } = report.supplemental;
  assert.match(packetDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(selection, {
    files: operationsFiles.map(file => file + '.json'),
    reviewedEntries: 4, added: 4, verifiedBacklinks: 3,
    visibleOnRollback: [],
    hiddenOnRollback: operationsFiles.flatMap(file => source(file).entries.map(({ id }) => id)).sort(),
  });
  assert.equal(report.total, report.previousTotal + 4);
  assert.equal(report.repeatAdded, 0);
  assert.equal(report.verifiedSpells, 524);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('supplemental rehearsal rejects an incorrect backlink and leaves no copy', t => {
  const fixture = scenario(t, { operations: true });
  const args = [
    '--supplemental', operationsFiles[0] + '.json',
    '--backlink', 'srd51:2014:spell:mending=legacy:2014:mechanic:spelljammer-astral-fishing',
  ];
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture, args, rollbackWithoutOperations(t));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Backlink target must be an explicitly selected card with a forward link/);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('supplemental rehearsal rejects a private same-ID row and a package path outside the catalogue', t => {
  const fixture = scenario(t, { collideSupplement: true });
  const bytes = readFileSync(fixture.filename);
  const result = run(fixture, operationsArgs, rollbackWithoutOperations(t));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Supplemental preview encountered a collision or missing link/);
  assert.doesNotMatch(result.stderr, /conflicting supplemental player card/);
  const traversal = run(fixture, ['--supplemental', '../private-package.json']);
  assert.equal(traversal.status, 1);
  assert.match(traversal.stderr, /Usage:/);
  assert.doesNotMatch(traversal.stderr, /private-package/);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});

test('supplemental rehearsal checks declared rollback visibility and rejects a misleading legacy hint', t => {
  const fixture = scenario(t, { operations: true });
  const retained = 'legacy:2014:mechanic:spelljammer-astral-fishing';
  const partiallyOlder = rollbackWithoutOperations(t, { additionallyVisible: retained });
  const bytes = readFileSync(fixture.filename);
  assert.match(run(fixture, operationsArgs, partiallyOlder).stderr, /disagrees with the declared card visibility/);
  assert.match(run(fixture, operationsArgs).stderr, /separate release directory/);
  const acknowledged = run(fixture, [...operationsArgs, '--visible-on-rollback', retained], partiallyOlder);
  assert.equal(acknowledged.status, 0, acknowledged.stderr);
  assert.deepEqual(JSON.parse(acknowledged.stdout).supplemental.visibleOnRollback, [retained]);
  const misleading = run(fixture, operationsArgs, rollbackWithoutOperations(t, { erroneousHint: true }));
  assert.equal(misleading.status, 1);
  assert.match(misleading.stderr, /Unexpected rollback search hint/);
  assert.deepEqual(readFileSync(fixture.filename), bytes);
  assert.deepEqual(readdirSync(fixture.dir), ['fixture.sqlite']);
});
