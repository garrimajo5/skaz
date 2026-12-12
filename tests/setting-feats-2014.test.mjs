import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));

test('nine additional WotC feats are searchable and appear in advancement without duplicating earlier books', t => {
  const pack = read('legacy-2014-setting-feats.json');
  const cards = validateCatalog(pack);
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows;
  const sourceIds = new Set(['152', '119', '108', '207', '155']);
  const ids = discovered.filter(row => row.sources.some(code => sourceIds.has(code)))
    .map(row => 'legacy:2014:mechanic:feat-' + row.url.split('/').at(-2).replace(/^\d+-/, '')).sort();
  assert.equal(cards.length, 9);
  assert.deepEqual(cards.map(card => card.id).sort(), ids);

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['phb-feats-first', 'phb-feats-remaining', 'tasha-feats', 'xgte-feats']) {
    writer.importEntries(read('legacy-2014-' + name + '.json'), { apply: true, withBundledLinks: true });
  }
  assert.equal(writer.importEntries(pack, { apply: true }).added, 9);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 9);
  const lookup = id => reader.lookup(new URLSearchParams({ id })).entry;
  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const options = new Set(advancementFeatOptions(character, lookup).map(feat => feat.id));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total, 81);
  assert.equal(options.size, 81);

  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.ok(options.has(card.id));
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }
  assert.match(lookup('legacy:2014:mechanic:feat-strixhaven-mascot').text, /4-й уровень[\s\S]*60 футов[\s\S]*2-го круга/);
  assert.match(lookup('legacy:2014:mechanic:feat-gift-of-gem-dragon').text, /2к8[\s\S]*половину урона/);
});
