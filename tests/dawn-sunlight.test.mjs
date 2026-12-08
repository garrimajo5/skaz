import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const [previous] = validateCatalog(read('history/2026-12-09/dawn-sunlight-prior'));
const { id } = previous;
const [current] = validateCatalog({ schemaVersion: 1, entries:read('legacy-2014-fifth-circle-summaries').entries.filter(card=>card.id===id) });
const { entries } = bundledCatalog().bundle;
const daylight = 'srd51:2014:spell:daylight';
const vampire = 'srd51:2014:monster:vampire';

test('Dawn makes bright sunlight and keeps its saving throws, range and priced material', () => {
  assert.match(current.text, /в пределах 60 фт.*цилиндр яркого солнечного света/);
  assert.match(current.text, /в момент появления цилиндра или заканчивает внутри ход/);
  assert.match(current.text, /4к10 урона излучением, успех — половину/);
  assert.match(current.text, /бонусным действием переместить цилиндр до 60 фт/);
  assert.deepEqual(current.spell,previous.spell);
  assert.deepEqual(current.source,previous.source);
  assert.deepEqual(current.links,[vampire,daylight]);
  assert.match(entries.find(entry=>entry.id===daylight).text, /свет не объявлен солнечным/);
  assert.match(entries.find(entry=>entry.id===vampire).text, /На солнечном свету/);
  const [reference] = spellMaterialReferences([current]);
  assert.match(reference.materials.price.text, /100 зм/);
  assert.equal(reference.materials.consumption.kind,'retained');
});

test('Dawn updates exactly, resolves both links and rolls back without rewriting a personal card', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  catalog.importEntries({ schemaVersion: 1, entries:[...entries,previous] }, { apply:true });
  const readDawn = () => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'dawn-sunlight');
  const before = rows();
  assert.deepEqual(update('--preview').pending,[id]);
  assert.deepEqual(rows(),before);
  assert.equal(update('--apply').changed,1);
  assert.equal(update('--apply').changed,0);
  assert.deepEqual(readDawn().related.map(card=>card.id),current.links);
  assert.equal(update('--rollback').changed,1);
  assert.equal(update('--rollback').changed,0);
  assert.deepEqual(rows(),before);
  const manual = {...previous,text:'Ручное уточнение игровой группы.'};
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual),id);
  const edited = rows();
  assert.throws(()=>update('--apply'),/Unreviewed version.*dawn/);
  assert.deepEqual(rows(),edited);
});
