import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('secrets-of-sokol-keep-spell-evidence-2014');

test('Secrets of Sokol Keep resolves 13 named spells and one through its wand', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;

  const earlier = read('courting-of-fire-spell-evidence-2014');
  assert.equal(report.source.pages,26);
  assert.match(report.source.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(report.serviceAndRecovery,{sameAs:earlier.publication,pages:[4,5]});
  const services = earlier.entries.filter(row =>
    row.mentions.some(mention => ['campaign-service','campaign-recovery'].includes(mention.context)));
  assert.equal(services.length,10);

  const { readableBook, animatedArmor, wand } = report;
  const named = new Map([...services,readableBook,...animatedArmor.spells].map(row => [row.id,row.level]));
  assert.equal(named.size,13);
  assert.deepEqual([...named.values()].filter(level => level > 5),[8]);
  assert.ok(!named.has(wand.spell.id));

  const armor = lookup(animatedArmor.id);
  assert.equal(armor.ruleset,report.ruleset);
  assert.equal(armor.monster.armorClass,animatedArmor.armorClass);
  assert.equal(armor.monster.hitPoints,animatedArmor.hitPoints);
  for (const { id } of animatedArmor.spells) assert.ok(armor.links.includes(id),id);

  const item = lookup(wand.id);
  assert.equal(item.ruleset,report.ruleset);
  assert.equal(item.item.charges.max,3);
  assert.ok(item.links.includes(wand.spell.id));
  assert.ok(item.links.includes('srd51:2014:mechanic:magic-item-charges'));

  for (const [id,level] of [...named,[wand.spell.id,wand.spell.level]]) {
    const entry = lookup(id);
    assert.equal(entry.kind,'spell');
    assert.equal(entry.ruleset,report.ruleset);
    assert.equal(entry.spell.level,level);
    assert.ok(entry.text.trim(),id);
    const matches = catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matches.some(match => match.id === id),id);
  }
  assert.ok(lookup(wand.spell.id).spell.concentration);
});
