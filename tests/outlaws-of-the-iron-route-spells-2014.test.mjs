import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('outlaws-of-the-iron-route-spell-evidence-2014');

test('Outlaws of the Iron Route resolves Jeralla and encounter spells with ordinary circles', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries(read('phb-2014-spell-summaries-2-5'), { apply: true });
  const earlier = read('courting-of-fire-spell-evidence-2014');

  assert.equal(report.source.pages, 38);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.serviceAndRecovery, { sameAs: earlier.publication, pages: [4, 5] });
  const services = earlier.entries.filter(row =>
    row.mentions.some(mention => ['campaign-service', 'campaign-recovery'].includes(mention.context)));
  assert.equal(services.length, 10);
  const { jeralla, encounters, letter } = report;
  assert.equal(jeralla.page, 27);
  assert.equal(jeralla.casterLevel, 5);
  assert.equal(jeralla.saveDc, 14);
  assert.deepEqual(jeralla.spells.map(row => row.level), [0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 3]);
  assert.deepEqual(jeralla.feature, { recharge: [5, 6], slotLevelIncrease: 1 });
  assert.equal(encounters.trap.checkDc, 12);
  assert.equal(encounters.sword.page, 26);
  assert.deepEqual(letter, { page: 19, category: 'letter in a scroll case' });
  assert.ok(encounters.sword.spells.some(row => row.id === encounters.trap.id));
  const distinct = new Map([
    ...services, ...jeralla.spells, encounters.trap, ...encounters.sword.spells,
  ].map(row => [row.id, row.level]));
  assert.equal(distinct.size, 23);
  assert.deepEqual([...distinct.values()].filter(level => level > 5), [8]);
  for (const [id, level] of distinct) {
    const { entry } = catalog.lookup(new URLSearchParams({ id }));
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, report.ruleset);
    assert.equal(entry.spell.level, level);
    assert.ok(entry.text.trim(), id);
    const matches = catalog.search(new URLSearchParams({ kind: 'spell', q: entry.name.ru, level: String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }
});
