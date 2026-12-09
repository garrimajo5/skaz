import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('courting-of-fire-spell-evidence-2014');

test('The Courting of Fire uses searchable 2014 spells and keeps the scroll encounter separate', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;

  assert.equal(report.source.pages, 24);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(report.entries.length, 21);
  assert.equal(new Set(report.entries.map(row => row.id)).size, 21);

  const services = read('scroll-thief-spell-evidence-2014').entries.filter(row => row.context === 'campaign-service');
  const currentServices = report.entries.flatMap(row => row.mentions
    .filter(mention => mention.context === 'campaign-service')
    .map(({ pages, priceGp }) => ({ id: row.id, pages, priceGp })));
  assert.deepEqual(currentServices, services.map(({ id, pages, priceGp }) => ({ id, pages, priceGp })));

  const prepared = report.entries.filter(row => row.mentions.some(mention => mention.context === 'npc-prepared'));
  assert.deepEqual(prepared.map(row => row.level), [0, 0, 0, 1, 1, 1, 2, 2]);
  assert.ok(prepared.every(row => row.mentions[0].pages.length === 1 && row.mentions[0].pages[0] === 21));

  for (const { id, title, level } of report.entries) {
    const card = lookup(id);
    assert.equal(card.name.en.toLowerCase(), title);
    assert.equal(card.kind, 'spell');
    assert.equal(card.ruleset, report.ruleset);
    assert.equal(card.spell.level, level);
    assert.match(card.text, /SRD 5\.1 \(2014\)/, id);
    const matches = catalog.search(new URLSearchParams({ kind: 'spell', q: card.name.ru, level: String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  const tactics = report.entries.filter(row => row.mentions
    .some(mention => mention.context === 'encounter-tactics' && mention.pages[0] === 14));
  assert.deepEqual(tactics.map(row => row.title), ['shield of faith', 'spiritual weapon']);
  for (const { id } of tactics) assert.equal(lookup(id).spell.castingTime, '1 бонусное действие');

  const reward = report.namedScroll;
  assert.deepEqual(reward.encounterCheck, { page: 16, ability: 'int', skill: 'arcana', dc: 12 });
  assert.equal(reward.rewardPage, 18);
  const blade = report.entries.find(row => row.id === reward.spellId);
  assert.deepEqual(blade.mentions, [{ context: 'named-scroll', pages: [16, 17, 18] }]);
  assert.equal(blade.level, 2);
  assert.equal(reward.rarity, 'uncommon');
  const scroll = lookup(reward.itemId);
  assert.match(scroll.text, /^2 круг — необычный · СЛ 13 · атака \+5$/m);
  assert.match(scroll.text, /2 часа и 50 зм за каждый круг/u);
});
