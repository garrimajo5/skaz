import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const packages = ['eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries', 'eepc-2014-spell-summaries-2-5'].map(read);
const fold = name => name.toLowerCase().replaceAll('’', "'");
const retainedIds = packages.flatMap(pack => pack.entries.map(card => card.id));
const spellId = slug => 'eepc:2014:spell:' + slug;
const mutation = (viewer, fields) => ({mutationId:randomUUID(), expectedRevision:viewer.read().revision, ...fields});

test('three packages cover all 35 indexed EEPC entries through circle five once', () => {
  const relevant = read('eepc-spell-inventory-2014').records.filter(row => row.level <= 5);
  const gap = read('spell-catalog-gap-2014');
  const expected = new Set(relevant.map(row => row.observationId));
  const evidence = new Map(relevant.map(row => [fold(row.observedName), row]));
  const found = new Set();
  const normalized = packages.flatMap(pack => validateCatalog(pack));
  assert.equal(new Set(retainedIds).size, normalized.length);
  assert.equal(normalized.length, 35);
  for (const card of normalized) {
    const witness = evidence.get(fold(card.name.en));
    assert.ok(witness, card.id);
    assert.ok(!found.has(witness.observationId), card.id);
    found.add(witness.observationId);
    assert.equal(card.spell.level, witness.level);
    assert.equal(card.spell.school, witness.school);
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.deepEqual(found, expected);
  const current = validateCatalog(packages[2]);
  assert.equal(current.length, 12);
  for (const card of current) {
    const indexed = gap.missing.find(row => fold(row.en) === fold(card.name.en));
    assert.equal(card.source.url, indexed.publisher.url);
  }
  const rock = current.find(card => card.id === spellId('transmute-rock'));
  assert.equal(rock.spell.duration, 'До рассеивания');
  assert.match(rock.text, /СЛ 20/);
  const burning = current.find(card => card.id === spellId('immolation'));
  assert.match(burning.text, /8к6/);
  assert.match(burning.text, /4к6/);
});

test('independent install preserves earlier records, exposes the third package and casts a third-circle spell', () => {
  const store = openStore(':memory:');
  try {
    for (const pack of packages.slice(0,2)) store.catalog.importEntries(pack, {apply:true});
    const before = store.read();
    const previous = store.catalog.coverage().total;
    assert.equal(previous, 23);
    assert.equal(store.catalog.importEntries(packages[2], {apply:true}).added, 12);
    assert.equal(store.catalog.importEntries(packages[2], {apply:true}).unchanged, 12);
    assert.equal(store.catalog.coverage().total, 35);
    assert.deepEqual(store.read(), before);
    const {campaignId, characterId} = before.context;
    store.access.apply({action:'bootstrap-owner', userId:'ee-complete', displayName:'Вымышленная игра',
      campaignId, characterId});
    const owner = store.forUser('ee-complete', 'ee-complete-view', {write:true});
    for (const card of packages.flatMap(pack => pack.entries)) {
      const params = new URLSearchParams({kind:'spell',q:card.name.ru,level:String(card.spell.level),includeSpellSourceLinks:'1'});
      const found = catalogWithSpellSourceLinks(owner.catalog, params);
      assert.ok(found.entries.some(entry => entry.id === card.id && entry.text === card.text), card.id);
      assert.ok(!found.spellSourceLinks.items.some(link => link.name.ru === card.name.ru), card.id);
      owner.setSpell(mutation(owner, {characterId,catalogId:card.id,status:'prepared'}));
    }
    const exported = owner.exportActive(15);
    assert.equal(exported.spellbook.length, 35);
    assert.equal(exported.catalog.entries.length, 35);
    const game = owner.read(), spellbook = owner.spellbook().entries;
    const command = Casting.prepare({...game,spellbook},spellId('flame-arrows'),{kind:'slot',level:3});
    const record = mutation(owner,{context:game.context,resource:{kind:'cast',operation:'cast',command},
      delta:1,before:command.before,maximum:command.maximum});
    const cast = owner.changeResource(record);
    assert.equal(cast.state.slots[3], game.state.slots[3] - 1);
    assert.equal(cast.state.concentration, 'Пылающие стрелы');
    assert.equal(owner.changeResource(record).replayed, true);
    assert.equal(owner.read().state.slots[3], game.state.slots[3] - 1);
  } finally {
    store.close();
  }
});
