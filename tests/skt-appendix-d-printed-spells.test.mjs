import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog, isReviewedCatalogEntry } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const printed = read('skt-appendix-d-printed-spells-2014');
const revised = read('skt-spellcasting-action-evidence-2014').actions;
const comparison = read('skt-appendix-d-comparison-2014').records;

test('SKT Appendix D separates the two printed traits from the corrected actions', () => {
  const { publisherAppendix } = read('skt-appendix-d-npc-composition-2014');
  assert.equal(printed.source.sha256, publisherAppendix.sha256);
  assert.equal(printed.source.url, publisherAppendix.url);
  assert.equal(printed.automaticPatch, false);
  assert.equal(printed.fullStatBlockCompared, false);
  assert.deepEqual(printed.traits.map(t => [t.name, t.pdfPage, t.bookPage, t.casterLevel, t.preparedList,
    t.groups.map(g => g.slots)]), [
    ['Naxene Drathkala', 6, 252, 6, 'wizard', [null, 4, 3, 3]],
    ['Othovir', 9, 255, 2, 'sorcerer', [null, 3]],
  ]);
  for (const trait of printed.traits) {
    const action = revised.find(row => row.unitId === trait.comparisonActionId);
    const candidate = comparison.find(row => row.primaryActionId === trait.comparisonActionId);
    assert.equal(candidate.observedName, trait.name);
    assert.equal(action.bookPage, trait.bookPage);
    assert.equal(action.ability, trait.ability);
    assert.equal(action.saveDc, trait.saveDc);
    assert.equal(action.spellAttackBonus, trait.spellAttackBonus);
    // Only the Naxene observation mentions a caster level. Othovir's 2 comes from the printed page.
    const extra = candidate.extraSecondaryClaims;
    assert.equal(extra.find(row => row.field === trait.preparedList + 'PreparedSpellModel').primary, null);
    const level = extra.find(row => row.field === 'casterLevel');
    if (trait.bookPage === 252) {
      assert.equal(level.observed, trait.casterLevel);
      assert.equal(level.primary, null);
    } else {
      assert.equal(level, undefined);
    }
    const bolt = action.groups.flatMap(group => group.spells).find(spell => spell.name === 'fire bolt');
    assert.deepEqual(bolt.override.damage, { dice: '1d10', type: 'fire' });
  }
});

test('both SKT spell lists resolve by reviewed ID and circle, including spells absent from the correction', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(read('phb-2014-low-circle-summaries'), { apply: true });
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const all = new Set();
  for (const trait of printed.traits) {
    const names = new Map();
    for (const [level, group] of trait.groups.entries()) {
      assert.equal(group.level, level);
      for (const id of group.spellIds) {
        const { entry } = reader.lookup(new URLSearchParams({ id }));
        assert.equal(entry.kind, 'spell');
        assert.equal(entry.ruleset, printed.ruleset);
        assert.equal(entry.spell.level, level, id);
        const key = entry.name.en.toLowerCase();
        assert.ok(!names.has(key), key);
        names.set(key, level);
        all.add(id);
      }
    }
    const action = revised.find(row => row.unitId === trait.comparisonActionId);
    assert.deepEqual(action.groups.map(group => group.frequency), ['At will', '1/day each']);
    for (const group of action.groups) {
      for (const { name } of group.spells) {
        assert.equal(names.get(name) === 0, group.frequency === 'At will', name);
        assert.ok(names.delete(name), name);
      }
    }
    assert.deepEqual([...names.keys()].sort(), trait.bookPage === 252
      ? ['fly', 'lightning bolt', 'misty step', 'prestidigitation', 'shield']
      : ['blade ward', 'mending']);
  }
  assert.equal(all.size, 15);
});
