import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['entangle', 'grease', 'web', 'spike-growth', 'plant-growth']
  .map(slug => 'srd51:2014:spell:' + slug);
const [entangle, grease, web, spike, plants] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'terrain-and-restraint-boundaries');
  return { database, read, rows, update };
}

test('2014 terrain spells distinguish initial, entering and end or start of turn saves', () => {
  assert.match(current.get(entangle).text, /в квадрате при накладывании.*новый спасбросок только за вход не требуется/);
  assert.match(current.get(grease).text, /при входе или в конце хода внутри.*без концентрации/);
  assert.match(current.get(web).text, /в начале хода существа.*входит в неё в свой ход/);
  assert.match(current.get(web).text, /потратить действие на проверку Силы.*без опоры схлопнется/);
  assert.match(current.get(web).text, /куб паутины, на который попал огонь, сгорает за раунд/);
});

test('2014 terrain distinguishes damage, detection, planted-area cost and materials', () => {
  assert.match(current.get(spike).text, /За 10 футов пути по шипам.*два раза по 2к4 колющего урона/);
  assert.match(current.get(spike).text, /проверка не снимает шипы/);
  assert.match(current.get(plants).text, /оставить незатронутой часть области.*один фут пути стоит четыре фута перемещения/);
  assert.match(current.get(plants).text, /Восьмичасовой вариант улучшает урожай на год/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 3);
  assert.match(materials.get(web).description, /паутин/i);
  assert.match(materials.get(spike).description, /шипов|веточек/i);
});

test('five exact cards update together, expose in-app links and restore the previous rows', t => {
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

test('an unrelated same-ID variant prevents partial changes to the terrain pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(web), text: 'Условие мастера о паутине.' }), web);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*web/);
  assert.deepEqual(rows(), before);
});
