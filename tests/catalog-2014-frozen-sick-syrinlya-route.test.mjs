import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-syrinlya-route.json', import.meta.url), 'utf8'));
const [request, voyage, chest] = validateCatalog(pack);

test('Elro pays for the completed investigation and makes a separate offer for the cure', () => {
  assert.match(request.source.url, /#JollyDwarf$/u);
  assert.match(request.text, /треснувший флакон.*выдаёт обещанные за расследование 100 зм/u);
  assert.match(request.text, /предлагает за 200 зм.*день на подготовку.*перед отплытием герои достигают 2-го уровня/u);
  assert.ok(request.links.includes(voyage.id));
});

test('the voyage has a fixed duration and the chest is operated by the Buyer for objects', () => {
  assert.match(voyage.source.url, /#VoyageoftheRemorhaz$/u);
  assert.match(voyage.text, /Путь до Сиринлии на острове Форен занимает девять дней.*выбором ведущего/u);
  assert.match(voyage.text, /Морго Делвур.*Орво Мустава.*а остальное передать Покупателю/u);
  assert.ok(voyage.links.includes(chest.id));
  assert.match(chest.source.url, /#TheBuyer$/u);
  assert.match(chest.text, /ауру школы вызова.*Покупатель может перенести предмет.*в Утодурне или Пейлбанке/u);
  assert.match(chest.text, /места известны властям.*договориться с Покупателем/u);
});

test('an authorized reference reader can find all three cards and nine links without changing the game', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-syrinlya-route-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-syrinlya-route-view');
    const before = reader.read();
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    for (const card of [request, voyage, chest]) {
      const detail = reader.catalog.lookup(new URLSearchParams({ id: card.id }));
      assert.deepEqual(detail.entry, card);
      assert.equal(card.links.length, 3);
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
