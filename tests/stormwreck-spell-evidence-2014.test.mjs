import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { normalizeName } from '../scripts/audit-dndsu-names.mjs';
import { previewSubclassSpells } from '../server/class-subclass-spells.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const report = read('stormwreck-spell-evidence-2014');

function findCard(catalog, name, level, filters = {}) {
  const params = new URLSearchParams({ kind: 'spell', q: name, level: String(level), ...filters });
  const result = catalog.search(params).entries.filter(entry => normalizeName(entry.name.en) === normalizeName(name));
  assert.equal(result.length, 1, JSON.stringify(Object.fromEntries(params)));
  const [card] = result;
  assert.equal(card.ruleset, '5e-2014', card.id);
  assert.equal(card.spell.level, level, card.id);
  assert.ok(card.text.trim(), card.id);
  return card;
}

test('the 2022 Stormwreck pregens have all 30 observed spells in the 2014 catalog', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  store.catalog.importEntries(read('phb-2014-low-circle-summaries'), { apply: true });

  const cards = new Set();
  for (const { classId, level, spells } of report.pregenLists) {
    for (const name of spells) {
      cards.add(findCard(store.catalog, name, level, { spellClass: classId }).id);
    }
  }
  assert.equal(report.pregenLists.flatMap(row => row.spells).length, 45);
  assert.equal(cards.size, 30);
  assert.ok(cards.has('phb:2014:spell:ray-of-sickness'));

  for (const { classId, subclassId, classLevel, level, spells } of report.alwaysPrepared) {
    const plan = previewSubclassSpells({ classId, subclassId, level: classLevel });
    const filtered = plan.alwaysPrepared.filter(row => row.thresholdKind === 'class' && row.threshold === classLevel);
    const ids = filtered.map(row => row.catalogId).sort();
    assert.deepEqual(spells.map(name => findCard(store.catalog, name, level).id).sort(), ids, subclassId);
  }
  const sanctuary = findCard(store.catalog, 'Sanctuary', 1, {
    spellSubclass: 'paladin-devotion',
  });
  assert.equal(sanctuary.id, 'srd51:2014:spell:sanctuary');
  assert.equal(store.catalog.search(new URLSearchParams({
    kind: 'spell', q: 'Sanctuary', level: '1', spellClass: 'paladin',
  })).entries.length, 0);

  const observed = report.publicEncounterHeaders.map(({ name, level }) =>
    findCard(store.catalog, name, level));
  assert.equal(observed.length, 4);
  assert.ok(observed.every(card => cards.has(card.id)));
  // The encounter handout prints the class in Ray of Frost's header.
  const ray = observed.find(card => card.id === 'srd51:2014:spell:ray-of-frost');
  assert.equal(ray.spell.school, 'evocation');
});
