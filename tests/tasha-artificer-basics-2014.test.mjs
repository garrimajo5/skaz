import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const currentPack = read('legacy-2014-tasha-artificer-basics.json');
const [previousInfusions] = validateCatalog(read('history/2026-12-12/tasha-infusion-index-link-prior.json'));
// Exercise the original plain import with the dependencies that accompanied that version.
const pack = { ...currentPack, entries: currentPack.entries.map(card => card.id === previousInfusions.id ? previousInfusions : card) };
const cards = validateCatalog(pack);
const [preparation, tools, infusions] = cards;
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
    'legacy-2014-artificer-published-corrections.json',
    'legacy-2014-tasha-artillerist.json',
  ]) {
    writer.importEntries(read(file), { apply: true });
  }
  return { writer, reader };
}

test('Tasha preparation rounds down and does not use higher multiclass slots to prepare more spells', () => {
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.match(card.source.version, /Tasha’s Cauldron of Everything/);
    assert.match(card.source.terms, /Полная цифровая глава издателя пока недоступна/);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.match(preparation.text, /округлённую вниз.*Минимум одно/);
  assert.match(preparation.text, /специальности идут сверх этого числа/);
  assert.match(preparation.text, /уровням каждого класса/);
  assert.match(preparation.text, /изобретателя с округлением вверх/);
  assert.match(preparation.text, /2 \+ 5 = 7.*четыре ячейки 1-го, три 2-го, три 3-го и одна 4-го круга/);
  assert.match(preparation.text, /Если этим умением владеет один класс/);
  assert.match(tools.text, /материальный компонент M.*воровские или ремесленные инструменты, которыми владеешь/);
  assert.match(tools.text, /2-го уровня.*предмет, на котором действует твоя инфузия/);
  assert.match(tools.text, /умение другого класса/);
  assert.match(tools.text, /Дорогой или расходуемый материал/);
  assert.match(infusions.text, /четыре известных инфузии и до двух предметов/);
  assert.match(infusions.text, /можно заменить одну ранее изученную инфузию/);
  assert.match(infusions.text, /За один продолжительный отдых.*к нескольким предметам в пределах лимита/);
  assert.match(infusions.text, /На предмете действует одна инфузия.*одна выбранная инфузия действует на одном предмете/);
  assert.match(infusions.text, /первой прекращается самая старая/);
  assert.match(infusions.text, /правила кампании разрешают больше/);
});

test('each Artificer reference is searchable in both languages and opens its real dependencies', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of cards) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
});

test('a same-ID house rule for an infusion stops the whole package and remains private', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...infusions, text: 'Тестовое правило ведущего для этой инфузии.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, infusions.id).entry, personal);
  assert.throws(() => lookup(reader, infusions.id), { status: 404 });
  assert.throws(() => lookup(writer, preparation.id), { status: 404 });
  assert.throws(() => lookup(writer, tools.id), { status: 404 });
});
