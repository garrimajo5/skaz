import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["bag-of-devouring","candle-of-invocation","deck-of-illusions","pipes-of-haunting","pipes-of-the-sewers","robe-of-stars","sphere-of-annihilation","talisman-of-pure-good","talisman-of-the-sphere","talisman-of-ultimate-evil"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD Wondrous tables, restoration times and conditional targeting preserve the source',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  assert.match(entry('pipes-of-haunting').text,/в конце каждого своего хода/u);
  assert.match(entry('bag-of-devouring').text,/действием просунуть руку в сумку/u);
  const deck=entry('deck-of-illusions');
  assert.match(deck.text,/действием осмотреть образ.*СЛ 15/u);
  assert.match(deck.text,/34 карты.*1к20 − 1/u);
  for(const suit of ['Червы','Бубны','Пики','Трефы']){
    const row=deck.text.split('\n').find(line=>line.startsWith(suit+' · '));
    assert.deepEqual([...row.matchAll(/ · (туз|король|дама|валет|10|9|8|2) — /gu)].map(match=>match[1]),
      ['туз','король','дама','валет','10','9','8','2']);
  }
  assert.match(deck.text,/Два джокера — владелец колоды/u);
  const sphere=entry('sphere-of-annihilation');
  assert.match(sphere.text,/5 × модификатор Интеллекта футов, минимум 5 футов/u);
  assert.match(entry('talisman-of-the-sphere').text,/10 футов плюс 10 × модификатор Интеллекта/u);
  assert.deepEqual(
    ['talisman-of-pure-good','talisman-of-ultimate-evil'].map(slug=>{
      const {attunementRequirement,charges}=entry(slug).item;
      return [attunementRequirement,charges.max];
    }),
    [['Доброе мировоззрение',7],['Злое мировоззрение',6]]
  );
  assert.match(entry('pipes-of-the-sewers').text,/бонусным действием потратить 1–3 заряда/u);
  assert.deepEqual(entry('robe-of-stars').item.charges,{max:6,recharge:'1к6 снятых звёзд в сумерках'});
});

test('each later 2014 wondrous item imports once and survives the v15 inventory transfer',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const entries=packs.map(pack=>pack.entries[0]);
    const {baseline,dependents}=withoutCatalogRecords(bundle,entries);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(),history=store.history();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const [index,pack] of packs.entries()){
      const [entry]=pack.entries;
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[[210],[213],[216],[232],[232,233],[239],[242,243],[247],[247],[247]][index]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const entry of entries){
      const game=store.read();
      const request={mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed,true);
    }
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries,store.inventory().entries);
  }finally{store.close();restored.close();}
});
