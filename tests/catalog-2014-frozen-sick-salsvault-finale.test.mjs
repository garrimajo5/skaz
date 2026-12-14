import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-finale.json', import.meta.url), 'utf8'));
const [weapons, golem, ending] = validateCatalog(pack);

test('the weapons and the locked golem use their own encounter triggers', () => {
  assert.match(weapons.source.url, /#S15AnimatedWeaponStorage$/u);
  assert.match(weapons.text, /Пять летающих мечей.*нападают на вошедших персонажей/u);
  assert.match(weapons.text, /труднопроходимую местность.*падает ничком.*2 \(1к4\) колющего урона/u);
  assert.match(weapons.text, /между S4 и S5 переносит существо в середину S15/u);
  assert.match(golem.source.url, /#S16GolemLaboratory$/u);
  assert.match(golem.text, /запертой каменной двери S16 виден красный косой крест.*открывают её.*бросается повреждённый голем/u);
  assert.match(golem.text, /5 хитов.*берсерка.*одной рукой.*нет мультиатаки/u);
});

test('delivery, payment, the disease outcome and level three remain distinct', () => {
  assert.match(ending.source.url, /#ConcludingtheAdventure$/u);
  assert.match(ending.text, /случайные встречи.*или оставить переход спокойным/u);
  assert.match(ending.text, /Покупателем.*телепортировал лекарство.*После доставки.*200 зм/u);
  assert.match(ending.text, /не добыли противоядие вовремя.*Ирвен и ещё трое.*умирают/u);
  assert.match(ending.text, /В конце приключения герои достигают 3-го уровня/u);
});

test('a protected reader can follow twelve links without starting encounters or advancing the hero', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-finale-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-finale-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 12);
    for (const card of [weapons, golem, ending]) {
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
