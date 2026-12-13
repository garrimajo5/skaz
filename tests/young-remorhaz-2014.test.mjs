import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-young-remorhaz.json');
const [young] = validateCatalog(pack);
const [adult] = validateCatalog(read('srd51-remorhaz.json'));
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));

test('Young Remorhaz uses its own 2014 stat block and printed attack', () => {
  assert.ok(isReviewedCatalogEntry(young));
  assert.equal(young.source.url, 'https://www.dndbeyond.com/monsters/17195-young-remorhaz');
  assert.match(young.source.version, /2014.*258/);
  assert.deepEqual(young.monster, {
    size:'large', type:'monstrosity', armorClass:14, hitPoints:93,
    speed:{walk:30, burrow:20}, abilities:{str:18,dex:13,con:17,int:3,wis:10,cha:4},
    challenge:'5', xp:1800,
  });
  assert.match(young.text, /Иммунитет к урону холодом и огнём.*по 60 футов/);
  assert.match(young.text, /Нагретое тело.*7 \(2к6\).*касается.*рукопашной атакой.*5 футов/);
  assert.match(young.text, /Укус.*\+6 к попаданию.*5 футов.*20 \(3к10 \+ 4\).*7 \(2к6\)/);
  assert.doesNotMatch(young.text, /проглатыва|схвачен|эман[аa]ци/iu);
  assert.equal(adult.monster.hitPoints, 195);
  assert.equal(adult.monster.challenge, '11');
});

test('install and repeat preserve the adult entry and make the younger one discoverable', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const old = lookup(store, adult.id);
  const state = store.read();
  assert.equal(store.catalog.importEntries(pack).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
  for (const q of Object.values(young.name)) {
    assert.deepEqual(store.catalog.search(new URLSearchParams({kind:'monster',q})).entries, [young]);
  }
  assert.deepEqual(lookup(store, young.id).related, [{id:adult.id,kind:adult.kind,name:adult.name}]);
  assert.deepEqual(lookup(store, adult.id), old);
  assert.deepEqual(store.read(), state);
});
