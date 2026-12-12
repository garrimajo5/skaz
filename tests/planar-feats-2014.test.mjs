import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions, featOriginFromChoice } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const scionId = 'legacy:2014:mechanic:feat-scion-of-the-outer-planes';

test('seven Planescape feats share the setting prerequisite card and remain advisory during advancement', t => {
  const pack = read('legacy-2014-planar-feats.json');
  const cards = validateCatalog(pack);
  assert.equal(cards.length, 7);
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('205'));
  assert.deepEqual(cards.map(card => card.source.url).sort(), discovered.map(row => row.url.replace('https://dnd.su/','https://5e14.dnd.su/')).sort());

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['phb-feats-first', 'phb-feats-remaining', 'tasha-feats', 'xgte-feats', 'setting-feats', 'bigby-feats']) {
    writer.importEntries(read('legacy-2014-' + name + '.json'), { apply: true, withBundledLinks: true });
  }
  assert.equal(writer.importEntries(pack, { apply: true, withBundledLinks: true }).added, 7);
  assert.equal(writer.importEntries(pack, { apply: true, withBundledLinks: true }).unchanged, 7);
  const detail = id => reader.lookup(new URLSearchParams({ id }));
  const lookup = id => detail(id).entry;
  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const options = new Set(advancementFeatOptions(character, lookup).map(feat => feat.id));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total, 96);
  assert.equal(options.size, 96);
  assert.equal(cards.filter(card => card.links.includes(scionId)).length, 6);
  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.ok(options.has(card.id));
    assert.deepEqual(detail(card.id).related.map(({ id }) => id), card.links);
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }
  const wandererId = 'legacy:2014:mechanic:feat-planar-wanderer';
  assert.match(lookup(wandererId).text, /любым из пяти вариантов[\s\S]*Сл 20[\s\S]*3к8 психического[\s\S]*30 футах[\s\S]*хотя бы один портал/);
  assert.deepEqual(featOriginFromChoice({ catalogId: wandererId }, lookup), { catalogId: wandererId, agreedWithGm: false });
});
