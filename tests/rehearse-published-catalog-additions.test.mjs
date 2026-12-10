import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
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

function scenario(t, { collide = false, changeLegacySpell = false } = {}) {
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
    const entries = bundle.entries.filter(entry => entry.id !== target);
    catalog.importEntries({ ...bundle, entries }, { apply: true });
    for (const pack of legacySpells) catalog.importEntries(source(pack), { apply: true });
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

function run({ dir, filename }) {
  return spawnSync(process.execPath, [script, root, root, filename], {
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
