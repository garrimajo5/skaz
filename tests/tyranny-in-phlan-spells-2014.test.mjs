import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('tyranny-in-phlan-spell-evidence-2014');
const previous = read('scroll-thief-spell-evidence-2014');
const byLevel = levels => Object.entries(levels).flatMap(([level, ids]) =>
  ids.map(id => ({ id, level: Number(level) })));

test('Tyranny in Phlan preserves both wizard lists and resolves the scroll and recovery spells', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });

  const { spellbook, preparedWizardSpells, fourthCircleDifference, reward, services, recovery } = report;
  assert.equal(report.source.pages, 40);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(spellbook.page, 29);
  assert.equal(preparedWizardSpells.page, 34);
  assert.equal(preparedWizardSpells.casterLevel, 9);
  assert.deepEqual(Object.values(spellbook.levels).map(ids => ids.length), [4, 2, 3, 2, 1]);
  assert.deepEqual(Object.values(preparedWizardSpells.levels).map(ids => ids.length), [4, 4, 2, 3, 2, 1]);
  for (const [level, ids] of Object.entries(spellbook.levels)) {
    if (level !== '4') assert.deepEqual(ids, preparedWizardSpells.levels[level]);
  }
  const inBook = spellbook.levels[4];
  const prepared = preparedWizardSpells.levels[4];
  assert.deepEqual(inBook.filter(id => !prepared.includes(id)), ['srd51:2014:spell:stoneskin']);
  assert.deepEqual(prepared.filter(id => !inBook.includes(id)), ['srd51:2014:spell:greater-invisibility']);
  assert.deepEqual(fourthCircleDifference, {
    spellbookOnly: ['srd51:2014:spell:stoneskin'],
    preparedOnly: ['srd51:2014:spell:greater-invisibility'],
    scenePages: [28, 29],
  });
  assert.deepEqual(reward, { id: 'srd51:2014:spell:sending', level: 3, rarity: 'uncommon', pages: [22, 29] });
  assert.equal(services.page, 4);
  assert.equal(services.dailyLimit, 3);
  assert.deepEqual(recovery, { page: 5, ids: ['srd51:2014:spell:raise-dead', 'srd51:2014:spell:revivify'] });
  const serviceSpells = previous.entries.filter(row => row.context === 'campaign-service');
  const spells = new Map([
    ...byLevel(spellbook.levels), ...byLevel(preparedWizardSpells.levels),
    reward, ...serviceSpells, { id: 'srd51:2014:spell:revivify', level: 3 },
  ].map(({ id, level }) => [id, level]));
  assert.equal(spells.size, 28);

  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;
  for (const [id, level] of spells) {
    const card = lookup(id);
    assert.equal(card.kind, 'spell');
    assert.equal(card.ruleset, report.ruleset);
    assert.equal(card.spell.level, level);
    assert.ok(card.text.trim(), id);
    const matches = catalog.search(new URLSearchParams({ kind: 'spell', q: card.name.ru, level: String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  const scroll = lookup('srd51:2014:item:spell-scroll');
  assert.match(scroll.text, /^3 круг — необычный · СЛ 15 · атака \+7$/m);
  assert.match(scroll.text, /2 часа и 50 зм за каждый круг/u);
  assert.match(scroll.text, /проверку Интеллекта \(Магия\) со СЛ 10 \+ круг/u);
});

test('other Phlan casters preserve source-specific rules without altering the spell cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const { otherPreparedCasters, innateCaster, storedSpell, sourceNameDifference } = report.additionalContexts;
  assert.deepEqual(otherPreparedCasters.map(({ slug, page, levels }) =>
    [slug, page, byLevel(levels).length]), [
    ['farvnik', 32, 16], ['priest', 34, 10], ['kobold-cult-fanatic', 35, 8], ['spernik', 36, 8],
  ]);
  assert.deepEqual(otherPreparedCasters[2].levels, otherPreparedCasters[3].levels);
  assert.deepEqual(sourceNameDifference, { page:32, heading:'Farvnik', preparedListName:'Talis' });
  assert.equal(innateCaster.page, 31);
  assert.equal(innateCaster.materialsRequired, false);
  assert.deepEqual(innateCaster.selfOnly, ['srd51:2014:spell:plane-shift']);
  assert.deepEqual(innateCaster.perDay[1], innateCaster.selfOnly);
  assert.equal(innateCaster.perDay[3].length, 3);

  const lookup = id => catalog.lookup(new URLSearchParams({ id })).entry;
  const additional = new Map([
    ...otherPreparedCasters.flatMap(block => byLevel(block.levels)),
    ...byLevel(innateCaster.atLevel), { id:storedSpell.id, level:4 },
  ].map(({ id, level }) => [id, level]));
  assert.equal(additional.size, 25);
  for (const [id, level] of additional) {
    const card = lookup(id);
    assert.equal(card.kind, 'spell');
    assert.equal(card.ruleset, report.ruleset);
    assert.equal(card.spell.level, level);
    const matches = catalog.search(new URLSearchParams({ kind:'spell', q:card.name.ru, level:String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  const original = [
    ...byLevel(report.spellbook.levels), ...byLevel(report.preparedWizardSpells.levels),
    report.reward, ...previous.entries.filter(row => row.context === 'campaign-service'),
    { id:'srd51:2014:spell:revivify', level:3 },
  ].map(({ id, level }) => [id, level]);
  const all = new Map([...original, ...additional]);
  assert.equal(all.size, 48);
  assert.equal([...all.values()].filter(level => level <= 5).length, 47);

  assert.deepEqual(storedSpell, {
    id:'srd51:2014:spell:stoneskin', actor:'shield-guardian', encounterPage:28, statBlockPage:35,
    concentrationOwner:'shield-guardian', maximumStoredCircle:4,
    concentrationSave:{ ability:'con', minimumDc:10 },
  });
  assert.equal(lookup(storedSpell.id).spell.concentration, true);
  assert.match(lookup('srd51:2014:monster:shield-guardian').text, /одно заклинание не выше 4 уровня/u);
  assert.ok(lookup(innateCaster.selfOnly[0]).spell.components.includes('M'));
});
