import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const spellId = slug => 'srd51:2014:spell:' + slug;
const ids = ['faerie-fire', 'invisibility', 'greater-invisibility', 'see-invisibility'].map(spellId);
const [fire, invisible, greater, sight] = ids;
const robe = 'srd51:2014:item:robe-of-eyes';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.filter(card => card.id !== robe).map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'invisibility-and-sight');
  return { database, read, rows, update };
}

test('2014 invisibility effects distinguish the creature, attack, area and viewer', () => {
  assert.match(stock.get(fire).text, /Спасбросок проверяется при сотворении.*даже если она вышла из куба/);
  assert.match(stock.get(fire).text, /Для преимущества броска атакующему всё равно нужно видеть цель/);
  assert.match(stock.get(invisible).text, /из двух целей при усилении ячейкой 3-го круга атака одной цели завершает её невидимость/);
  assert.match(stock.get(invisible).text, /другая сохраняет эффект при продолжающейся концентрации/);
  assert.match(stock.get(greater).text, /может атаковать и накладывать заклинания, сохраняя эффект при продолжающейся концентрации/);
  assert.match(stock.get(sight).text, /Эфирное зрение и обнаружение невидимых действуют на твоё зрение.*Сама цель остаётся невидимой.*«Огонь фей» подсвечивает цели и лишает их пользы невидимости/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  assert.deepEqual(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => row.catalogId).sort(),
    [invisible, sight].sort());
});

test('release links four spells and one reviewed item without duplicating or removing the item on rollback', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  const preview = update('--preview');
  assert.deepEqual(new Set(preview.pending), new Set(ids));
  assert.deepEqual(preview.pendingReferences, [robe]);
  assert.deepEqual(rows(), before);
  const applied = update('--apply');
  assert.equal(applied.changed, 4);
  assert.equal(applied.addedReferences, 1);
  assert.equal(update('--apply').addedReferences, 0);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(stock.get(id).links));
  const item = read(robe).entry;
  assert.equal(item.item.attunement, true);
  assert.match(item.text, /120 футов.*невидимые существа и предметы.*Эфирный план/);
  assert.match(item.text, /СЛ 11 для «Света», СЛ 15 для «Дневного света»/);
  assert.doesNotMatch(item.text, /истинное зрение/iu);
  assert.equal(update('--rollback').changed, 4);
  assert.deepEqual(rows().filter(row => row.id !== robe), before);
  assert.deepEqual(read(robe).entry, item);
});

test('a personalized prerequisite to the robe prevents all four writes and the item insertion', t => {
  const { database, rows, update } = fixture(t);
  const light = spellId('light');
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...stock.get(light), text: 'Условие мастера о свете.' }), light);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*light/);
  assert.deepEqual(rows(), before);
});
