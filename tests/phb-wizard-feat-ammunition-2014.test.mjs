import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-phb-wizard-feat-ammunition.json');
const [conjuration, brawler, ammunition] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2021/dnd/downloads/PH-Errata.pdf';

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
  ]) writer.importEntries(read(file), { apply: true });
  return { writer, reader };
}

test('the three PHB 2014 references keep the corrected clauses in their own context', () => {
  for (const [card, printedPage, pdfPage] of [[conjuration, 116, 2], [brawler, 170, 3], [ammunition, 146, 3]]) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, source + '#page=' + pdfPage);
    assert.ok(card.source.version.includes('v3.0'));
    assert.ok(card.source.version.includes('с. ' + printedPage));
    assert.equal(card.source.usage, 'original-summary');
    assert.equal(isReviewedCatalogEntry(card), true);
  }
  assert.match(conjuration.text, /исчезает, если получает или наносит урон/);
  assert.match(brawler.text, /персонаж владеет своими безоружными ударами. Он добавляет бонус мастерства к броску/);
  assert.match(brawler.text, /После попадания безоружным ударом или импровизированным оружием в свой ход/);
  assert.match(ammunition.text, /При каждой дальнобойной атаке из оружия со свойством «Боеприпас» расходуется один боеприпас/);
  assert.match(ammunition.text, /зарядить одноручное оружие, нужна свободная рука/);
});

test('each PHB article is searchable by its two names and opens the verified related card', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of [conjuration, brawler, ammunition]) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id), card.links);
  }
  assert.match(lookup(reader, 'srd51:2014:mechanic:grappling').entry.text, /захват удаётся без состязания/);
  assert.match(lookup(reader, 'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition').entry.text, /нет боеприпаса.*дальнобойной атаки/);
});

test('a same-ID house rule for a feat blocks the whole reference import and stays out of protected search', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...brawler, text: 'Тестовое правило ведущего для этой черты.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, brawler.id).entry, personal);
  assert.throws(() => lookup(reader, brawler.id), { status: 404 });
  assert.throws(() => lookup(writer, conjuration.id), { status: 404 });
  assert.throws(() => lookup(writer, ammunition.id), { status: 404 });
});
