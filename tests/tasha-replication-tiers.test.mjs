import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-replication-tiers.json', import.meta.url), 'utf8'));
const cards = validateCatalog(pack);
const levelPrefix = 'legacy:2014:mechanic:artificer-tasha-replicate-magic-item-level-';
const expected = [
  ['six', 6, 8, [
    'boots-of-elvenkind', 'cloak-of-the-manta-ray', 'gloves-of-thievery',
    'lantern-of-revealing', 'pipes-of-haunting', 'ring-of-water-walking',
  ]],
  ['ten', 10, 21, ['efficient-quiver']],
  ['fourteen', 14, 12, ['dimensional-shackles', 'horn-of-blasting']],
];

test('2014 Replicate Magic Item has exactly 41 distinct additional choices and preserves attunement and levels', () => {
  const { bundle } = bundledCatalog();
  const byId = new Map([...bundle.entries, ...reviewedSupplementalReferences()].map(card => [card.id, card]));
  const choices = new Set();

  for (const [label, level, count, withoutAttunement] of expected) {
    const card = byId.get(levelPrefix + label);
    assert.ok(card);
    const items = card.links.filter(id => id.includes(':item:')).map(id => byId.get(id));
    assert.equal(items.length, count);
    assert.equal(card.text.split('\n').filter(line => line.startsWith('• ')).length, count);
    assert.match(card.text, new RegExp('с ' + level + '-го уровня изобретателя'));
    assert.match(card.text, /Варианты из таблиц более низких уровней остаются доступны. На одно изучение выбирается один предмет/);
    assert.deepEqual(items.filter(item => !item.item.attunement).map(item => item.id.split(':').at(-1)).sort(), withoutAttunement);
    assert.ok(card.links.includes(levelPrefix + 'two'));

    for (const item of items) {
      assert.equal(item.ruleset, '5e-2014');
      const name = item.id.endsWith(':efficient-quiver') ? 'Колчан Элонны (Вместительный колчан в справочнике)' : item.name.ru;
      const attunement = item.item.attunement ? 'требует настройки' : 'без настройки';
      assert.ok(card.text.split('\n').includes('• ' + name + ' · ' + attunement), item.id);
      assert.ok(!choices.has(item.id), item.id);
      choices.add(item.id);
    }
  }

  assert.equal(choices.size, 41);
  assert.ok(choices.has('srd51:2014:item:efficient-quiver'));
  assert.ok(!bundle.entries.some(card => card.id.endsWith(':quiver-of-ehlonna')));
});

test('2014 Gloves of Thievery only describe their confirmed Dexterity checks and attunement', () => {
  const gloves = cards.find(card => card.id === 'legacy:2014:item:gloves-of-thievery');
  assert.deepEqual(gloves.item, { type: 'wondrous', rarity: 'uncommon', attunement: false });
  assert.match(gloves.text, /Надетые перчатки невидимы.*\+5 к проверкам Ловкости \(Ловкость рук\).*проверкам Ловкости для вскрытия замков/);
});

test('replication tables and gloves install without changing the game, and every related card opens', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { version } = bundledCatalog();
  store.catalog.installBundled({ version });
  const before = store.read();
  const { added, bundledLinks } = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(added, 4 + bundledLinks.length);
  const repeat = store.catalog.importEntries(pack, { apply: true });
  assert.equal(repeat.added, 0);
  assert.equal(repeat.unchanged, 4);

  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const { entries } = store.catalog.search(new URLSearchParams({ kind: card.kind, q }));
      assert.ok(entries.some(entry => entry.id === card.id), q);
    }
    const { entry, related } = store.catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  assert.deepEqual(store.read(), before);
});
