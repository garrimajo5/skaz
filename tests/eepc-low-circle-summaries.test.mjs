import test from 'node:test';
import { CATALOG_TOTAL } from './catalog-expectations.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const first = read('eepc-2014-spell-summaries');
const batch = read('eepc-2014-low-circle-summaries');
const spellId = slug => 'eepc:2014:spell:' + slug;
const fold = name => name.toLowerCase().replaceAll('’', "'");
const mutation = (view, fields) => ({mutationId:randomUUID(), expectedRevision:view.read().revision, ...fields});

test('second authorship package closes 13 distinct 2014 observations with edition-specific locators', () => {
  const validated = validateCatalog(batch);
  const gap = read('spell-catalog-gap-2014');
  const inventory = read('eepc-spell-inventory-2014');
  const pdf = inventory.publisherSources.find(source => source.id === 'ee2016');
  const byCircle = [0, 0, 0];
  const standard = bundledCatalog().bundle;
  const handled = new Set([...first.entries, ...standard.entries].map(card => card.id));
  const revised = new Set(['create-bonfire','thunderclap','earth-tremor','maximilians-earthen-grasp','pyrotechnics']);
  assert.equal(standard.entries.length, CATALOG_TOTAL);
  assert.equal(validated.length, 13);
  for (const card of validated) {
    assert.ok(!handled.has(card.id));
    handled.add(card.id);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card, source:{...card.source, version:'Другая версия'}}), false);
    assert.equal(card.source.usage, 'original-summary');
    const matches = gap.missing.filter(row => fold(row.en) === fold(card.name.en));
    assert.equal(matches.length, 1, card.id);
    const [match] = matches;
    assert.equal(card.name.ru, match.ru);
    assert.equal(card.spell.level, match.level);
    const witness = inventory.records.find(row => row.observationId === match.id);
    assert.equal(card.spell.school, witness.school);
    assert.equal(card.spell.ritual, witness.ritual);
    assert.equal(card.source.url, revised.has(card.id.split(':').at(-1)) ? match.publisher.url
      : pdf.url + '#page=' + witness.pdfPages.ee2016);
    byCircle[card.spell.level]++;
  }
  assert.deepEqual(byCircle, [5, 2, 6]);
  const get = slug => validated.find(card => card.id === spellId(slug));
  assert.equal(Casting.castingGroup(get('magic-stone').spell), 'bonus');
  assert.equal(get('skywrite').spell.ritual, true);
  assert.equal(get('pyrotechnics').spell.concentration, false);
  assert.deepEqual(get('thunderclap').spell.range, {type:'feet', feet:5});
  assert.match(get('maximilians-earthen-grasp').text, /действие на проверку Силы/);
});

test('both packages coexist, all 13 enter the protected book and a second-circle cast spends once', () => {
  const store = openStore(':memory:');
  try {
    assert.equal(store.catalog.importEntries(first, {apply:true}).added, 10);
    const original = first.entries.map(card => store.catalog.lookup(new URLSearchParams({id:card.id})).entry);
    const before = store.read();
    assert.equal(store.catalog.importEntries(batch, {apply:true}).added, 13);
    assert.equal(store.catalog.importEntries(batch, {apply:true}).unchanged, 13);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(first.entries.map(card => store.catalog.lookup(new URLSearchParams({id:card.id})).entry), original);
    assert.equal(store.catalog.coverage().openlyLicensed, 0);
    const {campaignId, characterId} = before.context;
    store.access.apply({action:'bootstrap-owner', userId:'ee-low-circle', displayName:'Вымышленная игра',
      campaignId, characterId});
    const owner = store.forUser('ee-low-circle', 'ee-low-circle-view', {write:true});
    for (const card of batch.entries) {
      const params = new URLSearchParams({kind:'spell', q:card.name.ru, level:String(card.spell.level), includeSpellSourceLinks:'1'});
      const found = catalogWithSpellSourceLinks(owner.catalog, params);
      assert.ok(found.entries.some(entry => entry.id === card.id && entry.text === card.text), card.id);
      assert.ok(!found.spellSourceLinks.items.some(link => link.name.ru === card.name.ru), card.id);
      owner.setSpell(mutation(owner, {characterId, catalogId:card.id, status:'prepared'}));
    }
    const game = owner.read(), spellbook = owner.spellbook().entries;
    assert.equal(spellbook.filter(card => card.status === 'prepared').length, 13);
    const exported = owner.exportActive(15);
    assert.equal(exported.spellbook.length, 13);
    assert.equal(exported.catalog.entries.length, 13);
    const command = Casting.prepare({...game, spellbook}, spellId('earthbind'), {kind:'slot', level:2});
    const record = mutation(owner, {context:game.context, resource:{kind:'cast', operation:'cast', command},
      delta:1, before:command.before, maximum:command.maximum});
    const result = owner.changeResource(record);
    assert.equal(result.state.slots[2], game.state.slots[2] - 1);
    assert.equal(result.state.concentration, 'Узы земли');
    assert.equal(owner.changeResource(record).replayed, true);
    assert.equal(owner.read().state.slots[2], game.state.slots[2] - 1);
  } finally {
    store.close();
  }
});
