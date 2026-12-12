import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-bestiary-errata.json');
const [reference] = validateCatalog(packageFile);

test('the 2022 errata preserves each named 2014 monster and the scope of its correction', () => {
  assert.equal(reference.ruleset,'5e-2014');
  assert.match(reference.source.version,/с\. 1–2/);
  assert.match(reference.text,/Меркан относится к небожителям.*чувств дурноглаза указано слепое зрение/);
  assert.match(reference.text,/таблице неисправностей автогнома из бестиария употребляется название Shock/);
  assert.match(reference.text,/звёздного жреца.*5 \(1 800 опыта\).*мастерства \+3.*90 \(20к8\)/);
  assert.match(reference.text,/древнего солнечного дракона.*21 \(33 000 опыта\).*425 хитов \(23к20 \+ 184\)/);
  assert.match(reference.text,/молодого солнечного дракона.*9 \(5 000 опыта\).*178 хитов \(17к10 \+ 85\)/);
  assert.match(reference.text,/древнего и взрослого солнечных драконов.*Blinding Brilliance переименовано в Burst of Light/);
  assert.ok(isReviewedCatalogEntry(reference));
});

test('the scoped bestiary note is searchable and opens reviewed explanations', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {catalog} = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries(read('legacy-2014-creature-type-spell-targets.json'),{apply:true,withBundledLinks:true});
  const guides=read('srd51-monster-stat-basics.json').entries.filter(({id})=>reference.links.includes(id));
  catalog.importEntries({schemaVersion:1,entries:guides},{apply:true,withBundledLinks:true});
  const lookup = id => catalog.lookup(new URLSearchParams({id}));
  const linkedBefore = reference.links.map(lookup);
  const before = store.read();
  assert.equal(catalog.importEntries(packageFile,{apply:true,withBundledLinks:true}).added,1);
  assert.equal(catalog.importEntries(packageFile,{apply:true}).unchanged,1);
  assert.deepEqual(lookup(reference.id).related.map(({id})=>id),reference.links);
  assert.deepEqual(reference.links.map(lookup),linkedBefore);
  const queries=[...Object.values(reference.name).map(q=>({q})),{q:'меркан',scope:'text'},{q:'дурноглаз',scope:'text'}];
  for(const query of queries){
    const results=catalog.search(new URLSearchParams({kind:'mechanic',...query}));
    assert.ok(results.entries.some(({id})=>id===reference.id),query.q);
  }
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
