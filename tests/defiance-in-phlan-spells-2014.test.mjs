import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('defiance-in-phlan-spell-evidence-2014');
const previous = read('scroll-thief-spell-evidence-2014');

test('Defiance in Phlan spells retain ordinary scroll casting time and ritual metadata', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;

  assert.equal(report.source.pages, 32);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.rewardScrolls.map(({ pages }) => pages), [[17, 20], [18, 20]]);
  assert.deepEqual(report.rewardScrolls.map(({ spellRitual }) => spellRitual), [false, true]);
  assert.equal(report.services.page, 4);
  assert.equal(report.services.dailyLimit, 3);
  assert.deepEqual(report.recovery, {
    page:5, ids:['srd51:2014:spell:raise-dead', 'srd51:2014:spell:revivify'],
  });
  const services = previous.entries.filter(row => row.context === 'campaign-service');
  const cards = new Map([
    ...report.rewardScrolls, ...services, { id:'srd51:2014:spell:revivify',level:3 },
  ].map(({ id, level }) => [id, level]));
  assert.equal(cards.size, 12);
  for (const [id, level] of cards) {
    const card = lookup(id);
    assert.equal(card.kind, 'spell');
    assert.equal(card.ruleset, report.ruleset);
    assert.equal(card.spell.level, level);
    const matches = catalog.search(new URLSearchParams({ kind:'spell', q:card.name.ru, level:String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }
  for(const {id, level, spellRitual} of report.rewardScrolls){
    assert.equal(level, 1);
    assert.equal(lookup(id).spell.ritual, spellRitual);
    assert.match(lookup(id).spell.castingTime, /1 действие/iu);
  }
  assert.match(lookup('srd51:2014:item:spell-scroll').text, /за обычное время без материальных компонентов/u);
});
