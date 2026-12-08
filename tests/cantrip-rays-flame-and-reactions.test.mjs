import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import Facts from '../client/spell-facts.js';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['eldritch-blast', 'produce-flame', 'shocking-grasp']
  .map(slug => 'srd51:2014:spell:' + slug);
const [active, second, third] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).filter(card => ids.includes(card.id)).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'cantrip-rays-flame-and-reactions');
  return { database, read, rows, update };
}

test('the reviewed 2014 cards retain the checked limits and materials', () => {
  assert.match(current.get(active).text, /каждый луч при попадании по-прежнему наносит 1к10/);
  assert.match(current.get(active).text, /Разрешай лучи по очереди/);
  assert.match(current.get(second).text, /Цель броска — существо в пределах 30 футов/);
  assert.match(current.get(second).text, /и при попадании, и при промахе/);
  assert.match(current.get(third).text, /если цель носит металлический доспех/);
  assert.match(current.get(third).text, /до начала следующего хода самой цели/);
  assert.equal(spellMaterialReferences([...current.values()]).length, 0);
  for (const [level, projectiles] of [[undefined, 1], [4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4], [20, 4]]) {
    const currentFacts = Facts.calculate(current.get(active), level);
    assert.deepEqual(currentFacts, Facts.calculate(previous.get(active), level));
    assert.deepEqual(currentFacts.damage.dice, { count: 1, sides: 10 });
    assert.equal(currentFacts.damage.projectiles, projectiles);
  }
  assert.equal(Facts.summary(current.get(active), 9), 'дальн. атака · 2×(1к10) силовое поле');
  assert.equal(Facts.summary(current.get(active)), 'дальн. атака · 1к10 силовое поле (база)');
  assert.equal(Facts.summary(current.get(second), 9), 'дальн. атака · 2к8 огонь');
  assert.equal(Facts.summary(current.get(third), 9), 'рукоп. атака · 2к8 электричество');
  for (const id of ids) {
    const entry = current.get(id);
    assert.deepEqual(Facts.calculate(entry, 9), Facts.calculate(previous.get(id), 9));
    assert.equal(Facts.summary({ ...entry, text: entry.text + ' Соглашение мастера.' }, 9), null);
  }
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
});

test('three exact cards update together, expose in-app links and restore the previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(current.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('an unrelated same-ID variant prevents partial changes to the reviewed update', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(third), text: 'Личное условие мастера.' }), third);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*shocking-grasp/);
  assert.deepEqual(rows(), before);
});
