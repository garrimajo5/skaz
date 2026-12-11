import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file,import.meta.url),'utf8'));
const bundle = read('srd51-ordinary-armor-rules.json');
const [proficiency,timing] = validateCatalog(bundle);
const lookup = (store,id) => store.catalog.lookup(new URLSearchParams({id}));

test('ordinary armor references give table times and keep proficiency and assistance scoped', () => {
  assert.ok([proficiency,timing].every(isReviewedCatalogEntry));
  assert.match(proficiency.source.url,/#page=62$/);
  assert.match(timing.source.url,/#page=64$/);
  assert.match(proficiency.text,/можно даже без владения/);
  assert.match(proficiency.text,/проверки характеристик, спасброски и броски атаки с использованием Силы или Ловкости/);
  assert.match(proficiency.text,/по обычному правилу нельзя накладывать заклинания/);
  assert.match(proficiency.text,/Как применять их к щиту, уточни у мастера/);
  const labels = {'light-armor':'Лёгкий доспех','medium-armor':'Средний доспех','heavy-armor':'Тяжёлый доспех','shield':'Щит'};
  const duration = ({amount,unit}) => amount + (unit === 'action' ? ' действие' : ' мин');
  for (const {category,don,doff} of read('srd51-armor-parameters-2014.json').donDoff)
    assert.ok(timing.text.includes(labels[category]+': надеть '+duration(don)+', снять '+duration(doff)+'.'));
  assert.match(timing.text,/со снятием доспеха сократи время снятия вдвое/);
  assert.match(timing.text,/2 минуты 30 секунд/);
  assert.match(timing.text,/Для надевания помощь такого сокращения не даёт/);
});

test('both rules can be found with their links without editing any of the armor snapshots', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const gear = read('srd51-ordinary-armor.json');
  store.catalog.importEntries(gear,{apply:true});
  assert.equal(store.catalog.importEntries(bundle).added,2);
  assert.equal(store.catalog.importEntries(bundle,{apply:true}).added,2);
  assert.equal(store.catalog.importEntries(bundle,{apply:true}).unchanged,2);
  for (const rule of [proficiency,timing]) {
    const {related} = lookup(store,rule.id);
    assert.deepEqual(related.map(({id})=>id).sort(),[...rule.links].sort());
    for (const q of Object.values(rule.name)) {
      const result = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'equipment',q}));
      assert.ok(result.entries.some(({id})=>id===rule.id));
    }
  }
  for(const entry of validateCatalog(gear))assert.deepEqual(lookup(store,entry.id).entry,entry);
});
