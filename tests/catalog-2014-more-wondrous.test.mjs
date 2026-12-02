import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["carpet-of-flying","cloak-of-arachnida","dimensional-shackles","dust-of-sneezing-and-choking","efficient-quiver","efreeti-bottle","necklace-of-fireballs","periapt-of-health","periapt-of-proof-against-poison","wind-fan","winged-boots","robe-of-scintillating-colors"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD Wondrous mobility, charges and effects stay distinct',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  assert.match(entry('efreeti-bottle').text,/01–10: ифрит нападает на тебя/u);
  assert.match(entry('efreeti-bottle').text,/11–90:.*возвращается в бутыль/u);
  const carpet=entry('carpet-of-flying');
  assert.match(carpet.text,/до удвоенной обычной нагрузки.*вдвое меньше/u);
  assert.match(entry('dimensional-shackles').text,/Через межпространственный портал пройти можно/u);
  assert.match(entry('wind-fan').text,/накопленный риск на 20 процентных пунктов/u);
  assert.match(entry('winged-boots').text,/4 часа полёта.*минимум 1 минуту/u);
  assert.deepEqual(entry('necklace-of-fireballs').item.charges,{max:9,recharge:'1к6 + 3 бусины изначально. Укажи фактическое количество экземпляра. Потраченные бусины не восстанавливаются.'});
  assert.equal(entry('winged-boots').item.charges,undefined);
  assert.match(entry('necklace-of-fireballs').text,/За каждую бусину после первой круг/u);
  assert.equal(entry('robe-of-scintillating-colors').item.charges.max,3);
  assert.match(entry('robe-of-scintillating-colors').text,/в ярком свете.*в момент активации.*Мудрости СЛ 15/u);
});

test('each additional 2014 wondrous item imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[[213],[214],[219],[219],[220],[220],[231],[232],[232],[250,251],[251],[238]][index]);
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
