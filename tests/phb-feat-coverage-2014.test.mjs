import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions } from '../server/class-feats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const first = read('legacy-2014-phb-feats-first.json');
const remaining = read('legacy-2014-phb-feats-remaining.json');
const ids = pack => pack.entries.map(entry => entry.id).sort();
const featId = name => 'legacy:2014:mechanic:feat-' + name;
const catalogSearch = () => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', limit: '100' });

test('all 42 Player Handbook 2014 observations map exactly once to reviewed in-app feat cards', t => {
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('102'));
  const expected = discovered.map(row => featId(row.url.split('/').at(-2).replace(/^\d+-/, ''))).sort();
  const actual = [...ids(first), ...ids(remaining)].sort();
  assert.equal(actual.length, 42);
  assert.deepEqual(actual, expected);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(first, { apply: true, withBundledLinks: true });
  const installed = writer.importEntries(remaining, { apply: true, withBundledLinks: true });
  assert.equal(installed.added - installed.bundledLinks.length, 34);
  assert.equal(writer.importEntries(remaining, { apply: true, withBundledLinks: true }).unchanged, 34);
  const result = reader.search(catalogSearch());
  assert.equal(result.total, 42);
  assert.deepEqual(result.entries.map(row => row.id).sort(), actual);

  for (const card of validateCatalog(remaining)) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.usage, 'original-summary');
    if (card.id === featId('magic-initiate')) {
      assert.equal(card.source.url, 'https://media.wizards.com/2020/dnd/downloads/SA-Compendium.pdf#page=9');
    } else {
      assert.match(card.source.url, /^https:\/\/5e14\.dnd\.su\/feats\/\d+-/);
    }
    const value = reader.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(value.entry, card);
    assert.deepEqual(value.related.map(({ id }) => id), card.links);
  }
  const lookup = id => reader.lookup(new URLSearchParams({ id })).entry;
  const abilities = { str: 10, dex: 13, con: 12, int: 10, wis: 13, cha: 10 };
  const options = advancementFeatOptions({ characterStats: { abilities } }, lookup);
  assert.equal(options.length, 42);
  const warnings = name => options.find(option => option.id === featId(name)).warnings;
  assert.match(warnings('grappler')[0], /Сила 13/);
  assert.match(warnings('inspiring-leader')[0], /Харизма 13/);
  assert.deepEqual(warnings('defensive-duelist'), []);
  assert.deepEqual(warnings('ritual-caster'), []);
  assert.match(lookup(featId('polearm-master')).text, /пикой/);
  assert.match(lookup(featId('magic-initiate')).text, /именно выбранный для черты класс есть у персонажа/);
  assert.match(lookup(featId('elemental-adept')).text, /получить снова/);
});
