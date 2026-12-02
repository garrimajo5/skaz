import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-tasha-scag-spell-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('21 published Tasha rows preserve shared IDs and separate routes under three source filters', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(data.tashaIndexPages.map(page => page.rowCount), [20, 1]);
  assert.equal(data.scagIndex.rowCount, 4);
  assert.equal(data.rimeIndex.rowCount, 3);
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
  const ids = scope.records.filter(row => row.section === 'spells' && row.sourceIds.includes('117')).map(row => row.id);
  assert.deepEqual(new Set(data.spells.map(spell => spell.observationId)), new Set(ids));
  assert.equal(data.spells.length, 21);
  const blade = data.spells.find(spell => spell.alsoInRimeIndex);
  assert.equal(blade.observationId, 'dndsu:spells:3048');
  assert.equal(blade.cardUrl, 'https://www.dndbeyond.com/spells/654072-blade-of-disaster');
  assert.match(blade.access.redirectUrl, /icewind-dale-rime-of-the-frostmaiden$/);
  for (const spell of data.spells) {
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
});

test('SCAG errata confines four radius and two component corrections without a reuse grant', () => {
  const cases = data.spells.filter(spell => spell.scagErrata);
  assert.deepEqual(cases.map(spell => [
    new URL(spell.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1],
    spell.indexFields.level,
    spell.scagErrata.printedPage,
    spell.scagErrata.correctedRadiusFeet,
    spell.scagErrata.weaponMinimumSp,
  ]), [
    ['2410', 0, 142, 5, 1],
    ['2411', 0, 142, 5, 1],
    ['2412', 0, 143, 15, null],
    ['2413', 0, 143, 5, null],
  ]);
  assert.ok(cases.every(spell => spell.observationSources.includes('108')));
  assert.ok(cases.every(spell => spell.access.redirectUrl.endsWith('/SRC-00013')));
  assert.equal(data.scagErrata.version, '2.2');
  assert.equal(data.scagErrata.personalUseNotice, true);
  assert.equal(data.fullPublishedTextReviewed, false);
  assert.equal(data.printedVersionsEquivalent, null);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(cases.map(row => row.name));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});
