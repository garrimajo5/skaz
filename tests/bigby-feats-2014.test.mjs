import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const strikeId = 'legacy:2014:mechanic:feat-strike-of-the-giants';

test('eight Bigby feats keep variants in the base card and link the six follow-up choices to it', t => {
  const pack = read('legacy-2014-bigby-feats.json');
  const cards = validateCatalog(pack);
  assert.equal(cards.length, 8);
  assert.equal(new Set(cards.map(card => card.id)).size, 8);
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('198'));
  assert.deepEqual(cards.map(card => card.source.url).sort(), discovered.map(row => row.url.replace('https://dnd.su/','https://5e14.dnd.su/')).sort());

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['phb-feats-first', 'phb-feats-remaining', 'tasha-feats', 'xgte-feats', 'setting-feats']) {
    writer.importEntries(read('legacy-2014-' + name + '.json'), { apply: true, withBundledLinks: true });
  }
  const installed = writer.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(installed.added, 10);
  assert.deepEqual(installed.bundledLinks.sort(), ['phb:2014:spell:armor-of-agathys', 'phb:2014:spell:chromatic-orb']);
  assert.equal(writer.importEntries(pack, { apply: true, withBundledLinks: true }).unchanged, 8);
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const options = new Set(advancementFeatOptions(character, id => lookup(id).entry).map(feat => feat.id));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total, 89);
  assert.equal(options.size, 89);
  const followUps = cards.filter(card => card.links.includes(strikeId));
  assert.equal(followUps.length, 6);
  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.ok(options.has(card.id));
    assert.deepEqual(lookup(card.id).related.map(({ id }) => id), card.links);
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }
  const strike = lookup(strikeId).entry.mechanic.effects;
  for (const kind of ['Облачный','Каменный','Ледяной','Огненный','Холмовой','Штормовой']) {
    assert.ok(strike.some(effect => effect.startsWith(kind + ':')));
    assert.ok(followUps.some(card => card.text.startsWith('Требование: 4-й уровень персонажа') && card.text.includes(kind.slice(0,-2))));
  }
  assert.match(lookup('legacy:2014:mechanic:feat-rune-shaper').entry.text, /половине бонуса мастерства с округлением вниз/);
});
