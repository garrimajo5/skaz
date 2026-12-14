import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-infected-npcs.json', import.meta.url), 'utf8'));
const [timeline] = validateCatalog(pack);
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({ id }));
const diseaseId = 'legacy:2014:mechanic:wildemount-frozen-sick-frigid-woe';
const endingId = 'legacy:2014:mechanic:wildemount-frozen-sick-conclusion';

test('Frozen Sick keeps all three survival minima and the two options for resolving NPC outcomes', () => {
  assert.equal(timeline.source.url, 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick#NPCsInfectedwithFrozenWoe');
  assert.match(timeline.text, /Ирвена и его семьи есть как минимум 60 дней до возможной смерти/u);
  assert.match(timeline.text, /Хулил Лутан этот срок составляет минимум 30 дней, у Тулги Лутан — минимум 20/u);
  assert.match(timeline.text, /раз в 10 дней делать за этих персонажей спасброски от болезни или сам решить их судьбу/u);
  assert.match(timeline.text, /Заражённым героям отслеживай дни отдельно/iu);
});

test('the installed timeline links the original disease, the sisters and ending, preserving the game and existing records', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());

  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const ordinaryWeapons = JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-weapons.json', import.meta.url), 'utf8'));
  store.catalog.importEntries(ordinaryWeapons, { apply: true });
  const weapons = JSON.parse(readFileSync(new URL('../catalog/srd51-frozen-sick-linked-weapons.json', import.meta.url), 'utf8'));
  const dagger = weapons.entries.find(entry => entry.id === 'srd51:2014:item:dagger-plus-1');
  store.catalog.importEntries({ schemaVersion: 1, entries: [dagger] }, { apply: true });
  const prerequisiteFiles = ['frigid-woe', 'named-npcs', 'tulgi-cabin', 'salsvault-finale'];
  for (const name of prerequisiteFiles) {
    const file = new URL('../catalog/legacy-2014-frozen-sick-' + name + '.json', import.meta.url);
    store.catalog.importEntries(JSON.parse(readFileSync(file, 'utf8')), { apply: true, withBundledLinks: true });
  }
  const oldDisease = lookup(store, diseaseId);
  const oldEnding = lookup(store, endingId);
  assert.equal(store.catalog.importEntries(pack).added, 1);
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 1);
  for (const q of Object.values(timeline.name)) {
    const {entries} = store.catalog.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'exploration' }));
    assert.ok(entries.some(entry => entry.id === timeline.id));
  }
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-frozen-sick-timeline-reader';
  store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-frozen-sick-timeline-client');
  const before = reader.read();
  const detail = lookup(reader, timeline.id);
  assert.ok(isReviewedCatalogEntry(detail.entry));
  assert.deepEqual(detail.related.map(entry => entry.id).sort(), [
    diseaseId,
    endingId,
    'legacy:2014:monster:wildemount-hulil-lutan',
    'legacy:2014:monster:wildemount-tulgi-lutan',
  ].sort());
  assert.deepEqual(lookup(reader, diseaseId), oldDisease);
  assert.deepEqual(lookup(reader, endingId), oldEnding);
  assert.deepEqual(reader.read(), before);
});
