import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const pack=read('srd51-feather-token');
const coverage=read('srd51-feather-token.coverage');
const [item,roc]=pack.entries;

test('the 2014 Feather Token retains six distinct single-use effects',()=>{
  assert.equal(coverage.expectedSubsetCount,pack.entries.length);
  assert.deepEqual(coverage.entries,[{id:item.id,nameEn:item.name.en,pages:[221,222]},{id:roc.id,nameEn:roc.name.en,pages:[342]}]);
  assert.equal(item.source.url,coverage.sourceUrl+'#page=221');
  assert.equal(item.source.usage,'cc-by-4.0');
  assert.deepEqual(item.item,{type:'wondrous',rarity:'rare',attunement:false});
  const variants=item.text.split('\n\n').filter(line=>/\(\d{2}–\d{2,3}\)/u.test(line));
  assert.deepEqual(variants.map(line=>line.split('. ',1)[0]),
    ['Якорь (01–20)','Птица (21–35)','Веер (36–50)','Лодка-лебедь (51–65)','Дерево (66–90)','Кнут (91–100)']);
  assert.match(variants[0],/24 часа.*Повторное касание.*перо исчезает/u);
  assert.match(variants[1],/не атакует.*500 фунтов.*16 миль.*144 мили.*1000 фунтов.*половинной скорости/u);
  assert.match(variants[2],/На борту.*10 футов.*5 миль в час на 8 часов/u);
  assert.match(variants[3],/диаметром не менее 60 футов.*повернуть до 90°.*32 существ Среднего.*4 места.*9.*24 часа/u);
  assert.match(variants[4],/открытом воздухе.*немагический дуб.*60 футов.*5 футов.*20 футов/u);
  assert.match(variants[5],/бонусным действием.*20 футов.*10 футов.*через час.*недееспособности или смерти/u);
  const {items:mappings}=read('dndsu-rule-item-mappings-2014');
  assert.deepEqual(mappings.filter(m=>m.catalogId===item.id).map(m=>[m.url,m.sourceId]),
    [['https://dnd.su/items/167-quaals-feather-token/','101']]);
  assert.ok(!mappings.some(m=>m.url.includes('/2256-feather-token/')));
});

test('Feather Token and Roc import together, and a single use survives replay and v15',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const baseline={...bundle,entries:bundle.entries.filter(entry=>entry.id!==item.id&&entry.id!==roc.id)};
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,2);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,2);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read(),before);

    for(const q of [item.name.ru,item.name.en]){
      const params=new URLSearchParams({q,kind:'item',rarity:'rare'});
      assert.deepEqual(store.catalog.search(params).entries.map(entry=>entry.id),[item.id]);
    }
    const linked=store.catalog.lookup(new URLSearchParams({id:item.links[0]})).entry;
    assert.equal(linked.name.en,'Roc');
    assert.deepEqual(linked.monster,{size:'gargantuan',type:'monstrosity',armorClass:15,hitPoints:248,
      speed:{walk:20,fly:120},abilities:{str:28,dex:10,con:20,int:3,wis:10,cha:9},challenge:'11',xp:7200});
    assert.match(linked.text,/Когти.*\+13.*5 футов.*23 \(4к6 \+ 9\).*СЛ высвобождения 19.*не может атаковать когтями другую цель/u);
    assert.match(linked.text,/запрет атак из правил предмета/u);
    const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,...fields});
    const row=target=>target.inventory().entries.find(entry=>entry.catalogId===item.id);
    store.addInventory(command({catalogId:item.id,quantity:2}));
    assert.equal(row(store).quantity,2);
    assert.equal(row(store).chargeCounts,undefined);
    const spend=command({catalogId:item.id,quantity:1});
    store.removeInventory(spend);
    assert.equal(store.removeInventory(spend).replayed,true);
    assert.equal(row(store).quantity,1);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.equal(row(restored).quantity,1);
    assert.deepEqual(row(restored).entry,item);
    store.undoInventory(command({targetMutationId:spend.mutationId}));
    assert.equal(row(store).quantity,2);
    assert.deepEqual(store.read().state,before.state);
  }finally{
    store.close();
    restored.close();
  }
});
