import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-rime-spell-magen-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('two Rime spell cards and three distinct Magen records keep their own IDs', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.spellIndex.visibleCards, 3);
  assert.equal(data.monsterSearch.visibleCards, 3);
  const items = [...data.spells, ...data.magenVariants];
  assert.deepEqual(items.map(item => [
    new URL(item.cardUrl).pathname.match(/^\/(?:spells|monsters)\/(\d+)-/)[1], item.observationId,
  ]), [
    ['654073', 'dndsu:spells:3023'],
    ['654074', 'dndsu:spells:3022'],
    ['1123079', 'dndsu:bestiary:3618'],
    ['1123085', 'dndsu:bestiary:3619'],
    ['1123097', 'dndsu:bestiary:3620'],
  ]);
  assert.deepEqual(data.magenVariants.map(item => item.indexFields.challenge), ['2', '3', '1']);
  assert.ok(data.magenVariants.every(item => item.indexFields.type === 'Construct' && item.indexFields.size === 'Medium'));
  assert.ok(items.every(item => item.access.status === 303 && item.access.bodyRead === false));
  assert.ok(items.every(item => scope.records.some(row => row.id === item.observationId && row.sourceIds.includes('120'))));
});

test('the 2020 staff note and appendix locators do not grant present rights or add creatures to runtime', () => {
  assert.deepEqual(data.toc.firstRedirects.map(route => route.status), [301, 301]);
  assert.match(data.toc.locators['Wizard Spells'], /appendix-d-magic#WizardSpells$/);
  assert.match(data.toc.locators['Appendix C: Creatures'], /appendix-c-creatures$/);
  assert.match(data.oldPublisherEntitlementNote.url, /\?page=2#c34$/);
  assert.equal(data.oldPublisherEntitlementNote.date, '09 15 2020 18:51:15 UTC');
  assert.equal(data.oldPublisherEntitlementNote.reportedLinkedMonsterEntitlements, 3);
  assert.equal(data.oldPublisherEntitlementNote.currentPurchaseVerified, false);
  assert.equal(data.bindingBetweenSpellAndCurrentEntitlementsVerified, false);
  assert.equal(data.fullSpellOrStatBlockReviewed, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set([...data.spells, ...data.magenVariants].map(item => item.name));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});
