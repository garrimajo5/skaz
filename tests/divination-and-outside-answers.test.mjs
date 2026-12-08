import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['divination', 'commune', 'commune-with-nature', 'contact-other-plane']
  .map(slug => 'srd51:2014:spell:' + slug);
const [divination, commune, nature, contact] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'divination-and-outside-answers');
  return { database, read, rows, update };
}

test('2014 divinations distinguish a random answer, no answer, nature scope and the risk of contact', () => {
  assert.match(current.get(divination).text, /в ближайшие 7 дней/);
  assert.match(current.get(divination).text, /шанс случайного ответа 25%, при третьем — 50%/);
  assert.match(current.get(commune).text, /до трёх вопросов.*«да» или «нет»/);
  assert.match(current.get(commune).text, /шанс не получить ответа 25%, при третьем — 50%/);
  assert.match(current.get(nature).text, /в пределах 3 миль, в естественной пещере — в пределах 300 футов/);
  assert.match(current.get(nature).text, /В городе или искусственном подземелье.*не даёт сведений/);
  assert.match(current.get(contact).text, /спасбросок Интеллекта Сл 15.*до пяти вопросов.*6к6 психического урона/);
  for (const id of ids) {
   assert.deepEqual(current.get(id).spell, previous.get(id).spell);
   assert.equal(current.get(id).spell.ritual, true);
  }
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(divination).price.text, /25 зм/i);
  assert.equal(materials.get(divination).consumption.kind, 'consumed');
  assert.equal(materials.get(commune).consumption.kind, 'retained');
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

test('an unrelated same-ID variant prevents partial changes to the divination pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(divination), text: 'Условие мастера о предсказании.' }), divination);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*divination/);
  assert.deepEqual(rows(), before);
});
