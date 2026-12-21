import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions, multiclassFeatOptions } from '../server/class-feats.mjs';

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
  for(const wis of [undefined,12,13]){
    const snapshot={characterStats:{abilities:{...abilities,wis}},classFeats:[{catalogId:featId('grappler')},{catalogId:featId('elemental-adept')}]};
    const ordinary=advancementFeatOptions(snapshot,lookup,4);
    const multi=multiclassFeatOptions(snapshot,lookup,4);
    assert.deepEqual(multi.map(row=>[row.id,row.warnings.map(warning=>warning.message)]),
     ordinary.map(row=>[row.id,row.warnings]));
    const ritual=multi.find(row=>row.id===featId('ritual-caster'));
    assert.deepEqual(ritual.warnings,wis===12?[{
     code:'feat-ability-prerequisite',abilities:['int','wis'],minimum:13,
     message:'Требование: Интеллект или Мудрость 13 или выше. У героя 10 и 12. Выбор доступен.',
    }]:[]);
  }
  assert.match(lookup(featId('polearm-master')).text, /пикой/);
  assert.match(lookup(featId('magic-initiate')).text, /именно выбранный для черты класс есть у персонажа/);
  assert.match(lookup(featId('elemental-adept')).text, /получить снова/);
});
