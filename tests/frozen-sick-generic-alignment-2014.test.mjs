import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = read('legacy-2014-frozen-sick-monster-alignments').entries;
const references = reviewedSupplementalReferences();
const cards = Object.keys(records).map(id => references.find(entry => entry.id === id));
const search = (store, params) => store.catalog.search(new URLSearchParams({kind:'monster', ...params}));

test('three verified generic alignments combine with card filters and never count as named NPCs', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  store.catalog.importEntries({ schemaVersion: 1, entries: cards }, { apply: true, withBundledLinks: true });
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-frozen-generic-alignment';
  store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-frozen-generic-alignment-view');
  const before = reader.read();
  const moves = ['fly', 'walk', 'burrow'];
  for (const [index, card] of cards.entries()) {
    const {sourceUrl, alignment} = records[card.id];
    assert.equal(card.source.url, sourceUrl);
    const query = { q: card.name.en, alignment, monsterType: card.monster.type, movement: moves[index] };
    assert.deepEqual(search(reader, query).entries.map(row => row.id), [card.id]);
    assert.equal(search(reader, {...query, namedNpc:'verified'}).total, 0);
    assert.equal(search(reader, {...query, alignment:'chaotic-evil'}).total, 0);
    assert.equal(search(reader, {...query, alignment:'any'}).total, 0);
  }
  assert.ok(search(reader, {q:'Griffon', alignment:'unaligned', movement:'fly'}).entries.some(row => row.id === 'srd51:2014:monster:griffon'));
  assert.deepEqual(reader.read(), before);
});

test('same-ID and same-source copies still cannot claim a verified alignment after altering content', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());

  const original = cards[1];
  const changed = {...original, text:'Вымышленная локальная карточка с другим текстом.', links:[]};
  store.catalog.importEntries({ schemaVersion: 1, entries: [changed] }, { apply:true });
  assert.equal(search(store, {q:'Revenant'}).total, 1);
  assert.equal(search(store, {q:'Revenant', alignment:'neutral'}).total, 0);
});
