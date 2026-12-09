import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('shadows-over-the-moonsea-spell-evidence-2014');

test('Shadows over the Moonsea resolves named spells and shared stat block links in the 2014 catalog', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;

  const earlier = read('courting-of-fire-spell-evidence-2014');
  assert.match(report.source.sha256,/^[a-f0-9]{64}$/);
  assert.equal(report.source.pages,32);
  assert.deepEqual(report.serviceAndRecovery,{sameAs:earlier.publication,pages:[4,5]});
  const services = earlier.entries.filter(row =>
    row.mentions.some(mention => ['campaign-service','campaign-recovery'].includes(mention.context)));
  assert.equal(services.length,10);

  const { ixas,threeCrones,warsh } = report.casters;
  assert.deepEqual([ixas,threeCrones,warsh].map(row => row.spells.length),[8,4,8]);
  assert.deepEqual([ixas,threeCrones,warsh].map(row => [row.casterLevel,row.saveDc,row.spellAttackBonus]),
    [[4,11,3],[1,11,3],[4,13,5]]);
  assert.equal(ixas.levelTwoSlots,3);
  assert.deepEqual(ixas.battleStart,{page:25,levelTwoSlotsSpent:1});
  assert.deepEqual(warsh.armorClass,{base:12,withMageArmor:15});
  assert.deepEqual(new Set(lookup(ixas.baselineId).links),new Set(ixas.spells.map(row => row.id)));
  for (const { id } of report.lemure.spells) assert.ok(lookup(report.lemure.id).links.includes(id),id);
  assert.equal(lookup(report.healingPotion.id).kind,'item');

  const sourceRows = [...services,...ixas.spells,...threeCrones.spells,...warsh.spells,...report.lemure.spells];
  const distinct = new Map();
  for (const { id,level } of sourceRows) {
    if (distinct.has(id)) assert.equal(distinct.get(id),level,id);
    distinct.set(id,level);
  }
  assert.equal(distinct.size,26);
  assert.equal(Math.max(...distinct.values()),5);
  for (const [id,level] of distinct) {
    const entry = lookup(id);
    assert.equal(entry.kind,'spell');
    assert.equal(entry.ruleset,report.ruleset);
    assert.equal(entry.spell.level,level);
    assert.ok(entry.text.trim(),id);
    const matches = catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matches.some(match => match.id===id),id);
  }
});
