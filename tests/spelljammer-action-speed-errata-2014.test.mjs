import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-action-speed-errata.json');
const cards = validateCatalog(packageFile);

test('the official 2022 errata preserves corrected spell, action and range contexts', () => {
  const [bestiary,ship] = cards;
  assert.match(bestiary.source.url,/#page=1$/);
  assert.match(bestiary.source.version,/с\. 1–2/);
  assert.match(bestiary.text,/Aartuk Priest и Aartuk Warrior.*Aartuk Starhorror и Aartuk Weedling/);
  assert.match(bestiary.text,/Скрытность \+4 вместо Религии \+3/);
  assert.ok(bestiary.links.includes('srd51:2014:spell:speak-with-plants'));
  assert.ok(bestiary.links.includes('srd51:2014:spell:tongues'));
  assert.match(bestiary.text,/лунного дракона бонус атаки хвостом \+11.*удалены отдельные строки навыков и спасбросков/);
  assert.match(bestiary.text,/Flashing Eyes.*Summon Duplicate.*создал/);
  assert.match(ship.text,/автоматически переходит на скорость полёта.*в пределах 1 мили.*не менее 1 тонны/);
  assert.match(ship.text,/на скорости полёта может разогнаться до скорости 100 миллионов миль за 24 часа.*в пределах 1 мили нет объектов массой от 1 тонны/);
  for(const entry of cards) assert.ok(isReviewedCatalogEntry(entry));
});

test('both notes can be found in RU and EN with all links and idempotent installation', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {catalog} = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const helm=read('legacy-2014-fifth-circle-summaries.json').entries.find(row=>row.id==='legacy:2014:spell:create-spelljamming-helm');
  catalog.importEntries({schemaVersion:1,entries:[helm]},{apply:true});
  const before = store.read();
  const lookup = id=>catalog.lookup(new URLSearchParams({id}));
  const spellIds=cards[0].links.filter(id=>id.includes(':spell:'));
  const stockSpells=spellIds.map(lookup);
  assert.ok(catalog.importEntries(packageFile,{apply:true,withBundledLinks:true}).added>=2);
  assert.equal(catalog.importEntries(packageFile,{apply:true}).unchanged,2);
  for (const card of cards) {
    const found=lookup(card.id);
    assert.deepEqual(found.entry,card);
    assert.deepEqual(found.related.map(({id})=>id),card.links);
    for(const {id} of found.related) assert.ok(isReviewedCatalogEntry(lookup(id).entry));
    for(const q of Object.values(card.name)){
      const results=catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:card.mechanic.category,q}));
      assert.ok(results.entries.some(({id})=>id===card.id));
    }
  }
  assert.deepEqual(spellIds.map(lookup),stockSpells);
  assert.equal(lookup(helm.id).entry.spell.level,5);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
