import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageData = read('legacy-2014-phb-feats-first.json');
const cards = validateCatalog(packageData);
const featQuery = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const grapplerId = 'legacy:2014:mechanic:feat-grappler';
const brawlerId = 'legacy:2014:mechanic:feat-tavern-brawler';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('official PHB feats are available in their own filter with complete internal articles and bilingual search', t => {
  const { writer, reader } = fixture(t);
  writer.importEntries(read('legacy-2014-phb-wizard-feat-ammunition.json'), { apply: true, withBundledLinks: true });
  const installed = writer.importEntries(packageData, { apply: true, withBundledLinks: true });
  assert.equal(installed.added - installed.bundledLinks.length, 8);
  assert.equal(writer.importEntries(packageData, { apply: true, withBundledLinks: true }).unchanged, 8);
  assert.equal(reader.search(featQuery('')).total, 8);
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(isReviewedCatalogEntry(card), true);
    for (const q of [card.name.ru, card.name.en]) {
      assert.deepEqual(reader.search(featQuery(q)).entries.map(entry => entry.id), [card.id]);
    }
    const result = lookup(reader, card.id);
    assert.deepEqual(result.entry, card);
    assert.deepEqual(result.related.map(entry => entry.id), card.links);
  }
  assert.match(lookup(reader, grapplerId).entry.text, /Сила 13/);
  assert.match(lookup(reader, brawlerId).entry.text, /Силу или Телосложение/);
  assert.throws(() => reader.search(new URLSearchParams({kind:'spell',mechanicCategory:'feat'})), { status: 400 });
});

test('a same-ID personal variant cannot be presented as the official feat or overwritten by import', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...cards.find(card => card.id === grapplerId), text: 'Тестовое правило ведущего.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.equal(reader.search(featQuery('Grappler')).total, 0);
  assert.throws(() => writer.importEntries(packageData, { apply: true, withBundledLinks: true }), { status: 409 });
  assert.deepEqual(lookup(writer, grapplerId).entry, personal);
  assert.equal(reader.search(featQuery('')).total, 0);
});
