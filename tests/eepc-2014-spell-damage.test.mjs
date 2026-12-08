import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const report = read('eepc-2014-spell-damage');
const inventory = read('eepc-spell-inventory-2014');
const classIndex = read('eepc-2014-class-spells');
const editions = [
  'eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries', 'eepc-2014-spell-summaries-2-5',
  'legacy-2014-sixth-circle-summaries', 'legacy-2014-seventh-circle-summaries', 'legacy-2014-upper-circle-summaries',
].map(read);
const cards = new Map(editions.flatMap(pack => pack.entries).map(card => [card.id, card]));
const search = (store, params) => store.catalog.search(new URLSearchParams({kind:'spell', ...params}));

test('each EEPC damage decision binds the publisher PDF to an existing reviewed card', () => {
  const pdf = inventory.publisherSources.find(row => row.id === 'ee2016');
  assert.equal(report.sourceUrl, pdf.url);
  assert.equal(report.sourceSha256, pdf.sha256);
  const expectedObservations = new Map(inventory.records.map(row => [row.observationId,row]));
  const classIds = Object.values(classIndex.classes).flat().map(row => row.spellId);
  assert.deepEqual(new Set(Object.keys(report.entries)), new Set(classIds));
  const checked = new Set();
  const counts = {};
  for (const [id, row] of Object.entries(report.entries)) {
    const source = expectedObservations.get(row.observationId);
    const card = cards.get(id);
    assert.ok(source && card, id);
    assert.ok(!checked.has(row.observationId), id);
    checked.add(row.observationId);
    assert.equal(row.page, source.pdfPages.ee2016, id);
    assert.equal(card.spell.level, source.level, id);
    assert.equal(row.cardSourceUrl, card.source.url, id);
    counts[row.damage.kind] = (counts[row.damage.kind] ?? 0) + 1;
  }
  assert.equal(checked.size, 43);
  assert.deepEqual(counts, {direct:26,'weapon-modifier':2,protection:3,none:12});
  assert.deepEqual(counts, report.counts);
});

test('direct damage returns the EEPC types before paging and excludes attack modifiers and protections', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of editions) store.catalog.importEntries(pack,{apply:true});
    const byName = (query,damageType) => search(store,{q:query,damageType}).entries.map(row => row.name.en);
    assert.deepEqual(byName('ice knife','cold'),['Ice Knife']);
    assert.deepEqual(byName('ice knife','piercing'),['Ice Knife']);
    assert.deepEqual(byName('ice knife','fire'),[]);
    assert.deepEqual(byName('storm sphere','bludgeoning'),['Storm Sphere']);
    assert.deepEqual(byName('storm sphere','lightning'),['Storm Sphere']);
    assert.deepEqual(byName('magic stone','bludgeoning'),['Magic Stone']);
    assert.deepEqual(byName('elemental bane','thunder'),['Elemental Bane']);
    assert.deepEqual(byName('investiture of ice','fire'),[]);
    assert.deepEqual(byName('absorb elements','cold'),[]);
    assert.deepEqual(byName('flame arrows','fire'),[]);
    assert.deepEqual(byName('primordial ward','cold'),[]);
    assert.deepEqual(byName('wall of water','fire'),[]);
    assert.equal(search(store,{q:'absorb elements'}).total,1);
    assert.deepEqual(byName('horrid wilting','necrotic'),['Abi-Dalzim’s Horrid Wilting']);

    const source = 'Elemental Evil Player’s Companion';
    const result = search(store,{source,level:'1',damageType:'cold'});
    assert.deepEqual(result.entries.map(row => row.name.en),['Ice Knife']);
    const sorted = {damageType:'bludgeoning',sort:'level-desc'};
    const all = search(store,{...sorted,limit:'100'});
    const pages = Array.from({length:Math.ceil(all.total/4)},(_,page) => page)
      .flatMap(page => search(store,{...sorted,limit:'4',offset:String(page*4)}).entries);
    assert.deepEqual(pages,all.entries);
  } finally {store.close();}
});

test('the EEPC match cannot be inherited by a same-ID variation', () => {
  const card = cards.get('eepc:2014:spell:ice-knife');
  const variants = [
    {...card,text:card.text+' Локальное изменение.'},
    {...card,source:{...card.source,url:'https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=18'}},
    {...card,source:{...card.source,version:'local test revision'}},
  ];
  for (const changed of variants) {
    const store = openStore(':memory:');
    try {
      store.catalog.importEntries({schemaVersion:1,entries:[changed]},{apply:true});
      assert.equal(search(store,{q:'ice knife'}).total,1);
      assert.equal(search(store,{q:'ice knife',damageType:'cold'}).total,0);
    } finally {store.close();}
  }
});
