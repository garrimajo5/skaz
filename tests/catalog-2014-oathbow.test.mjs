import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const single=read('srd51-oathbow'), [entry]=single.entries;
const coverage=read('srd51-oathbow.coverage');
const cover='srd51:2014:mechanic:cover';

test('the 2014 Oathbow limits the sworn enemy and applies the benefits to the correct ranged attack', () => {
  const weapons=read('srd51-weapon-inventory').sections.flatMap(section=>section.entries);
  assert.deepEqual(weapons.find(row=>row.id===entry.id),{id:entry.id,nameEn:'Oathbow',page:231});
  assert.equal(entry.source.url,coverage.sourceUrl+'#page=231');
  assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:'Oathbow',pages:[231]}]);
  assert.deepEqual(entry.item,{type:'weapon',rarity:'very-rare',attunement:true});
  assert.deepEqual(entry.links,[cover]);
  assert.match(entry.text,/дальнобойную атаку этим луком.*командную фразу.*до рассвета через семь дней/u);
  assert.match(entry.text,/один заклятый враг.*погибает, нового можно выбрать после следующего рассвета/u);
  assert.match(entry.text,/этим луком против заклятого врага.*преимущество.*только полное укрытие.*Большая дистанция не даёт помеху.*При попадании.*3к6 колющего урона/u);
  assert.match(entry.text,/Пока твой заклятый враг жив, броски атаки любым другим оружием совершаются с помехой/u);
});

test('the Oathbow imports separately and transfers without choosing an enemy or changing the hero', () => {
  const store=openStore(':memory:');
  const restore=openStore(':memory:');
  try {
    const {bundle}=bundledCatalog();
    const {baseline,dependents}=withoutCatalogRecords(bundle,[entry]);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(), preview=store.catalog.previewBundled();
    assert.equal(preview.added,1+dependents.length);
    assert.equal(store.catalog.importEntries(single,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(single,{apply:true}).unchanged,1);
    assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:entry.id})).related.map(row=>row.id),[cover]);
    const search=new URLSearchParams({kind:'item',q:'Oathbow',rarity:'very-rare',attunement:'true'});
    assert.deepEqual(store.catalog.search(search).entries.map(row=>row.id),[entry.id]);

    const add={mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:entry.id,quantity:1};
    store.addInventory(add);
    assert.equal(store.addInventory(add).replayed,true);
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read().state,before.state);
    assert.equal(store.inventory().entries[0].chargeCounts,undefined);
    restore.importActive({mutationId:randomUUID(),expectedRevision:restore.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restore.inventory().entries,store.inventory().entries);
  } finally {
    store.close();
    restore.close();
  }
});
