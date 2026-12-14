import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-common.json', import.meta.url), 'utf8'));
const [layout, beasts, guards] = validateCatalog(pack);

test('Salsvault has baseline dimensions, light, slope and a separate water hazard', () => {
  assert.match(layout.source.url, /#SalsvaultFeatures$/u);
  assert.match(layout.text, /высота потолка составляет 10 футов, высота дверного проёма — 8 футов/u);
  assert.match(layout.text, /понижается к восточной стороне.*«Вечным огнём».*в S8, источники света разрушены/u);
  assert.match(layout.text, /температура остаётся значительно ниже нуля.*хода в ледяной воде действует отдельное правило/u);
});

test('sea beasts retreat at half hit points while constructs cease pursuit at the exit', () => {
  assert.match(beasts.source.url, /#DenizensofSalsvault$/u);
  assert.match(beasts.text, /нападают на персонажей, которые заходят в воду.*половина или меньше, он спасается бегством/u);
  assert.match(guards.source.url, /#DenizensofSalsvault$/u);
  assert.match(guards.text, /Когда персонажи покидают Салсволт, погоня прекращается/u);
  assert.match(guards.text, /Нежить комплекса они не атакуют.*считают эту нежить останками своих создателей/u);
  assert.match(guards.mechanic.effects[0], /когда персонажи покидают комплекс/u);
  assert.match(beasts.mechanic.effects[0], /персонажей, вошедших в воду/u);
});

test('a protected reader can follow twelve links without starting encounters or changing the hero', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-common-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-common-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 12);
    for (const card of [layout, beasts, guards]) {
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
