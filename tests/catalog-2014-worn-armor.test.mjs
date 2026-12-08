import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const records=[
  ['armor-plus-1',[208],'rare',false],
  ['armor-plus-2',[208],'very-rare',false],
  ['armor-plus-3',[208],'legendary',false],
  ['armor-of-invulnerability',[208],'legendary',true],
  ['armor-of-resistance',[208,209],'rare',true],
  ['armor-of-vulnerability',[209],'rare',true],
  ['demon-armor',[218],'very-rare',true],
  ['dragon-scale-mail',[219],'very-rare',true],
  ['dwarven-plate',[220],'very-rare',false],
  ['elven-chain',[220],'rare',false],
  ['plate-armor-of-etherealness',[233],'legendary',true],
];
const packs=records.map(([slug])=>read('srd51-'+slug));

test('SRD 2014 worn armor preserves distinct bonuses, resistance choices and the two curse endings',()=>{
  const [plusOne,plusTwo,plusThree,invulnerability,resistance,vulnerability,demon,dragon,dwarf,elf,ethereal]=packs.map(pack=>pack.entries[0]);
  for(const [index,entry] of [plusOne,plusTwo,plusThree].entries()){
    assert.equal(entry.name.en,'Armor, +'+(index+1));
    assert.ok(entry.text.includes('Бонус +'+(index+1)+' к КД действует, пока носишь'));
    assert.match(entry.text,/лёгкий, средний или тяжёлый доспех/u);
  }
  assert.match(invulnerability.text,/латы.*сопротивление немагическому урону/u);
  assert.match(invulnerability.text,/Действием.*иммунитет к немагическому урону на 10 минут.*снимешь латы.*со следующего рассвета/u);
  assert.match(resistance.text,/Пока носишь доспех.*сопротивление одному типу урона/u);
  assert.match(resistance.text,/броском к10.*1 — кислота, 2 — холод, 3 — огонь, 4 — силовое поле, 5 — электричество, 6 — некротический урон, 7 — яд, 8 — психический урон, 9 — излучение, 10 — звук/u);
  assert.match(vulnerability.text,/Мастер выбирает вид или определяет его случайно/u);
  assert.match(vulnerability.text,/«Опознании» доспеха или настройке.*сохраняется после снятия лат.*«Снятие проклятия» или подобная магия/u);
  assert.match(vulnerability.text,/уязвим к двум остальным видам.*К виду, выбранному для сопротивления, это не относится/u);
  assert.match(demon.text,/\+1 к КД.*язык Бездны/u);
  assert.match(demon.text,/безоружные удары руками.*магическим оружием.*рубящий урон, кость урона к8.*\+1 к броскам атаки и урона/u);
  assert.match(demon.text,/Надев их.*снять их только после.*против демонов и спасброски против их заклинаний и особых способностей.*с помехой/u);
  assert.match(dragon.text,/\+1 к КД.*спасброски против «Ужасающего присутствия» и оружия дыхания драконов/u);
  assert.match(dragon.text,/Чёрный и медный — кислота, синий и бронзовый — электричество, латунный, золотой и красный — огонь, зелёный — яд, серебряный и белый — холод/u);
  assert.match(dragon.text,/Действием.*расстояние и направление.*того же вида.*30 миль.*со следующего рассвета/u);
  assert.match(dwarf.text,/\+2 к КД/u);
  assert.match(dwarf.text,/против воли вдоль земли.*реакцией.*до 10 футов/u);
  assert.match(elf.text,/\+1 к КД, пока носишь её/u);
  assert.match(elf.text,/даже если у тебя нет владения средними доспехами/u);
  assert.match(ethereal.text,/действием произнеси командное слово.*эффект «Эфирности»/u);
  assert.match(ethereal.text,/до 10 минут.*снимаешь латы.*снова произносишь командное слово действием.*со следующего рассвета/u);
});

test('the 21 armor forms match the pinned inventory and each new piece imports separately',()=>{
  const {bundle}=bundledCatalog();
  const registry=read('srd51-armor-inventory').sections[0].entries;
  const armor=bundle.entries.filter(entry=>entry.item?.type==='armor');
  assert.deepEqual(armor.map(entry=>entry.id).sort(),registry.map(row=>row.id).sort());
  assert.equal(armor.length,21);
  const store=openStore(':memory:');
  try{
    // The earlier catalog could import the armor before Identify linked back to it.
    const priorIdentify=read('history/2026-11-28/bundled-catalog').entries.find(entry=>entry.id==='srd51:2014:spell:identify');
    const beforeArmor={...bundle,entries:bundle.entries.map(entry=>entry.id===priorIdentify.id?priorIdentify:entry)};
    const {baseline,dependents}=withoutCatalogRecords(beforeArmor,packs.map(pack=>pack.entries[0]));
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(),history=store.history();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const [index,[slug,pages,rarity,attunement]] of records.entries()){
      const pack=packs[index],entry=pack.entries[0];
      assert.equal(entry.id,'srd51:2014:item:'+slug);
      assert.ok(entry.source.url.endsWith('#page='+pages[0]));
      assert.deepEqual(read('srd51-'+slug+'.coverage').entries[0].pages,pages);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.deepEqual(entry.item,{type:'armor',rarity,attunement});
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:entry.id})).related.map(row=>row.id).sort(),entry.links.toSorted());
    }
    const installed=store.catalog.installBundled({version:preview.version});
    assert.equal(installed.added,dependents.length);
    assert.equal(installed.updated,1);
    assert.ok(store.catalog.lookup(new URLSearchParams({id:priorIdentify.id})).entry.links.includes('srd51:2014:item:armor-of-vulnerability'));
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const {entries:[entry]} of packs){
      const game=store.read();
      store.addInventory({mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1});
      const row=store.inventory().entries.find(item=>item.catalogId===entry.id);
      assert.equal(row.quantity,1);
      assert.equal(row.chargeCounts,undefined);
    }
    assert.deepEqual(store.read().state,before.state);
  }finally{store.close();}
});
