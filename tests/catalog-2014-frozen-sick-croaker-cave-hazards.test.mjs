import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-croaker-cave-hazards');
const [pit, fire, chest] = validateCatalog(pack);
const lookup = (reader, id) => reader.catalog.lookup(new URLSearchParams({ id }));

test('the C4 pit and the C6 campfire retain their distinct triggers', () => {
  assert.match(pit.source.url, /#C4BanditCamp$/u);
  assert.match(pit.text, /спальников.*яму глубиной 10 футов.*Мудрости \(Внимательность\) СЛ 10/u);
  assert.match(pit.text, /не заметил её и ступил на спальник.*3 \(1к6\) дробящего урона.*сбитым с ног.*разбойников из C2/u);
  assert.match(fire.source.url, /#C6HulilsCavern$/u);
  assert.match(fire.text, /3 \(1к6\) урона огнём.*впервые в свой ход входит в область костра или начинает ход внутри этой области/u);
});

test('the C6 chest distinguishes individual exposure when removing powder from the cloud', () => {
  assert.match(chest.source.url, /#C6HulilsCavern$/u);
  assert.match(chest.text, /Мудрости \(Внимательность\) СЛ 12.*отверстия.*порошок/u);
  assert.match(chest.text, /Ловкости СЛ 15 с инструментами вора.*При провале именно работавший.*Телосложения СЛ 11/u);
  assert.match(chest.text, /ауру школы Воплощения.*касается сундука, не произнеся молитву Тиамат.*порошок ещё на месте.*15 футов перед сундуком.*Каждое существо.*Телосложения СЛ 11/u);
});

test('the proposed cave rules are discoverable and link to protected entries after idempotent install', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(read('srd51-ordinary-adventuring-gear'), { apply: true });
    const arrow = read('srd51-frozen-sick-linked-weapons').entries.find(entry => entry.id === 'srd51:2014:item:arrows-plus-1');
    store.catalog.importEntries({ schemaVersion: 1, entries: [arrow] }, { apply: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-croaker-cave-hazards-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-croaker-cave-hazards-view');
    const before = reader.read();
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 11);
    for (const card of [pit, fire, chest]) {
      const detail = lookup(reader, card.id);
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
