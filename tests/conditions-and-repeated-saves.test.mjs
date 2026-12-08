import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['hold-person', 'hold-monster', 'blindness-deafness', 'hypnotic-pattern']
  .map(slug => 'srd51:2014:spell:' + slug);
const [person, monster, blindness, pattern] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'conditions-and-repeated-saves');
  return { database, read, rows, update };
}

test('2014 control cards distinguish valid targets, end of turn and independent saves', () => {
  assert.match(current.get(person).text, /видимого гуманоида в пределах 60 футов/);
  assert.match(current.get(person).text, /один спасся, эффект закончится только для него/);
  assert.match(current.get(person).text, /до двух целей.*в пределах 30 футов друг от друга/);
  assert.match(current.get(monster).text, /90 футов, в том числе гуманоида.*На нежить заклинание 2014 не действует/);
  assert.match(current.get(monster).text, /повторить спасбросок Мудрости в конце своего хода/);
  assert.match(current.get(blindness).text, /без концентрации.*повторить спасбросок Телосложения/);
  assert.match(current.get(pattern).text, /не получает новый спасбросок просто в конце хода.*получит урон.*другое существо/);
});

test('2014 cards retain duration, concentration, existing parameters and materials', () => {
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 3);
  assert.match(materials.get(person).description, /железа/i);
  assert.match(materials.get(monster).description, /железа/i);
  assert.match(materials.get(pattern).description, /благовоний|благовоние/i);
});

test('four exact cards update together, expose in-app links and restore the previous rows', t => {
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

test('an unrelated same-ID variant prevents partial changes to the condition pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(person), text: 'Условие мастера об удержании.' }), person);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*hold-person/);
  assert.deepEqual(rows(), before);
});
