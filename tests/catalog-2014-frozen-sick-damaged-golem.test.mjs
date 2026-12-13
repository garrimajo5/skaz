import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isReviewedCatalogEntry,validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-damaged-golem');
const [variant] = pack.entries;
const standard = read('srd51-golems').entries.find(entry => entry.id === variant.links[0]);
const params = id => new URLSearchParams({id});

test('Frozen Sick keeps the golem’s initial 5 hits separate from the standard maximum', () => {
  const [normal] = validateCatalog({schemaVersion:1, entries:[standard]});
  const [damaged] = validateCatalog(pack);
  assert.match(damaged.source.url, /#S16GolemLaboratory$/);
  assert.match(damaged.text, /Берсерк уже начался до встречи/u);
  assert.match(damaged.text, /Любое заклинание или эффект, меняющие форму голема, на него не действуют/u);
  assert.match(damaged.text, /одной рукой и может выполнить одиночный удар/u);
  assert.deepEqual(normal, standard);
  assert.deepEqual(damaged.monster, {...standard.monster, initialHitPoints:5, challenge:'1', xp:200});
  assert.equal(isReviewedCatalogEntry(damaged), true);
  assert.equal(isReviewedCatalogEntry({...damaged, monster:{...damaged.monster, initialHitPoints:6}}), false);
});

test('catalog creature initial hits allow zero and reject malformed or excessive values', () => {
  const build = value => ({schemaVersion:1, entries:[{...variant, monster:{...variant.monster, initialHitPoints:value}}]});
  assert.equal(validateCatalog(build(0))[0].monster.initialHitPoints, 0);
  for (const value of [-1, 94, 1.5, '5', null]) {
    assert.throws(() => validateCatalog(build(value)), {status:422});
  }
});

test('the installed variant resolves the base and six conditions under protected access', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({version:store.catalog.previewBundled().version});
    const {campaignId, characterId} = store.read().context;
    const userId = 'synthetic-damaged-golem-owner';
    store.access.apply({action:'bootstrap-owner', userId, displayName:'Synthetic fixture', campaignId, characterId});
    const reader = store.forUser(userId, 'golem-reader');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
    assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
    const detail = reader.catalog.lookup(params(variant.id));
    assert.deepEqual(detail.related.map(entry => entry.id).sort(), [...variant.links].sort());
    assert.equal(detail.entry.monster.initialHitPoints, 5);
    assert.deepEqual(reader.catalog.lookup(params(standard.id)).entry, standard);
    assert.deepEqual(reader.read(), before);
  } finally { store.close(); }
});
