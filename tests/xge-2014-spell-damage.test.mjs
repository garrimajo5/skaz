import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {openStore} from '../server/store.mjs';

const directory = new URL('../catalog/', import.meta.url);
const load = name => JSON.parse(read(new URL(name + '.json', directory), 'utf8'));
const manifest = load('xge-2014-spell-damage');
const scope = load('xge-2014-class-spells');
const packs = readdirSync(directory)
  .filter(name => /^legacy-2014-.*summaries.*\.json$/.test(name))
  .map(name => load(name.slice(0, -5)));
const cards = new Map(packs.flatMap(({entries}) => entries).map(card => [card.id, card]));
const id = slug => 'legacy:2014:spell:' + slug;
const source = 'Xanathar’s Guide to Everything';
const query = (store, params) => store.catalog.search(new URLSearchParams({kind:'spell', source, ...params}));

test('Xanathar damage decisions cover the installed class cards and their source identities', () => {
  const members = new Map(Object.values(scope.classes).flat().map(member => [member.spellId, member]));
  const entries = Object.entries(manifest.entries);
  assert.equal(entries.length, 52);
  assert.deepEqual(new Set(entries.map(([cardId]) => cardId)), new Set(members.keys()));
  for (const [cardId, row] of entries) {
    const card = cards.get(cardId);
    assert.ok(card, cardId);
    assert.equal(card.source.url, row.cardSourceUrl, cardId);
    assert.equal(card.source.title, source, cardId);
    assert.ok(row.evidenceUrl.startsWith('https://5e14.dnd.su/spells/' + row.observationId.split(':').at(-1) + '-'), cardId);
    assert.match(row.evidenceSha256, /^[a-f0-9]{64}$/, cardId);
  }
  const direct = entries.filter(([, row]) => row.damage.kind === 'direct');
  assert.equal(direct.length, 23);
  assert.equal(direct.flatMap(([, row]) => row.damage.types).length, 40);
});

test('damage search handles Xanathar spell actions, damage options and secondary damage', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({version:store.catalog.previewBundled().version});
    for (const pack of packs) store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
    const byName = (q, damageType) => query(store, {q, ...(damageType ? {damageType} : {})}).entries.map(row => row.id);
    for (const damageType of ['acid','cold','fire','force','lightning','poison','psychic','thunder']) {
      assert.deepEqual(byName('chaos bolt', damageType), [id('chaos-bolt')]);
    }
    assert.deepEqual(byName('chaos bolt','radiant'), []);
    for (const damageType of ['acid','cold','fire','lightning','poison']) {
      assert.deepEqual(byName('dragon s breath', damageType), [id('dragons-breath')]);
    }
    assert.deepEqual(byName('illusory dragon','necrotic'), [id('illusory-dragon')]);
    assert.deepEqual(byName('illusory dragon','thunder'), []);
    assert.deepEqual(byName('holy weapon','radiant'), [id('holy-weapon')]);
    assert.deepEqual(byName('shadow of moil','necrotic'), [id('shadow-of-moil')]);
    assert.deepEqual(byName('shadow of moil','radiant'), []);
    assert.deepEqual(byName('wrath of nature','bludgeoning'), [id('wrath-of-nature')]);
    assert.deepEqual(byName('wrath of nature','slashing'), [id('wrath-of-nature')]);
    assert.deepEqual(byName('druid grove','piercing'), []);
    assert.deepEqual(byName('druid grove','bludgeoning'), []);
    assert.deepEqual(byName('druid grove'), [id('druid-grove')]);
    for (const [name, type, slug] of [
      ['shadow blade','psychic','shadow-blade'], ['life transference','necrotic','life-transference'],
      ['create homunculus','piercing','create-homunculus'], ['zephyr strike','force','zephyr-strike'],
      ['healing spirit','necrotic','healing-spirit'],
    ]) {
      assert.deepEqual(byName(name,type), [], name);
      assert.deepEqual(byName(name), [id(slug)], name);
    }
  } finally {store.close();}
});

test('Xanathar damage is omitted after an otherwise searchable same-ID manual edit', () => {
  const card = cards.get(id('chaos-bolt'));
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries({schemaVersion:1, entries:[{...card, text:card.text+' Личная редакция.'}]}, {apply:true});
    assert.equal(query(store, {q:'chaos bolt'}).total, 1);
    assert.equal(query(store, {q:'chaos bolt', damageType:'force'}).total, 0);
  } finally {store.close();}
});
