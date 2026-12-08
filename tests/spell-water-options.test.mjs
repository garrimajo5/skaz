import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications, waterOptionSpellIds } from '../scripts/update-reviewed-spell-clarifications.mjs';

const [control, freedom] = waterOptionSpellIds;
const breathing = 'srd51:2014:spell:water-breathing';
const walking = 'srd51:2014:spell:water-walk';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => waterOptionSpellIds.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'water-options-and-movement');
  return { database, read, rows, update };
}

test('the 2014 water spell distinguishes options, creature saves and object damage', () => {
  const text = stock.get(control).text;
  assert.match(text, /Наводнение.*попал берег, вода выходит на сушу.*25%.*Волна повторяется в начале твоего следующего хода/);
  assert.match(text, /Разделение воды.*ров заполняется в течение следующего раунда/);
  assert.match(text, /Перенаправление потока.*до окончания заклинания или смены способа воздействия.*За границей области направление снова задаёт рельеф/);
  assert.match(text, /Водоворот.*При первом входе за ход или в начале своего хода.*2к8 дробящего урона/);
  assert.match(text, /Затянутому существу для попытки нужны действие и проверка с помехой/);
  assert.match(text, /Предмет получает 2к8 дробящего урона при первом входе за ход и в каждый раунд/);
  assert.match(text, /Состояние «Опутан» заклинание при этом не накладывает/);
  assert.doesNotMatch(text, /см\. в источнике/);
  for (const id of waterOptionSpellIds) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [water, strap] = spellMaterialReferences([stock.get(control), stock.get(freedom)]);
  assert.match(water.materials.description, /капля воды/i);
  assert.match(strap.materials.description, /кожан/i);
});

test('both water options update together and link the appropriate underwater rules', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(waterOptionSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.match(read(freedom).entry.text, /Под водой заклинание снимает штрафы к перемещению и атакам.*например «Подводное дыхание»/);
  assert.ok([breathing, walking].every(id => read(freedom).related.some(card => card.id === id)));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a different published water-walking text makes the update fail atomically', t => {
  const { database, rows, update } = fixture(t);
  const manual = { ...stock.get(walking), text: 'Условие мастера о хождении по воде.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), walking);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*water-walk/);
  assert.deepEqual(rows(), before);
});
