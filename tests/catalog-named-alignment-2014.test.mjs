import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const id = slug => 'legacy:2014:monster:' + slug;
const source = 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick';
const dragonSource = 'https://www.dndbeyond.com/monsters/17108-faerie-dragon-older';
const sourceRegistry = read('named-monsters-2014').entries;
const search = (store, params) => store.catalog.search(new URLSearchParams(params));
const named = {kind: 'monster', namedNpc: 'verified'};
const expected = new Map([
  ['lawful-evil', ['dden1-frulam-mondath', 'dden1-langdedrosa-cyanwrath']],
  ['lawful-good', ['wildemount-mila-teno']],
  ['lawful-neutral', ['wildemount-the-buyer']],
  ['neutral-good', ['wildemount-arl-bortock', 'wildemount-elro-aldataur', 'wildemount-fenton-tethwick', 'wildemount-irven-liel', 'wildemount-morgo-delwur']],
  ['neutral-evil', ['wildemount-ferol-sal', 'wildemount-hulil-lutan', 'wildemount-raegrin-mau', 'wildemount-tulgi-lutan']],
  ['chaotic-good', ['wildemount-dew', 'wildemount-orvo-mustave']],
  ['unaligned', ['wildemount-old-croaker']],
]);
const namedCards = reviewedSupplementalReferences().filter(card => Object.hasOwn(sourceRegistry, card.id));

test('each of the sixteen curated names has one factual alignment, with inherited evidence for Dew', () => {
  const reported = [...expected].flatMap(([alignment, slugs]) => slugs.map(slug => [id(slug), alignment]));
  const actual = Object.entries(sourceRegistry).map(([id, value]) => [id, value.alignment]);
  assert.deepEqual(actual.sort(), reported.sort());
  assert.equal(namedCards.length, 16);
  for (const card of namedCards) assert.equal(sourceRegistry[card.id].sourceUrl, card.source.url);
  assert.deepEqual(sourceRegistry[id('wildemount-dew')], {sourceUrl:source, alignment:'chaotic-good', alignmentSourceUrl:dragonSource});
});

test('named alignment intersects type and movement before ordering and paging on a protected store', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  store.catalog.importEntries(read('srd51-ordinary-weapons'), {apply: true});
  const all = reviewedSupplementalReferences();
  const dagger = read('srd51-frozen-sick-linked-weapons').entries.find(entry => entry.id.endsWith(':dagger-plus-1'));
  store.catalog.importEntries({schemaVersion: 1, entries: [dagger]}, {apply: true});
  const older = all.find(card => card.id === id('faerie-dragon-older'));
  store.catalog.importEntries({schemaVersion: 1, entries: [older, ...namedCards]}, {apply: true, withBundledLinks: true});
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-named-alignment';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId});
  const scoped = store.forUser(userId, 'synthetic-named-alignment-session');
  const before = scoped.read();

  for (const [alignment, slugs] of expected) {
    const query = {...named, alignment, sort: 'challenge-desc'};
    const whole = search(scoped, query);
    assert.deepEqual(whole.entries.map(card => card.id).sort(), slugs.map(id).sort());
    assert.equal(whole.total, slugs.length);
    assert.deepEqual(
      slugs.flatMap((_, offset) => search(scoped, {...query, limit: 1, offset}).entries.map(card => card.id)),
      whole.entries.map(card => card.id)
    );
  }
  for (const alignment of ['any', 'restricted', 'weighted', 'chaotic-evil', 'neutral']) {
    assert.equal(search(scoped, {...named, alignment}).total, 0);
  }
  const dew = search(scoped, {...named, alignment: 'chaotic-good', monsterType:'dragon', movement:'fly'});
  assert.deepEqual(dew.entries.map(card => card.name.en), ['Dew']);
  const croaker = search(scoped, {...named, alignment: 'unaligned', monsterType:'beast', movement:'swim'});
  assert.deepEqual(croaker.entries.map(card => card.name.en), ['Old Croaker']);
  assert.ok(search(scoped, {kind:'monster', alignment:'neutral-good', q:'Irven Liel'}).total);
  assert.ok(search(scoped, {kind:'monster', alignment:'any', q:'Commoner'}).total);
  assert.deepEqual(scoped.read(), before);
});

test('a same-ID and same-source replacement cannot inherit a reviewed alignment', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const original = namedCards.find(card => card.id === id('wildemount-elro-aldataur'));
  const replaced = {...original, text:'Другие данные вымышленной карточки.', links:[]};
  store.catalog.importEntries({schemaVersion:1, entries:[replaced]}, {apply:true});
  assert.equal(search(store, {kind:'monster'}).total, 1);
  assert.equal(search(store, {kind:'monster', alignment:'neutral-good'}).total, 0);
  assert.equal(search(store, {...named, alignment:'neutral-good'}).total, 0);
});
