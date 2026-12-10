import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-class-spell-recovery.json');
const [wizard, druid, warlock] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const file of [
    'legacy-2014-spell-targeting-and-areas.json',
    'legacy-2014-spell-range-duration-slots.json',
    'legacy-2014-wizard-spellbook-preparation.json',
  ]) writer.importEntries(read(file), { apply: true });
  return { writer, reader };
}

test('recovery references distinguish the three class features and their limits', () => {
  assert.match(wizard.text, /С 1-го уровня после завершения короткого отдыха.*потраченные ячейки/);
  assert.match(wizard.text, /один раз в день/);
  assert.match(wizard.text, /Сумма не должна превышать половину уровня волшебника, округлённую вверх/);
  assert.match(wizard.text, /5-го круга или ниже/);
  assert.match(wizard.text, /3 уровня воина, предел от этого не меняется/);
  assert.match(druid.text, /Друид Круга Земли.*на 2-м уровне друида/);
  assert.match(druid.text, /Сумма кругов выбранных ячеек.*половину уровня друида с округлением вверх/);
  assert.match(druid.text, /не выше 5-го круга/);
  assert.match(druid.text, /нужно завершить продолжительный отдых/);
  assert.match(warlock.text, /Все ячейки этого запаса одного круга/);
  assert.match(warlock.text, /короткого или продолжительного отдыха восстанавливаются все потраченные ячейки Магии договора/);
  assert.match(warlock.text, /обычной ячейкой — известное заклинание колдуна/);
});

test('public recovery references are searchable, connect the examples and install once', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of [wizard, druid, warlock]) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'spellcasting' }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  assert.ok(wizard.links.includes(druid.id));
  assert.ok(druid.links.includes(wizard.id));
});

test('a same-ID personal natural recovery rule blocks all additions and stays private', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...druid, links: [], text: 'У этого друида свой порядок восстановления.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.equal(isReviewedCatalogEntry(personal), false);
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, druid.id).entry, personal);
  assert.throws(() => lookup(writer, wizard.id), { status: 404 });
  assert.throws(() => lookup(writer, warlock.id), { status: 404 });
  assert.throws(() => lookup(reader, druid.id), { status: 404 });
});