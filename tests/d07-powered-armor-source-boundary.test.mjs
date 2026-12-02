import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-powered-armor-source-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('QftIS equipment and magic item filters preserve all ten reference names without counting DMG ointment', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.equipmentIndex.rows.length, 7);
  assert.equal(data.magicIndex.rows.length, 4);
  const rows = [...data.equipmentIndex.rows, ...data.magicIndex.rows];
  assert.equal(new Set(rows.map(row => row.cardUrl)).size, 11);
  const observations = rows.filter(row => row.observation.sourceIds.includes('218')).map(row => row.observation.id);
  const expected = scope.records.filter(row => row.section === 'items' && row.sourceIds.includes('218')).map(row => row.id);
  assert.deepEqual(observations.sort(), expected.sort());
  assert.equal(data.publishedObservationCount, 10);
  assert.equal(rows.find(row => row.itemId === '5355').observation.id, 'dndsu:items:126');
  assert.match(rows.find(row => row.itemId === '5355').access.redirectUrl, /dungeon-masters-guide$/);
  assert.ok(bundledCatalog().bundle.entries.some(row => row.id === 'srd51:2014:item:restorative-ointment'));
});

test('Powered Armor retains distinct equipment and magic item identities', () => {
  const { qftis, kwalish } = data.poweredArmor;
  assert.equal(qftis.itemId, '21');
  assert.equal(qftis.category, 'equipment');
  assert.equal(qftis.type, 'Heavy Armor');
  assert.equal(qftis.indexAttributes, 'AC 18');
  assert.match(qftis.toc.itemUrl, /#PoweredArmor$/);
  assert.match(qftis.access.redirectUrl, /quests-from-the-infinite-staircase$/);
  assert.equal(qftis.access.bodyRead, false);
  assert.deepEqual(qftis.observation, { id: 'dndsu:items:10778', sourceIds: ['218'] });
  assert.equal(qftis.launchNote.publishedOn, '2024-07-09');
  assert.equal(qftis.launchNote.equipSupportedAtLaunch, true);
  assert.equal(qftis.launchNote.activeAbilitiesSupportedAtLaunch, false);
  assert.equal(kwalish.itemId, '351921');
  assert.equal(kwalish.category, 'magic-items');
  assert.equal(kwalish.rarity, 'Legendary');
  assert.equal(kwalish.type, 'Armor Plate');
  assert.match(kwalish.access.redirectUrl, /SRC-00040$/);
  assert.deepEqual(kwalish.observation, { id: 'dndsu:items:10841', sourceIds: ['153'] });

  assert.equal(data.poweredArmor.printEquivalence, 'unverified');
  assert.equal(data.poweredArmor.fullRulesReviewed, false);
  assert.equal(data.poweredArmor.reusePermission, 'not-established');
  assert.equal(data.poweredArmor.mergeObservations, false);
  assert.equal(data.poweredArmor.canonicalId, null);
  assert.equal(data.approvedDenominator, null);
  assert.equal(bundledCatalog().bundle.entries.some(row => row.name.en === 'Powered Armor'), false);
});
