import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["amulet-of-the-planes","bead-of-force","belt-of-dwarvenkind","boots-of-the-winterlands","brooch-of-shielding","cape-of-the-mountebank"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD Wondrous items retain distinct limits, attunement, and objects of resistance',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  const amulet=entry('amulet-of-the-planes');
  assert.match(amulet.text,/Интеллекта СЛ 15/u);
  assert.match(amulet.text,/При 1–60.*При 61–100/u);
  const bead=entry('bead-of-force');
  assert.match(bead.text,/Ловкости СЛ 15.*5к4 урона силовым полем/u);
  assert.match(bead.text,/провалившее спасбросок и полностью оказавшееся внутри/u);
  assert.equal(bead.item.charges,undefined);
  assert.match(entry('belt-of-dwarvenkind').text,/Телосложение увеличивается на 2, максимум до 20/u);
  assert.match(entry('brooch-of-shielding').text,/сопротивление урону силовым полем и иммунитет к урону от заклинания/u);
  assert.deepEqual(packs.map(pack=>pack.entries[0].item.attunement),[true,false,true,true,true,false]);
});

test('each 2014 wondrous item imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[[207],[211],[211],[212],[212],[213]][index]);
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
