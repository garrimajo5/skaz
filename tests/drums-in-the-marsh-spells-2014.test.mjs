import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('drums-in-the-marsh-spell-evidence-2014');
const previous = read('scroll-thief-spell-evidence-2014');

test('Drums in the Marsh names resolve to 20 playable spells and preserve local mechanics', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries(read('phb-2014-low-circle-summaries'), { apply: true });

  const { reward, campaignServices, campaignRecovery, lizardfolkShaman } = report;
  assert.equal(report.source.pages, 24);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(reward.pages, [7, 19]);
  assert.equal(campaignServices.page, 4);
  assert.equal(campaignServices.dailyLimit, 3);
  assert.equal(campaignRecovery.page, 5);
  assert.equal(lizardfolkShaman.page, 22);
  assert.deepEqual(lizardfolkShaman.slots, [4, 3, 2]);
  assert.deepEqual(Object.values(lizardfolkShaman.levels).map(ids => ids.length), [3, 2, 2, 2]);
  const services = previous.entries.filter(row => row.context === 'campaign-service');
  assert.equal(services.length, 9);
  const shamanSpells = Object.entries(lizardfolkShaman.levels).flatMap(([level, ids]) =>
    ids.map(id => ({ id, level: Number(level) })));
  const spells = new Map([...services, reward, ...shamanSpells, { id: 'srd51:2014:spell:revivify', level: 3 }]
    .map(({ id, level }) => [id, level]));
  assert.equal(spells.size, 20);
  assert.ok(campaignRecovery.ids.every(id => spells.has(id)));

  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;
  for (const [id, level] of spells) {
    const entry = lookup(id);
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, report.ruleset);
    assert.equal(entry.spell.level, level);
    assert.ok(entry.text.trim(), id);
    const matches = catalog.search(new URLSearchParams({ kind: 'spell', q: entry.name.ru, level: String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  assert.equal(reward.rarity, 'uncommon');
  assert.match(lookup('srd51:2014:item:spell-scroll').text, /^3 круг — необычный · СЛ 15 · атака \+7$/m);
  const summonId = 'srd51:2014:spell:conjure-animals';
  assert.equal(lizardfolkShaman.specificTargets[summonId], 'reptiles');
  assert.doesNotMatch(lookup(summonId).text, /только рептилии/u);
});
