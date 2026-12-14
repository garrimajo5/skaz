import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-croaker-entrance.json', import.meta.url), 'utf8'));
const [entrance, training, bats] = validateCatalog(pack);

test('the first three Croaker Cave rooms preserve detection, specific advantages and retreat conditions', () => {
  assert.match(entrance.text, /Днём и в ясную лунную ночь.*25 футов.*западной стены с южной стороны/u);
  assert.match(entrance.text, /две гигантские ледяные лягушки.*начинается бой.*разбойники из C2/u);
  assert.match(training.text, /один дварф и два эльфа.*с двумя гигантскими ледяными лягушками/u);
  assert.match(training.text, /ушли проверить, что случилось в соседних помещениях.*лягушки прячутся/u);
  assert.match(training.text, /шесть мёртвых летучих мышей.*преимущество на следующую проверку Мудрости \(Уход за животными\).*этой лягушки/u);
  assert.match(bats.text, /светом или громким шумом.*атакуют источник.*половина хитов или меньше.*улетает из всего пещерного комплекса/u);
  assert.match(bats.text, /в C3 вспыхивает бой, разбойники из C2/u);
});

test('protected readers can navigate the ten links and reinstall the three guides without changing the saved game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  store.catalog.importEntries(pack, { apply:true, withBundledLinks:true });
  assert.equal(store.catalog.importEntries(pack, { apply:true }).unchanged, 3);

  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-croaker-entrance';
  store.access.apply({ action:'bootstrap-owner', userId, displayName:'Synthetic reader', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-croaker-entrance-window');
  const before = reader.read();

  assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 10);
  for (const card of [entrance, training, bats]) {
    const {entry, related} = reader.catalog.lookup(new URLSearchParams({id:card.id}));
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(related.map(link=>link.id).sort(), [...card.links].sort());
    for (const q of Object.values(card.name)) {
      const {entries} = reader.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
      assert.ok(entries.some(result => result.id === card.id));
    }
  }
  assert.deepEqual(reader.read(), before);
});
