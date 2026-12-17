import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = path => JSON.parse(readFileSync(new URL('../catalog/' + path, import.meta.url), 'utf8'));
const [original] = validateCatalog(read('history/2026-12-12/tasha-infusion-index-link-prior.json'));
const [previous] = validateCatalog(read('history/2026-12-17/tasha-infusion-lifecycle-prior.json'));
const [index] = validateCatalog(read('legacy-2014-tasha-infusion-index.json'));
const current = validateCatalog(read('legacy-2014-tasha-artificer-basics.json')).find(entry => entry.id === previous.id);
const packageFor = entry => ({ schemaVersion: 1, entries: [entry] });
const lookup = (catalog, id = current.id) => catalog.lookup(new URLSearchParams({ id })).entry;

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const install = entry => writer.importEntries(packageFor(entry), { apply: true, withBundledLinks: true });
  const update = mode => updateReviewedSpellClarifications(db, mode, 'tasha-infusion-lifecycle');
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  return { db, writer, reader, install, update, rows };
}

test('the updated legacy card opens by both names and keeps the known and active limits separate', t => {
  const { reader, install } = fixture(t);
  install(current);
  assert.deepEqual(lookup(reader), current);
  for (const name of Object.values(current.name)) {
    const found = reader.search(new URLSearchParams({ kind: 'mechanic', q: name })).entries;
    assert.deepEqual(found.filter(entry => entry.id === current.id), [current]);
  }
  assert.equal(current.ruleset, '5e-2014');
  assert.deepEqual(current.links, previous.links);
  assert.match(current.text, /2–5-м уровне.*четыре известных инфузии и до двух предметов.*6-м уровне — шесть известных и до трёх действующих/);
  assert.match(current.text, /требует настройки.*сразу настроиться на предмет/);
  assert.match(current.text, /После смерти Изобретателя.*модификатору Интеллекта, минимум через сутки/);
  assert.match(current.text, /инфузия контейнера, содержимое появляется невредимым/);
});

test('both reviewed prior editions stay visible and the two exact updates remain reversible', t => {
  const { db, reader, install, update, rows } = fixture(t);
  install(original);
  install(index);
  assert.deepEqual(lookup(reader), original);

  const starting = rows();
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(rows(), starting);

  const previousUpdate = mode => updateReviewedSpellClarifications(db, mode, 'tasha-infusion-index-link');
  assert.equal(previousUpdate('--apply').changed, 1);
  assert.deepEqual(lookup(reader), previous);
  const before = rows();

  assert.deepEqual(update('--preview').pending, [current.id]);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(lookup(reader), current);
  assert.deepEqual(rows().filter(row => row.id !== current.id), before.filter(row => row.id !== current.id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  assert.equal(previousUpdate('--rollback').changed, 1);
  assert.deepEqual(rows(), starting);
});

test('a same-ID personal rule is left intact when the reviewed update is requested', t => {
  const { db, reader, install, update, rows, writer } = fixture(t);
  install(previous);
  const manual = { ...previous, text: 'Вымышленное ручное правило.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), current.id);
  const before = rows();
  for (const mode of ['--preview', '--apply', '--rollback']) {
    assert.throws(() => update(mode), /Unreviewed version/);
  }
  assert.deepEqual(rows(), before);
  assert.deepEqual(lookup(writer), manual);
  assert.throws(() => lookup(reader), { status: 404 });
});
