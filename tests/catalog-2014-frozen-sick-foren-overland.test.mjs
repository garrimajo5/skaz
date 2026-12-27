import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-foren-overland.json', import.meta.url), 'utf8'));
const [story, travel, finding] = validateCatalog(pack);

test('Orvo identifies the location, distinguishes his theory and preserves what the dwarves knew', () => {
  assert.match(story.source.url, /#OrvosStory$/u);
  assert.match(story.text, /200 милях к северо-западу.*ледяным мефитом.*По мнению Орво/u);
  assert.match(story.text, /три помещения.*оживлённые доспехи.*не знали, что содержат флаконы/u);
  assert.ok(story.links.includes(travel.id));
});

test('Foren separates the mileage, conditional pace and later success thresholds', () => {
  assert.match(travel.source.url, /#OverlandTravel$/u);
  assert.match(travel.text, /200 миль.*первых 40 миль/u);
  assert.match(travel.text, /Морозная хворь.*ниже 25 футов.*скорость самого медленного/u);
  assert.match(travel.text, /15–20 футах.*12 миль медленно, 18 обычным ходом или 24 быстро/u);
  assert.match(travel.text, /5–10 футах.*6, 12 и 18 миль/u);
  assert.match(finding.source.url, /#FindingSalsvault$/u);
  assert.match(finding.text, /200 миль.*один.*каждый день.*СЛ 15/u);
  assert.match(finding.text, /провале.*не находит.*успехе.*1к4 часа.*выше СЛ на 5 или больше.*сразу/u);
});

test('the protected reference resolves eleven links and never advances the game', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-foren-travel-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-foren-travel-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 11);
    for (const card of [story, travel, finding]) {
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
