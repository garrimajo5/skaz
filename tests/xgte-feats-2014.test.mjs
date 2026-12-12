import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions, featOriginFromChoice } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageData = read('legacy-2014-xgte-feats.json');

test('Xanathar’s fifteen racial feats are visible in search and selectable from the shared reviewed list', t => {
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('109'));
  const ids = discovered.map(row => 'legacy:2014:mechanic:feat-' + row.url.split('/').at(-2).replace(/^\d+-/, '')).sort();
  const cards = validateCatalog(packageData);
  assert.equal(cards.length, 15);
  assert.deepEqual(cards.map(card => card.id).sort(), ids);

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of [
    'legacy-2014-phb-feats-first.json',
    'legacy-2014-phb-feats-remaining.json',
    'legacy-2014-tasha-feats.json',
  ]) writer.importEntries(read(name), { apply: true, withBundledLinks: true });

  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const lookup = id => reader.lookup(new URLSearchParams({ id })).entry;
  assert.equal(advancementFeatOptions(character, lookup).length, 57);
  assert.equal(writer.importEntries(packageData, { apply: true }).added, 15);
  assert.equal(writer.importEntries(packageData, { apply: true }).unchanged, 15);

  const options = new Map(advancementFeatOptions(character, lookup).map(feat => [feat.id, feat]));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(options.size, 72);
  assert.equal(reader.search(query('')).total, options.size);
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.title, 'Xanathar’s Guide to Everything');
    assert.ok(isReviewedCatalogEntry(card));
    assert.match(options.get(card.id).text, /^Требование: /);
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }

  const dragon = 'legacy:2014:mechanic:feat-dragon-fear';
  assert.match(options.get(dragon).text, /Требование: драконорождённый[\s\S]*Сл 8 \+ бонус мастерства \+ модификатор Харизмы/);
  assert.deepEqual(featOriginFromChoice({ catalogId: dragon }, lookup), { catalogId: dragon, agreedWithGm: false });
  assert.deepEqual(featOriginFromChoice({ catalogId: dragon, agreedWithGm: true }, lookup), { catalogId: dragon, agreedWithGm: true });
});


test('racial feat summaries retain both rest intervals and the flame boundary from the printed rules', () => {
  const text = slug => packageData.entries.find(card => card.id === 'legacy:2014:mechanic:feat-' + slug).text;
  assert.match(text('second-chance'), /инициативы в начале боя или после короткого либо длительного отдыха/);
  assert.match(text('orcish-fury'), /урон того же типа[\s\S]*после короткого или длительного отдыха/);
  assert.match(text('flames-of-phlegethos'), /до конца своего следующего хода[\s\S]*не вредит ни тебе, ни твоим вещам/);
});
