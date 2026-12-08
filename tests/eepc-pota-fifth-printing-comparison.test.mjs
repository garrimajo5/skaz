import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { openStore } from '../server/store.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const json = file => JSON.parse(read('catalog/' + file + '.json'));
const report = json('eepc-pota-fifth-printing-comparison-2014');
const pota = json('pota-spell-errata-locators-2014');
const digital = new Map(json('xge-eepc-spell-locators-2014').records.map(row => [row.observationId, row]));

test('the fifth printing keeps both publication pages and known digital locators', () => {
  for (const [file, hash] of Object.entries(report.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(report.targetPrinting, '5th');
  assert.deepEqual(report.descriptionChecks.map(row => [row.observationId, row.potaPrintedPage]),
    pota.descriptionErrata.filter(row => row.printings.includes('5th')).map(row => [row.observationId, row.printedPage]));
  const rows = [...report.descriptionChecks, ...report.classListChecks];
  assert.equal(new Set(rows.map(row => row.observationId)).size, 9);
  for (const row of rows) {
    const {cardUrl, eepcIndexPage, xgeIndexPage} = digital.get(row.observationId);
    assert.deepEqual(row.digitalLocator, {cardUrl, eepcIndexPage, xgeIndexPage});
    assert.ok(eepcIndexPage && xgeIndexPage);
  }
  assert.equal(report.directPotaAppendixRead, false);
  assert.equal(report.directXgePrintRead, false);
  assert.equal(report.automaticRulesPatch, false);
  assert.equal(report.textReusePermission, 'not-established');
  assert.equal(report.approvedDenominator, null);
});

test('the alternate EEPC PDF incorporates two of the six checked description clauses', () => {
  assert.equal(report.descriptionChecks.length, 6);
  assert.ok(report.descriptionChecks.every(row => !row.eepc.ee2015.containsCorrectedClause));
  assert.deepEqual(report.descriptionChecks.filter(row => row.eepc.ee2016.containsCorrectedClause)
    .map(row => [row.observationId, row.eepc.ee2016.pageRange]), [
    ['dndsu:spells:384', [17, 17]],
    ['dndsu:spells:408', [24, 24]],
  ]);
});

test('class list additions are specific to their class and spell level', () => {
  assert.deepEqual(report.classListChecks.map(row => [row.observationId, row.class, row.level, row.eepcPdfPage]), [
    ['dndsu:spells:401', 'sorcerer', 1, 13],
    ['dndsu:spells:403', 'sorcerer', 3, 13],
    ['dndsu:spells:408', 'sorcerer', 7, 13],
    ['dndsu:spells:381', 'wizard', 2, 14],
  ]);
  assert.ok(report.classListChecks.every(row => !Object.values(row.presentInEepcClassList).some(Boolean)));
});

test('the six corrected rules can be read under their existing IDs in an installed test catalog', t => {
  const cases = {
    'dndsu:spells:386': ['catapult', 1, /При столкновении.*получают по 3к8 дробящего урона/],
    'dndsu:spells:374': ['control-flames', 0, /до трёх длительных эффектов.*прекратить действием/],
    'dndsu:spells:410': ['create-bonfire', 0, /занимает куб со стороной 5 фт до конца заклинания/],
    'dndsu:spells:384': ['erupting-earth', 3, /выше 3-го урон увеличивается на 1к12/],
    'dndsu:spells:383': ['maximilians-earthen-grasp', 2, /потратить действие на проверку Силы/],
    'dndsu:spells:408': ['whirlwind', 7, /В видимой точке на земле появляется смерч/],
  };
  const expectedIds = new Set(Object.values(cases).map(([slug]) => 'eepc:2014:spell:' + slug));
  const names = ['eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries', 'legacy-2014-seventh-circle-summaries'];
  const records = names.flatMap(name => json(name).entries).filter(card => expectedIds.has(card.id));
  const store = openStore(':memory:');
  t.after(() => store.close());
  assert.equal(store.catalog.importEntries({schemaVersion:1,entries:records},{apply:true}).added,6);
  for (const row of report.descriptionChecks) {
    const [slug,level,condition] = cases[row.observationId];
    const id = 'eepc:2014:spell:' + slug;
    const { entry } = store.catalog.lookup(new URLSearchParams({ id }));
    assert.equal(entry.id,id);
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.spell.level,level);
    assert.equal(entry.source.usage,'original-summary');
    assert.equal(entry.source.title,'Elemental Evil Player’s Companion');
    assert.match(entry.text,condition,id);
  }
  assert.equal(report.directPotaAppendixRead,false);
  assert.equal(report.directXgePrintRead,false);
});
