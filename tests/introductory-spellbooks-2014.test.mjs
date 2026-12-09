import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { normalizeName } from '../scripts/audit-dndsu-names.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const report = read('introductory-spellbooks-2014');
const expectedCastingStarts = {
  '1 action': '1 действие',
  '1 bonus action': '1 бонусное действие',
  '1 reaction': '1 реакция',
  '1 minute': '1 минут',
  '10 minutes': '10 минут',
};

function search(catalog, filters) {
  return catalog.search(new URLSearchParams({ kind: 'spell', limit: '100', ...filters })).entries;
}

test('the 2014 Starter Set and 2019 Essentials rulebooks map to 76 playable spells', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  store.catalog.importEntries(read('phb-2014-spell-summaries-2-5'), { apply: true });

  const cardsByLevel = [0, 1, 2, 3].map(level => search(store.catalog, { level: String(level) }));
  const mapped = new Set();
  const schoolDifferences = [];
  assert.deepEqual(report.publications.map(book => [book.id, book.spellHeaders.length]), [
    ['starter-set-2014', 53],
    ['essentials-kit-2019', 74],
  ]);

  for (const book of report.publications) {
    for (const row of book.spellHeaders) {
      const label = book.id + ' p.' + row.pdfPage + ' ' + row.name;
      const candidates = cardsByLevel[row.level].filter(card => normalizeName(card.name.en) === normalizeName(row.name));
      assert.equal(candidates.length, 1, label);
      const [card] = candidates;
      mapped.add(card.id);
      assert.equal(card.ruleset, '5e-2014', label);
      assert.ok(card.text.trim(), label);
      assert.equal(card.spell.level, row.level, label);
      assert.deepEqual(card.spell.components.toSorted(), row.components, label);
      assert.equal(card.spell.ritual, row.ritual, label);
      assert.equal(card.spell.concentration, row.concentration, label);
      const feet = /^(\d+) feet$/.exec(row.range);
      // A Self range can describe an area, which the catalog stores separately
      // in the descriptions. Only compare the range origin here.
      assert.deepEqual(card.spell.range, feet ? { type: 'feet', feet: +feet[1] } :
        { type: row.range.split(' ')[0].toLowerCase() }, label);
      assert.ok(expectedCastingStarts[row.castingTime], label);
      assert.ok(card.spell.castingTime.startsWith(expectedCastingStarts[row.castingTime]), label);
      if (card.spell.school !== row.school) {
        schoolDifferences.push([book.id, row.pdfPage, card.id, row.school, card.spell.school]);
      }
    }
  }

  assert.equal(mapped.size, 76);
  // PHB 2014 errata corrects the school shown in the 2014 Starter Set.
  assert.deepEqual(schoolDifferences, [
    ['starter-set-2014', 29, 'srd51:2014:spell:revivify', 'conjuration', 'necromancy'],
  ]);

  for (const [book, counts] of [
    [report.publications[0], { cleric: 28, wizard: 30 }],
    [report.publications[1], { bard: 30, cleric: 28, wizard: 45 }],
  ]) {
    const lists = Object.entries(book.classLists);
    assert.deepEqual(Object.fromEntries(lists.map(([id, rows]) => [id, rows.length])), counts);
    for (const [spellClass, rows] of lists) {
      const byLevel = [0, 1, 2, 3].map(level => search(store.catalog, { level: String(level), spellClass }));
      for (const row of rows) {
        const matches = byLevel[row.level].filter(card => normalizeName(card.name.en) === normalizeName(row.name));
        assert.equal(matches.length, 1, book.id + ' ' + spellClass + ' ' + row.name);
      }
    }
  }
});
