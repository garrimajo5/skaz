import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-palebank-investigation');
const [cabin, entry, bandits] = validateCatalog(pack);

test('Urgon’s house has separate footprint, receipt and trophy checks', () => {
  assert.match(cabin.source.url, /#UrgonsCabin$/u);
  assert.match(cabin.text, /Мила Тено пропускает тех, кто объяснил цель визита/u);
  assert.match(cabin.text, /Расследование\) СЛ 12.*следы нарушителя, ведущие к хижине Тулги/u);
  assert.match(cabin.text, /книжной полки.*Расследование\) СЛ 10.*квитанцию.*1000 зм.*два синих стеклянных флакона/u);
  assert.match(cabin.text, /Природа\) СЛ 15.*йети/u);
});

test('the approach and the bandit interrogation have distinct conditions', () => {
  assert.match(entry.source.url, /#PelcsCuriosities$/u);
  assert.match(entry.text, /ставню.*Атлетика\) СЛ 12/u);
  assert.match(entry.text, /пассивная Мудрость \(Внимательность\) 11.*групповая проверка Ловкости \(Скрытность\) СЛ 10/iu);
  assert.match(bandits.source.url, /#FrontShopArea$/u);
  assert.match(bandits.text, /Пять разбойников.*сражаются, пока не останется один\. Тот сдаётся/u);
  assert.match(bandits.text, /иммунитет к магии, которая усыпляет/u);
  assert.match(bandits.text, /письменный приказ Хулил с указанием Пещеры Квакуна/u);
  assert.match(bandits.text, /Харизмы \(Запугивание\) СЛ 10.*два месяца назад.*поиски ничего не дали.*скрывается в Пещере Квакуна/u);
});

test('the Palebank investigations keep thirteen reachable links and never change game state', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(read('srd51-ordinary-weapons'), { apply: true });
    store.catalog.importEntries(read('srd51-ordinary-adventuring-gear'), { apply: true });
    store.catalog.importEntries(read('srd51-frozen-sick-linked-weapons'), { apply: true });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-frozen-sick-palebank-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-frozen-sick-palebank-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 13);
    for (const card of [cabin, entry, bandits]) {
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
