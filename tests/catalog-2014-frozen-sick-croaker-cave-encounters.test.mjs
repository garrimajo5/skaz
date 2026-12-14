import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-croaker-cave-encounters');
const [ferry, hulil, bandit] = validateCatalog(pack);

test('the same Animal Handling check can prevent the attack and win passage', () => {
  assert.match(ferry.source.url, /#C5OldCroakersPool$/u);
  assert.match(ferry.text, /Мудрости \(Уход за животными\) СЛ 15.*не нападать.*этим же успехом.*по одному/u);
});

test('Hulil and the captured bandit have separate conditions and outcomes', () => {
  assert.match(hulil.source.url, /#C6HulilsCavern$/u);
  assert.match(hulil.text, /бой в C5 не выдаёт им присутствия персонажей.*воздержаться от враждебных действий и объяснить свой приход/u);
  assert.match(hulil.text, /состязание Харизмы \(Обман\) против её Мудрости \(Проницательность\)/u);
  assert.match(hulil.text, /захватив Хулил или Рэйгрина.*Харизмы \(Запугивание\) СЛ 14/u);
  assert.match(bandit.source.url, /#UttolotBandits$/u);
  assert.match(bandit.text, /Захваченного разбойника.*Харизмы \(Запугивание\) СЛ 10/u);
  assert.match(bandit.text, /оплатить лечение выручкой от вещей, которые её сестра Тулги украла/u);
});

test('the three cave references keep thirteen reachable links and never change game state', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(read('srd51-ordinary-adventuring-gear'), { apply: true });
    const arrow = read('srd51-frozen-sick-linked-weapons').entries.find(entry => entry.id === 'srd51:2014:item:arrows-plus-1');
    store.catalog.importEntries({ schemaVersion: 1, entries: [arrow] }, { apply: true });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-frozen-sick-croaker-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-frozen-sick-croaker-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 13);
    for (const card of [ferry, hulil, bandit]) {
      const detail = reader.catalog.lookup(new URLSearchParams({ id: card.id }));
      assert.deepEqual(detail.entry, card);
      assert.deepEqual(detail.related.map(link => link.id).sort(), [...card.links].sort());
      for (const q of Object.values(card.name)) {
        const results = reader.catalog.search(new URLSearchParams({ q, kind: card.kind, mechanicCategory: 'exploration' }));
        assert.ok(results.entries.some(row => row.id === card.id));
      }
    }
    assert.deepEqual(reader.read(), before);
  } finally {
    store.close();
  }
});
