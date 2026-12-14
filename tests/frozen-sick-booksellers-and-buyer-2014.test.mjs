import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-booksellers-and-buyer');
const [irven, fenton, buyer, dew] = validateCatalog(pack);
const generic = (file, id) => validateCatalog(read(file)).find(card => card.id === id);
const commoner = generic('srd51-npc-roles', 'srd51:2014:monster:commoner');
const mage = generic('srd51-npc-casters', 'srd51:2014:monster:mage');
const older = generic('legacy-2014-faerie-dragon-older', 'legacy:2014:monster:faerie-dragon-older');
const search = (store, params) => store.catalog.search(new URLSearchParams(params));
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));
const filters = {kind: 'monster', namedNpc: 'verified'};
const names = read('named-monsters-2014').entries;

test('the adventure uses the two commoners, a mage and one green faerie dragon', () => {
  for (const [card, base] of [[irven, commoner], [fenton, commoner], [buyer, mage], [dew, older]]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, base.monster);
    assert.ok(card.links.includes(base.id));
    assert.equal(names[card.id].sourceUrl, 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick');
    assert.equal(names[base.id], undefined);
  }
  assert.equal(irven.monster.challenge, '0');
  assert.match(fenton.text, /Если искатели объяснят Ирвену, чем опасен пузырёк, Фентон отдаёт им треснувший сосуд/);
  assert.match(buyer.text, /СЛ 14.*\+6/);
  assert.match(buyer.text, /Перенос предметов в этой сцене связан с сундуком/);
  assert.ok(buyer.links.includes(dew.id));
  assert.equal(dew.monster.speed.fly, 60);
  assert.match(dew.text, /21–30 лет.*СЛ 13/);
  assert.match(dew.text, /Каждое заклинание доступно один раз в день/);
  assert.doesNotMatch(dew.text, /«Большой образ»|«Мираж местности»|«Превращение»/);
  assert.deepEqual(dew.links.filter(id => id.includes(':spell:')), [
    'color-spray', 'dancing-lights', 'mage-hand', 'minor-illusion', 'mirror-image', 'suggestion',
  ].map(id => 'srd51:2014:spell:' + id));
});

test('named search and related reading keep the restored game and storage revision unchanged', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const entries = reviewedSupplementalReferences().filter(card => [older.id, irven.id, fenton.id, buyer.id, dew.id].includes(card.id));
  assert.equal(entries.length, 5);
  const oldCard = {schemaVersion: 1, entries: entries.filter(card => card.id === older.id)};
  store.catalog.importEntries(oldCard, {apply: true, withBundledLinks: true});
  const before = store.read();
  const supplemental = {schemaVersion: 1, entries: entries.filter(card => card.id !== older.id)};
  assert.equal(store.catalog.importEntries(supplemental).added, 4);
  assert.equal(store.catalog.importEntries(supplemental, {apply: true}).added, 4);
  assert.equal(store.catalog.importEntries(supplemental, {apply: true}).unchanged, 4);
  assert.deepEqual(store.read(), before);

  const {campaignId, characterId} = before.context;
  const userId = 'synthetic-frozen-sick-booksellers';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId});
  const scoped = store.forUser(userId, 'synthetic-frozen-sick-booksellers-session');
  const beforeReading = scoped.read();
  for (const card of validateCatalog(pack)) {
    for (const q of Object.values(card.name)) {
      const row = search(scoped, {...filters, q}).entries.find(result => result.id === card.id);
      assert.ok(row, 'Expected card in the search for ' + q);
    }
    assert.deepEqual(lookup(scoped, card.id).related.map(({id}) => id), card.links);
  }
  assert.deepEqual(search(scoped, {...filters, challengeMax: '0'}).entries.map(row => row.name.en).sort(), ['Fenton Tethwick', 'Irven Liel']);
  assert.deepEqual(search(scoped, {...filters, monsterType: 'dragon', movement: 'fly'}).entries.map(row => row.name.en), ['Dew']);
  assert.equal(search(scoped, {...filters, q: older.name.en}).total, 0);
  assert.equal(lookup(scoped, older.id).entry.id, older.id);
  assert.deepEqual(scoped.read(), beforeReading);
});
