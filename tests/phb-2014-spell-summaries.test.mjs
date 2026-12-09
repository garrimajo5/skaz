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
const packages = ['phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5'].map(read);
const entries = packages.flatMap(pack => pack.entries);
const edition = '5e-2014';
const spellId = slug => 'phb:2014:spell:' + slug;
const fold = name => name.toLowerCase();
const bySlug = slug => entries.find(card => card.id === spellId(slug));

function ownerOf(store) {
  const {campaignId, characterId} = store.read().context;
  store.access.apply({action:'bootstrap-owner', userId:'phb-low-fixture', displayName:'Вымышленная игра',
    campaignId, characterId});
  return store.forUser('phb-low-fixture', 'phb-low-view', {write:true});
}

function search(owner, card) {
  return catalogWithSpellSourceLinks(owner.catalog, new URLSearchParams({
    kind:'spell', q:card.name.ru, level:String(card.spell.level), includeSpellSourceLinks:'1',
  }));
}

const mutation = (owner, fields) => ({mutationId:randomUUID(), expectedRevision:owner.read().revision, ...fields});

test('the PHB packages cover the 38 indexed gaps through circle five and preserve edition metadata', () => {
  const cards = packages.flatMap(validateCatalog);
  const scopes = read('d07-phb2014-srd-spell-gap').open.filter(row => row.level <= 5);
  const witnesses = new Map(read('dndsu-spell-index-metadata').records.map(row => [row.pageId,row]));
  const known = new Set(bundledCatalog().bundle.entries.map(card => card.id));
  const names = new Set();
  assert.equal(known.size, CATALOG_TOTAL);
  assert.equal(cards.length, 38);
  assert.equal(scopes.length, cards.length);
  for (const card of cards) {
    const resolved = scopes.find(row => fold(row.name) === fold(card.name.en));
    const witness = witnesses.get(resolved?.observationId);
    assert.ok(witness, card.id);
    assert.ok(!known.has(card.id));
    assert.ok(!names.has(resolved.observationId));
    names.add(resolved.observationId);
    known.add(card.id);
    assert.equal(card.ruleset, edition);
    assert.equal(card.name.ru, witness.ru);
    assert.equal(card.source.url, resolved.cardUrl);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(card.source.version.includes(resolved.observationId));
    const {level,school,components,concentration,ritual} = card.spell;
    assert.deepEqual({level,school,components,concentration,ritual}, witness.fields);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card,text:card.text+' Иная редакция.'}), false);
  }
  const byCircle = [0,1,2,3,4,5].map(level => cards.filter(card => card.spell.level === level).length);
  assert.deepEqual(byCircle, [3,13,5,8,4,5]);
  assert.equal(bySlug('armor-of-agathys').spell.castingTime, '1 действие');
  assert.match(bySlug('armor-of-agathys').text, /именно от него/);
  assert.equal(bySlug('witch-bolt').spell.range.feet, 30);
  assert.match(bySlug('witch-bolt').text, /только к начальному попаданию/);
  assert.match(bySlug('wrathful-smite').text, /проверку Мудрости/);
  assert.match(bySlug('chromatic-orb').text, /50 зм/);
  assert.match(bySlug('hail-of-thorns').text, /6к10/);
  assert.equal(bySlug('beast-sense').spell.ritual, true);
  assert.equal(bySlug('feign-death').spell.ritual, true);
  assert.match(bySlug('banishing-smite').text, /до 50 или меньше/);
  assert.match(bySlug('swift-quiver').text, /бонусным действием сделать две атаки/);
});

test('protected PHB search prefers exact installed cards and keeps the publisher link for a modified card', () => {
  const store = openStore(':memory:');
  try {
    const card = bySlug('friends');
    const owner = ownerOf(store);
    const before = search(owner, card);
    assert.equal(before.entries.length, 0);
    assert.equal(before.spellSourceLinks.items[0].source.url, card.source.url);
    store.catalog.importEntries({schemaVersion:1, entries:[{...card,text:'Другая редакция'}]}, {apply:true});
    const altered = search(owner, card);
    assert.equal(altered.entries.length, 0);
    assert.ok(altered.spellSourceLinks.items.some(link => link.source.url === card.source.url));
  } finally {
    store.close();
  }
});

test('all 38 PHB cards join the protected book and export with EEPC, and normal casting is atomic', () => {
  const store = openStore(':memory:');
  try {
    for (const file of ['eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries', 'eepc-2014-spell-summaries-2-5'])
      store.catalog.importEntries(read(file), {apply:true});
    const before = store.read();
    assert.equal(store.catalog.coverage().total, 35);
    let total = 35;
    for (const pack of packages) {
      const preview = store.catalog.importEntries(pack);
      assert.equal(preview.applied, false);
      assert.equal(preview.added, pack.entries.length);
      assert.equal(store.catalog.coverage().total, total);
      assert.equal(store.catalog.importEntries(pack, {apply:true}).added, pack.entries.length);
      assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, pack.entries.length);
      total += pack.entries.length;
    }
    assert.equal(store.catalog.coverage().total, 73);
    assert.deepEqual(store.read(), before);
    const owner = ownerOf(store);
    const {characterId} = before.context;
    for (const card of entries) {
      const found = search(owner, card);
      assert.ok(found.entries.some(entry => entry.id === card.id && entry.text === card.text), card.id);
      assert.ok(!found.spellSourceLinks.items.some(link => link.source.url === card.source.url), card.id);
      owner.setSpell(mutation(owner, {characterId,catalogId:card.id,status:card.spell.level?'prepared':'known'}));
    }
    const earlier = 'eepc:2014:spell:flame-arrows';
    owner.setSpell(mutation(owner,{characterId,catalogId:earlier,status:'prepared'}));
    const exported = owner.exportActive(15);
    assert.equal(exported.spellbook.length, 39);
    assert.equal(exported.catalog.entries.length, 39);
    assert.equal(exported.spellbook.filter(spell => spell.status === 'known').length, 3);
    const cast = (slug, cost = null) => {
      const game = owner.read();
      const command = Casting.prepare({...game,spellbook:owner.spellbook().entries},spellId(slug),cost);
      const record = mutation(owner,{context:game.context,resource:{kind:'cast',operation:'cast',command},
        delta:1,before:command.before,maximum:command.maximum});
      const result = owner.changeResource(record);
      assert.equal(owner.changeResource(record).replayed, true);
      assert.equal(owner.read().revision, result.revision);
      return result.state;
    };
    const slotBefore = owner.read().state.slots[1];
    const cantrip = cast('blade-ward');
    assert.equal(cantrip.slots[1], slotBefore);
    assert.equal(cantrip.concentration, null);
    const witchBolt = cast('witch-bolt', {kind:'slot',level:1});
    assert.equal(witchBolt.slots[1], slotBefore-1);
    assert.equal(witchBolt.concentration, 'Ведьмин снаряд');
    owner.saveCharacterSheet(mutation(owner,{characterId, sheet:{ruleset:edition,ancestry:'',
      className:'Учебный следопыт',subclass:'',level:17,counters:[{id:'slot-fifth',name:'Ячейки 5 круга',current:2,max:2}]}}));
    const volley = cast('conjure-volley', {kind:'counter',counterId:'slot-fifth',level:5});
    assert.equal(owner.read().characterSheet.counters.find(counter => counter.id === 'slot-fifth').current, 1);
    assert.equal(volley.concentration, 'Ведьмин снаряд');
  } finally {
    store.close();
  }
});
