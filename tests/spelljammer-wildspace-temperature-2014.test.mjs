import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-wildspace-temperature.json');

test('Wildspace temperature keeps preview conditions and 2014 resistance examples separate', () => {
  const [card] = validateCatalog(packageFile);
  assert.match(card.source.url, /dndbeyond\.com\/posts\/1285-/);
  assert.match(card.source.version, /Is It Hot or Cold in Space\?.*Basic Rules 2014/);
  assert.match(card.text, /сопротивление урону холодом в сильный мороз.*сопротивление урону огнём в сильную жару/);
  assert.match(card.text, /согласному существу, которого касается заклинатель.*к одному типу из перечня заклинания.*Концентрация длится до 1 часа/);
  assert.match(card.text, /выпьет «Зелье сопротивления».*к одному установленному для зелья типу урона на 1 час/);
  assert.match(card.text, /температуры, частота проверок и их последствия зависят от правила местности.*Запас воздуха проверь отдельно/);
  assert.ok(isReviewedCatalogEntry(card));
});

test('both temperature names open the checked spell, potion, damage rule and air rules', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const spells = [
    read('legacy-2014-second-circle-summaries.json').entries[0],
    read('legacy-2014-fifth-circle-summaries.json').entries[0]
  ];
  catalog.importEntries({ schemaVersion: 1, entries: spells }, { apply: true });
  for (const file of [
    'legacy-2014-spelljammer-action-speed-errata.json',
    'legacy-2014-spelljammer-wildspace.json',
    'srd51-damage-and-hits-rules.json'
  ]) catalog.importEntries(read(file), { apply: true, withBundledLinks: true });
  const item = read('srd51-potion-of-resistance.json');
  catalog.importEntries(item, { apply: true });
  const [card] = validateCatalog(packageFile);
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const previous = card.links.map(lookup);
  const game = store.read();
  assert.equal(catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(catalog.importEntries(packageFile, { apply: true }).unchanged, 1);
  for (const q of Object.values(card.name)) {
    const found = catalog.search(new URLSearchParams({ q, kind: card.kind, mechanicCategory: 'exploration' }));
    assert.ok(found.entries.some(({ id }) => id === card.id));
  }
  assert.deepEqual(lookup(card.id).entry, card);
  assert.deepEqual(lookup(card.id).related.map(({ id }) => id), card.links);
  const spell = lookup('srd51:2014:spell:protection-from-energy').entry.spell;
  const potion = lookup('srd51:2014:item:potion-of-resistance').entry;
  assert.match(spell.duration, /1 часа/);
  assert.equal(spell.concentration, true);
  assert.match(potion.text, /одному типу урона на 1 час/);
  assert.ok(previous.every(({ entry }) => isReviewedCatalogEntry(entry)));
  assert.deepEqual(card.links.map(lookup), previous);
  assert.deepEqual(store.read(), game);
  assert.deepEqual(store.history(), []);
});
