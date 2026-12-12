import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-creature-type-spell-targets.json');
const [reference] = validateCatalog(packageFile);
const get = (catalog,id) => catalog.lookup(new URLSearchParams({id}));
const find = (catalog,q) => catalog.search(new URLSearchParams({q,kind:'mechanic'}));
const statBlock = read('srd51-monster-stat-basics.json').entries[0];
const targeting = read('legacy-2014-spell-targeting-and-areas.json').entries[0];
const origins = [statBlock,targeting];

function installOrigins(catalog) {
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries({schemaVersion:1,entries:origins},{apply:true,withBundledLinks:true});
}

test('the 2014 examples separate choosing a target, an excluded effect, and protection from a type', () => {
  assert.equal(reference.ruleset,'5e-2014');
  assert.match(reference.source.version, /с\. 132, 155, 173 и 254/);
  assert.match(reference.text, /«Удержание личности» требует видимого гуманоида.*тип «фея»/);
  assert.match(reference.text, /«Лечение ран» не действует на нежить и конструктов\. Тип «фея» этому лечению не препятствует/);
  assert.match(reference.text, /«Защиту от добра и зла» накладывают касанием на согласное существо.*Феи и нежить входят в список.*Мировоззрение/);
  assert.ok(isReviewedCatalogEntry(reference));
});

test('both existing guides open one new shared reference without rewriting cards or game data', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {catalog} = store;
  installOrigins(catalog);
  const old = origins.map(({id}) => get(catalog,id));
  const game = store.read();
  for (const card of origins) assert.equal(find(catalog,card.name.en).relatedHints,undefined);
  assert.ok(catalog.importEntries(packageFile,{apply:true,withBundledLinks:true}).added >= 1);
  assert.equal(catalog.importEntries(packageFile,{apply:true}).unchanged,1);
  assert.deepEqual(get(catalog,reference.id).related.map(({id})=>id), reference.links);
  assert.match(get(catalog,'legacy:2014:mechanic:motm-fairy').entry.text,/типа фея/);
  for (const previous of old) {
    const current = get(catalog,previous.entry.id);
    assert.deepEqual(current.entry,previous.entry);
    assert.deepEqual(current.related.map(({id})=>id),[...previous.related.map(({id})=>id),reference.id]);
    assert.deepEqual(find(catalog,current.entry.name.en).relatedHints,[current.entry.id]);
  }
  for (const q of ['Тип существа и цель заклинания','Creature Type and Spell Targets']) {
    assert.ok(find(catalog,q).entries.some(({id})=>id===reference.id));
  }
  assert.deepEqual(store.read(),game);
  assert.deepEqual(store.history(),[]);
});

test('a hidden or repurposed reference cannot add links to reviewed guides or personal copies', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  installOrigins(catalog);
  catalog.importEntries(packageFile,{apply:true,withBundledLinks:true});
  const restricted = createCatalog(db,{visible: entry => entry.id!==reference.id});
  const overwrite = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  function replace(entry) {
    overwrite.run(JSON.stringify({...entry,text:'Личная версия с прежним ID.'}),entry.id);
  }
  for (const origin of origins) {
    assert.equal(get(restricted,origin.id).related.some(({id})=>id===reference.id),false);
    assert.equal(find(restricted,origin.name.en).relatedHints,undefined);
  }
  replace(reference);
  for (const origin of origins) {
    assert.equal(get(catalog,origin.id).related.some(({id})=>id===reference.id),false);
    assert.equal(find(catalog,origin.name.en).relatedHints,undefined);
  }
  overwrite.run(JSON.stringify(reference),reference.id);
  for (const origin of origins) {
    replace(get(catalog,origin.id).entry);
    assert.equal(get(catalog,origin.id).related.some(({id})=>id===reference.id),false);
    assert.equal(find(catalog,origin.name.en).relatedHints,undefined);
  }
});
