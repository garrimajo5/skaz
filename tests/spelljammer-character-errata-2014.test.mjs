import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-character-errata.json');
const cards = validateCatalog(packageFile);

test('the 2022 Spelljammer errata contributes four scoped 2014 references', () => {
  const [background,elf,hadozee,thriKreen] = cards;
  assert.deepEqual(cards.map(({ruleset,source})=>[ruleset,source.version.match(/с\. (\d+)/)[1]]),
    [['5e-2014','7'],['5e-2014','10'],['5e-2014','13'],['5e-2014','15']]);
  assert.match(background.text,/предысторию из другого источника и она не даёт ему черту.*одну из трёх/);
  assert.match(elf.text,/требований и эффектов.*астральный эльф считается эльфом/);
  assert.match(hadozee.text,/реакцию.*как минимум в 10 футах.*горизонтальное направление.*равное его скорости ходьбы.*урон от этого падения равен 0/i);
  assert.match(hadozee.text,/Hadozee Resilience переименовано в Hadozee Dodge/);
  assert.match(thriKreen.text,/с существом, которое не видит/);
  for (const card of cards) assert.ok(isReviewedCatalogEntry(card));
});

test('both languages locate each correction and all its reviewed references open', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {catalog} = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const feats = ['phb-feats-first','phb-feats-remaining','xgte-feats']
    .flatMap(file=>read('legacy-2014-'+file+'.json').entries);
  const relatedFeatIds = new Set(cards.flatMap(({links})=>links));
  catalog.importEntries(
    {schemaVersion:1,entries:feats.filter(({id})=>relatedFeatIds.has(id))},
    {apply:true,withBundledLinks:true},
  );
  const before = store.read();
  const lookup = id => catalog.lookup(new URLSearchParams({id}));
  const linkedBefore = new Map(cards.flatMap(({links})=>links).filter(id=>id.startsWith('legacy:')).map(id=>[id,lookup(id).entry]));
  assert.ok(catalog.importEntries(packageFile,{apply:true,withBundledLinks:true}).added >= cards.length);
  assert.equal(catalog.importEntries(packageFile,{apply:true}).unchanged,cards.length);
  for (const card of cards) {
    const found = lookup(card.id);
    assert.deepEqual(found.entry,card);
    assert.deepEqual(found.related.map(({id})=>id),card.links);
    for (const {id} of found.related) assert.ok(isReviewedCatalogEntry(lookup(id).entry));
    for (const q of Object.values(card.name)) {
      const results = catalog.search(new URLSearchParams({kind:'mechanic',q}));
      assert.ok(results.entries.some(({id})=>id===card.id));
    }
  }
  for(const [id,before] of linkedBefore) assert.deepEqual(lookup(id).entry,before);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
