import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {openStore} from '../server/store.mjs';

const directory = new URL('../catalog/', import.meta.url);
const load = name => JSON.parse(read(new URL(name + '.json', directory), 'utf8'));
const manifest = load('tce-2014-spell-damage');
const scope = load('tce-2014-class-spells');
const packs = readdirSync(directory)
  .filter(name => /^legacy-2014-.*summaries.*\.json$/.test(name))
  .map(name => load(name.slice(0, -5)));
const cards = new Map(packs.flatMap(({entries}) => entries).map(card => [card.id, card]));
const id = slug => 'legacy:2014:spell:' + slug;
const source = 'Tasha’s Cauldron of Everything';
const query = (store, params) => store.catalog.search(new URLSearchParams({kind:'spell', source, ...params}));

test('Tasha damage decisions cover the installed class cards, including the updated Sword Coast cantrips', () => {
  const members = new Set(Object.values(scope.classes).flat().map(member => member.spellId));
  const entries = Object.entries(manifest.entries);
  assert.equal(entries.length, 21);
  assert.deepEqual(new Set(entries.map(([cardId]) => cardId)), members);
  for (const [cardId, row] of entries) {
    const card = cards.get(cardId);
    assert.ok(card, cardId);
    assert.equal(card.source.url, row.cardSourceUrl, cardId);
    assert.equal(card.source.title, source, cardId);
    assert.ok(row.evidenceUrl.startsWith('https://5e14.dnd.su/spells/' + row.observationId.split(':').at(-1) + '-'), cardId);
    assert.match(row.evidenceSha256, /^[a-f0-9]{64}$/, cardId);
  }
  for (const slug of ['booming-blade','green-flame-blade','lightning-lure','sword-burst']) {
    assert.equal(manifest.entries[id(slug)].cardSourceUrl, 'https://media.wizards.com/2021/dnd/downloads/SCAG-Errata.pdf#page=2');
  }
  assert.equal(entries.filter(([, row]) => row.damage.kind === 'direct').length, 8);
  assert.equal(entries.filter(([, row]) => row.damage.kind === 'summon-stat-block').length, 9);
});

test('direct damage distinguishes Tasha spell effects from attacks, summon blocks and immunity', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({version:store.catalog.previewBundled().version});
    for (const pack of packs) store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
    const byName = (q, damageType) => query(store, {q, ...(damageType ? {damageType} : {})}).entries.map(row => row.id);
    for (const [name, type, slug] of [
      ['booming blade','thunder','booming-blade'], ['green flame blade','fire','green-flame-blade'],
      ['lightning lure','lightning','lightning-lure'], ['mind sliver','psychic','mind-sliver'],
      ['sword burst','force','sword-burst'], ['caustic brew','acid','tashas-caustic-brew'],
      ['mind whip','psychic','tashas-mind-whip'], ['blade of disaster','force','blade-of-disaster'],
    ]) assert.deepEqual(byName(name,type), [id(slug)], name);
    for (const [name, type, slug] of [
      ['spirit shroud','necrotic','spirit-shroud'], ['intellect fortress','psychic','intellect-fortress'],
      ['otherworldly guise','fire','tashas-otherworldly-guise'], ['summon celestial','radiant','summon-celestial'],
    ]) {
      assert.deepEqual(byName(name,type), [], name);
      assert.deepEqual(byName(name), [id(slug)], name);
    }
    const cantrip = query(store,{level:'0',spellClass:'wizard',damageType:'thunder'}).entries;
    assert.deepEqual(cantrip.map(row=>row.id),[id('booming-blade')]);
  } finally {store.close();}
});

test('materially changed legacy text does not inherit the Tasha damage labels', () => {
  const card = cards.get(id('booming-blade'));
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries({schemaVersion:1, entries:[{...card, text:card.text+' Личная редакция.'}]}, {apply:true});
    assert.equal(query(store, {q:'booming blade'}).total, 1);
    assert.equal(query(store, {q:'booming blade', damageType:'thunder'}).total, 0);
  } finally {store.close();}
});
