import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-artificer-eberron-errata.json');
const [cannon, replicate, servant] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2020/dnd/downloads/ERftLW-Errata.pdf';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const file of ['legacy-2014-spell-targeting-and-areas.json', 'legacy-2014-spell-range-duration-slots.json']) {
    writer.importEntries(read(file), { apply: true });
  }
  return { writer, reader };
}

test('the Eberron articles retain the edition, source page and actual corrected conditions', () => {
  for (const [card, printedPage, pdfPage] of [[cannon, 59, 1], [replicate, 63, 2], [servant, 62, 1]]) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, source + '#page=' + pdfPage);
    assert.match(card.source.version, new RegExp('v2\\.0.*с\\. ' + printedPage));
    assert.equal(card.source.usage, 'original-summary');
    assert.equal(isReviewedCatalogEntry(card), true);
  }
  assert.match(cannon.text, /ячейка тратится именно на её создание/);
  assert.match(cannon.text, /невосприимчива к урону ядом и психическому урону/);
  assert.match(replicate.text, /обычный магический предмет, кроме свитка или зелья/);
  assert.match(replicate.text, /2-го уровня.*наручный клинок и протез конечности.*6-го уровня.*ножны волшебной палочки/);
  assert.match(replicate.text, /10-го уровня появилось Ожерелье адаптации. Оно требует настройки/);
  assert.match(servant.text, /сняла требование 6-го уровня.*самоцвет или кристалл стоимостью от 100 зм/);
  assert.match(servant.text, /слуга ходит сразу после изобретателя.*той же инициативе/);
  assert.match(servant.text, /недееспособен, слуга сам выбирает действие/);
  assert.match(servant.text, /Если умирает изобретатель или сам слуга, исчезает слуга, а сердце остаётся там, где он находился/);
  assert.match(servant.text, /используй бонус изобретателя/);
});

test('protected search opens the three Eberron references and their playable examples', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of [cannon, replicate, servant]) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  assert.equal(lookup(reader, 'srd51:2014:item:necklace-of-adaptation').entry.item.attunement, true);
});

test('a same-ID personal cannon reference prevents the other two additions and remains invisible publicly', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...cannon, text: 'Тестовое правило хозяина кампании о пушке.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, cannon.id).entry, personal);
  assert.throws(() => lookup(reader, cannon.id), { status: 404 });
  assert.throws(() => lookup(writer, replicate.id), { status: 404 });
  assert.throws(() => lookup(writer, servant.id), { status: 404 });
});
