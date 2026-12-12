import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));

test('Dragonlance feats resolve their prerequisites and complete the 105 observations in the 2014 index', t => {
  const sources = ['phb-feats-first', 'phb-feats-remaining', 'tasha-feats', 'xgte-feats', 'setting-feats', 'bigby-feats', 'planar-feats', 'dragonlance-feats'];
  const packs = sources.map(name => read('legacy-2014-' + name + '.json'));
  const allCards = packs.flatMap(pack => validateCatalog(pack));
  const discovery = read('dndsu-additional-discovery.json').sections.feats.rows;
  assert.equal(discovery.length, 105);
  assert.equal(allCards.length, 105);
  const title = card => card.name.en.toLowerCase().replace(/^gift of the /u, 'gift of ');
  assert.deepEqual(allCards.map(title).sort(), discovery.map(row => row.en.toLowerCase().replace(/^embar of the fire giant$/u, 'ember of the fire giant')).sort());

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const pack of packs) writer.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(writer.importEntries(packs.at(-1), { apply: true, withBundledLinks: true }).unchanged, 9);
  const detail = id => reader.lookup(new URLSearchParams({ id }));
  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const options = new Set(advancementFeatOptions(character, id => detail(id).entry).map(feat => feat.id));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total, 105);
  assert.deepEqual([...options].sort(), allCards.map(card => card.id).sort());
  for (const card of validateCatalog(packs.at(-1))) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(detail(card.id).related.map(({ id }) => id), card.links);
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }
  for (const branch of ['crown', 'rose', 'sword']) {
    assert.match(detail('legacy:2014:mechanic:feat-knight-of-the-' + branch).entry.text, /черта «Оруженосец рыцаря Соламнии»/);
  }
});
