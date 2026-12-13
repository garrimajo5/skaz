import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-planar-and-astral-travel.json');

test('Spelljammer mental flight and Basic Rules planar travel have distinct sources and conditions', () => {
  const [astral, planar] = validateCatalog(packageFile);
  assert.match(astral.source.url, /dndbeyond\.com\/posts\/1238-/);
  assert.match(astral.source.version, /Michael Galvis.*Into the Astral Sea/);
  assert.match(astral.text, /направление, когда думает о месте назначения в Астральном море или Диком космосе.*пятикратному значению Интеллекта в футах.*Интеллекте 12 скорость составляет 60 футов/);
  assert.match(astral.text, /не стареют и обходятся без еды и питья.*предпросмотре D&D Beyond.*дыхание там также не требуется.*возвращения в Дикий космос потребности в еде, питье и воздухе снова действуют/);
  assert.match(astral.text, /При накладывании «Астральной проекции».*физическое остаётся на исходном плане/);
  assert.match(planar.source.url, /basic-rules-2014\/appendix-d-the-planes-of-existence#PlanarTravel/);
  assert.match(planar.text, /портал соединяет конкретные места на двух планах/i);
  assert.match(planar.text, /Уход в иной мир.*в общих чертах.*знаешь последовательность знаков круга телепортации на другом плане.*ближайшей свободной точке рядом с кругом.*Врата» открывают проход в заданную точку/);
  assert.match(planar.text, /Эфирность.*в Пограничный Эфир.*Астральная проекция.*в Астральный план/);
  assert.ok([astral, planar].every(isReviewedCatalogEntry));
});

test('both travel references are searchable, connect to real spells and keep the game unchanged', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const cards = validateCatalog(packageFile);
  const ownIds = new Set(cards.map(({ id }) => id));
  const links = [...new Set(cards.flatMap(({ links }) => links))].filter(id => !ownIds.has(id));
  const sourceSpells = [
    read('legacy-2014-second-circle-summaries.json').entries.find(({ id }) => id === 'legacy:2014:spell:air-bubble'),
    read('legacy-2014-fifth-circle-summaries.json').entries.find(({ id }) => id === 'legacy:2014:spell:create-spelljamming-helm')
  ];
  catalog.importEntries({ schemaVersion: 1, entries: sourceSpells }, { apply: true });
  for (const file of ['legacy-2014-spelljammer-action-speed-errata.json', 'legacy-2014-spelljammer-wildspace.json']) {
    catalog.importEntries(read(file), { apply: true, withBundledLinks: true });
  }
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const original = links.map(lookup);
  const snapshot = store.read();

  assert.equal(catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 2);
  assert.equal(catalog.importEntries(packageFile, { apply: true }).unchanged, 2);
  for (const card of cards) {
    assert.deepEqual(lookup(card.id).entry, card);
    assert.deepEqual(lookup(card.id).related.map(({ id }) => id), card.links);
    for (const q of Object.values(card.name)) {
      const result = catalog.search(new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'exploration', q }));
      assert.ok(result.entries.some(({ id }) => id === card.id));
    }
  }
  const reverseRoutes = new Map([
    ['legacy:2014:mechanic:spelljammer-wildspace-air', cards[0].id],
    ['srd51:2014:spell:astral-projection', cards[1].id]
  ]);
  for (const previous of original) {
    const current = lookup(previous.entry.id);
    assert.deepEqual(current.entry, previous.entry);
    const expected = previous.related.map(({ id }) => id);
    if (reverseRoutes.has(previous.entry.id)) expected.push(reverseRoutes.get(previous.entry.id));
    assert.deepEqual(current.related.map(({ id }) => id), expected);
  }
  assert.ok(original.every(({ entry }) => isReviewedCatalogEntry(entry)));
  for (const [slug, level] of [['astral-projection', 9], ['plane-shift', 7], ['gate', 9], ['etherealness', 7]]) {
    assert.equal(lookup('srd51:2014:spell:' + slug).entry.spell.level, level);
  }
  assert.equal(lookup('srd51:2014:spell:plane-shift').entry.name.ru, 'Уход в иной мир');
  assert.deepEqual(store.read(), snapshot);
  assert.deepEqual(store.history(), []);
});
