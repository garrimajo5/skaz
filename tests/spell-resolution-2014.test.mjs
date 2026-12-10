import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

function readPack(filename) {
  return JSON.parse(readFileSync(new URL('../catalog/' + filename, import.meta.url), 'utf8'));
}

const pack = readPack('legacy-2014-spell-resolution.json');
const [savingThrows, attackRolls] = validateCatalog(pack);

function lookup(catalog, id) {
  return catalog.lookup(new URLSearchParams({ id }));
}

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(readPack('legacy-2014-spell-targeting-and-areas.json'), { apply: true });
  return { writer, reader };
}

test('saving throws and spell attack references are searchable, connected and installed only once', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 2);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 2);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 2);
  assert.equal(writer.coverage().total, total + 2);

  for (const entry of [savingThrows, attackRolls]) {
    for (const q of [entry.name.ru, entry.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'spellcasting' }));
      assert.deepEqual(match.entries.map(card => card.id), [entry.id]);
    }
    const detail = lookup(reader, entry.id);
    assert.deepEqual(detail.entry, entry);
    assert.deepEqual(detail.related.map(card => card.id).sort(), entry.links);
  }
  assert.ok(savingThrows.links.includes(attackRolls.id));
  assert.ok(attackRolls.links.includes(savingThrows.id));
});

test('2014 spell saving throws and spell attacks distinguish thresholds, casters and close-range disadvantage', () => {
  assert.match(savingThrows.text, /бросает цель/);
  assert.match(savingThrows.text, /При равенстве спасбросок успешен/);
  assert.match(savingThrows.text, /8 \+ модификатор заклинательной характеристики \+ бонус мастерства/);
  assert.match(savingThrows.text, /предмет задаёт собственную СЛ/);
  assert.match(savingThrows.text, /спасбросок Ловкости.*получает половину урона/);
  assert.match(attackRolls.text, /бросает заклинатель/);
  assert.match(attackRolls.text, /d20 с итоговым бонусом должен сравняться с КД или превысить его/);
  assert.match(attackRolls.text, /Натуральная 1 означает промах, натуральная 20 даёт критическое попадание/);
  assert.match(attackRolls.text, /кости урона атаки дважды/);
  assert.match(attackRolls.text, /в пределах 5 футов.*которое видит тебя и не является недееспособным/);
  assert.match(attackRolls.text, /«Огненный снаряд» требует дальнюю атаку, а «Электрошок» — рукопашную/);
});

test('a same-ID personal attack rule prevents public import of either reference', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...attackRolls, text: 'Другой порядок разрешения атаки для этой кампании.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.equal(isReviewedCatalogEntry(personal), false);
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, attackRolls.id).entry, personal);
  assert.throws(() => lookup(writer, savingThrows.id), { status: 404 });
  assert.throws(() => lookup(reader, attackRolls.id), { status: 404 });
});