import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('eepc-2014-spell-summaries');
const ids = pack.entries.map(card => card.id);
const spellId = slug => 'eepc:2014:spell:' + slug;
const fold = name => name.toLowerCase().replaceAll('’', "'");
const search = (catalog, params) => catalog.search(new URLSearchParams({kind:'spell', ...params}));
const mutation = (view, fields) => ({mutationId:randomUUID(), expectedRevision:view.read().revision, ...fields});

test('the first ten authored cards close exact indexed gaps in every circle through five', () => {
  const validated = validateCatalog(pack);
  const gap = read('spell-catalog-gap-2014');
  const inventory = read('eepc-spell-inventory-2014');
  const publisher = inventory.publisherSources.find(source => source.id === 'ee2016');
  const cardsByCircle = [0, 0, 0, 0, 0, 0];
  const bundled = bundledCatalog().bundle;
  assert.equal(validated.length, 10);
  for (const card of validated) {
    assert.ok(!bundled.entries.some(entry => entry.id === card.id));
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card, text:card.text + ' Личная правка.'}), false);
    assert.equal(card.source.usage, 'original-summary');
    const matches = gap.missing.filter(row => fold(row.en) === fold(card.name.en));
    assert.equal(matches.length, 1, card.id);
    const [match] = matches;
    assert.equal(card.name.ru, match.ru);
    assert.equal(card.spell.level, match.level);
    const witness = inventory.records.find(row => row.observationId === match.id);
    assert.equal(card.spell.school, witness.school);
    assert.equal(card.spell.ritual, witness.ritual);
    const usesPublisherCard = [spellId('catapult'), spellId('ice-knife')].includes(card.id);
    assert.equal(card.source.url, usesPublisherCard ? match.publisher.url : publisher.url + '#page=' + witness.pdfPages.ee2016);
    cardsByCircle[card.spell.level]++;
  }
  assert.deepEqual(cardsByCircle, [3, 3, 1, 1, 1, 1]);
  const [first] = validated;
  const validate = entry => validateCatalog({schemaVersion:1, entries:[entry]});
  assert.throws(() => validate({...first, text:undefined}), {status:422});
  assert.throws(() => validate({...first, spell:undefined}), {status:422});
  assert.throws(() => validate({...first, kind:'mechanic', spell:undefined}), {status:422});
});

test('the scoped install preserves game state and exposes authored spells to the protected book and casting', () => {
  const store = openStore(':memory:');
  try {
    const before = store.read();
    const imported = store.catalog.importEntries(pack, {apply:true});
    assert.equal(imported.added, 10);
    assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 10);
    assert.deepEqual(store.read(), before);
    assert.equal(store.catalog.coverage().openlyLicensed, 0);
    const {campaignId, characterId} = before.context;
    store.access.apply({action:'bootstrap-owner', userId:'summary-fixture', displayName:'Вымышленная игра',
      campaignId, characterId});
    const owner = store.forUser('summary-fixture', 'summary-fixture-view', {write:true});
    for (const [level, count] of [3, 3, 1, 1, 1, 1].entries()) {
      const results = search(owner.catalog, {level:String(level)});
      assert.equal(results.total, count);
      assert.ok(results.entries.every(entry => ids.includes(entry.id) && entry.text.length > 100));
    }
    const catapult = search(owner.catalog, {q:'Катапульта', level:'1'}).entries[0];
    assert.equal(catapult.id, spellId('catapult'));
    assert.equal(catapult.spell.range.feet, 60);
    assert.match(catapult.text, /90 фт/);
    const reaction = search(owner.catalog, {q:'Absorb Elements', castingGroup:'reaction'}).entries[0];
    assert.equal(reaction.id, spellId('absorb-elements'));

    owner.setSpell(mutation(owner, {characterId, catalogId:catapult.id, status:'prepared'}));
    const game = owner.read();
    const spellbook = owner.spellbook().entries;
    assert.equal(spellbook.find(card => card.catalogId === catapult.id).status, 'prepared');
    const command = Casting.prepare({...game, spellbook}, catapult.id, {kind:'slot', level:1});
    const record = mutation(owner, {context:game.context, resource:{kind:'cast', operation:'cast', command},
      delta:1, before:command.before, maximum:command.maximum});
    const result = owner.changeResource(record);
    assert.equal(result.state.slots[1], game.state.slots[1] - 1);
    assert.equal(owner.changeResource(record).replayed, true);
    assert.equal(owner.read().state.slots[1], game.state.slots[1] - 1);
  } finally {
    store.close();
  }
});


test('an installed matching playable card replaces the fallback link, even when it is off-page', () => {
  const store = openStore(':memory:');
  try {
    const params = new URLSearchParams({kind:'spell', q:'Catapult', includeSpellSourceLinks:'1'});
    const find = (extra = {}) => catalogWithSpellSourceLinks(store.catalog,
      new URLSearchParams({...Object.fromEntries(params), ...extra}));
    assert.equal(find().spellSourceLinks.items.length, 1);
    const catapult = pack.entries.find(entry => entry.id === spellId('catapult'));
    store.catalog.importEntries({schemaVersion:1, entries:[catapult]}, {apply:true});
    const result = find();
    assert.equal(result.entries[0].id, catapult.id);
    assert.deepEqual(result.spellSourceLinks.items, []);
    assert.deepEqual(find({offset:'1'}).spellSourceLinks.items, []);
    const other = find({q:'Thunderclap'});
    assert.equal(other.spellSourceLinks.items.length, 1);
    assert.equal(other.entries.length, 0);
  } finally {
    store.close();
  }
});

test('an unreviewed same-ID summary does not mask the publisher fallback', () => {
  const store = openStore(':memory:');
  try {
    const catapult = pack.entries.find(entry => entry.id === spellId('catapult'));
    store.catalog.importEntries({schemaVersion:1, entries:[{...catapult, text:catapult.text + ' Личное изменение.'}]}, {apply:true});
    const params = new URLSearchParams({kind:'spell', q:'Catapult', includeSpellSourceLinks:'1'});
    const result = catalogWithSpellSourceLinks(store.catalog, params);
    assert.equal(result.entries[0].id, catapult.id);
    assert.equal(result.spellSourceLinks.items.length, 1);
  } finally {
    store.close();
  }
});
