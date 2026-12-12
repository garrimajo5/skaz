
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-infusion-references.json',import.meta.url),'utf8'));
const cards=validateCatalog(pack);
const get=slug=>cards.find(card=>card.id.endsWith(':'+slug)||card.id.endsWith(':artificer-tasha-'+slug));
const text=slug=>get(slug).text;

test('Repeating Shot distinguishes loading, ammunition creation, and ranged bonuses',()=>{
 assert.match(text('repeating-shot'),/простое или воинское оружие со свойством «боеприпас».*требует настройки.*\+1 к броскам атаки и урона при дальнобойной атаке/);
 assert.match(text('repeating-shot'),/«перезарядка» не ограничивает число выстрелов.*дальнобойную атаку этим оружием.*не заряжено боеприпасом.*один магический боеприпас.*после попадания или промаха/s);
 assert.ok(get('repeating-shot').links.includes('legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition'));
});

test('Level-two replication links exactly eight unattuned choices and keeps other options separate',()=>{
 const card=get('replicate-magic-item-level-two');
 const expected=[
  'legacy:2014:item:alchemy-jug','legacy:2014:item:cap-of-water-breathing','legacy:2014:item:sending-stones',
  'srd51:2014:item:bag-of-holding','srd51:2014:item:goggles-of-night','srd51:2014:item:rope-of-climbing',
  'srd51:2014:item:wand-of-magic-detection','srd51:2014:item:wand-of-secrets',
 ];
 assert.deepEqual(card.links.filter(id=>id.includes(':item:')).sort(),expected);
 assert.equal(card.text.split('\n').filter(line=>line.startsWith('• ')).length,8);
 assert.match(card.text,/выбери один конкретный магический предмет.*изучать несколько раз.*по таблицам не выше твоего уровня|выбери один конкретный магический предмет.*изучать несколько раз.*из таблиц не выше твоего уровня/);
 assert.match(card.text,/обычные магические предметы, кроме зелий и свитков/);
 assert.match(card.text,/окончании инфузии содержимое Сумки хранения без вреда появляется на её месте и рядом/);
});

test('Legacy DMG items preserve the jug limits, cap boundaries and paired-stone recovery',()=>{
 const jug=text('alchemy-jug');
 assert.match(jug,/12 фунтов.*галлон.*плещется даже пустым/s);
 assert.match(jug,/Действием назови.*Другим действием.*до 2 галлонов в минуту.*следующий рассвет/s);
 for(const limit of ['вода — 8 галлонов','солёная — 12','пиво — 4','майонез и уксус — по 2','вино и мёд — по 1','масло — 1 кварта','кислота — 8 унций','яд — половина унции']) assert.ok(jug.includes(limit),limit);
 assert.match(text('cap-of-water-breathing'),/под водой с надетой шапкой.*действием.*дышать под водой.*повторного командного слова или когда ты выходишь из воды/);
 assert.match(text('sending-stones'),/действием.*существо, которое несёт второй.*никто не несёт.*заклинание не применяется.*наложено «Послание».*рассвета.*оставшийся теряет магию/s);
});

test('The infused servant preserves class-bound hit points, turn economy and attack rules',()=>{
 assert.match(text('homunculus-servant'),/самоцвету или кристаллу стоимостью от 100 зм.*сердцем/s);
 assert.match(text('homunculus-servant'),/та же инициатива.*сразу после твоего.*только Уклоняться.*бонусное действие.*действие из статблока.*недееспособен/s);
 assert.match(text('homunculus-servant'),/«Починка» возвращает ему 2к6 хитов.*сердце остаётся/);
 const stats=text('homunculus-servant-stat-block');
 assert.match(stats,/КД 13.*1 \+ модификатор Интеллекта изобретателя \+ уровень изобретателя.*к4.*Скорость 20 футов, полёт 30 футов/s);
 assert.match(stats,/Сила 4 \(−3\), Ловкость 15 \(\+2\), Телосложение 12 \(\+1\), Интеллект 10 \(\+0\), Мудрость 10 \(\+0\), Харизма 7 \(−2\)/);
 assert.match(stats,/Внимательность 2 × БМ.*пассивная Внимательность 10 \+ 2 × БМ.*Тёмное зрение 60 футов/);
 assert.match(stats,/Силовой удар.*Дальнобойная атака оружием.*30 футов.*1к4 \+ БМ.*накладывает заклинание.*«касание».*слуга может реакцией.*120 футов/s);
 assert.match(stats,/7 хитов.*\+5 к попаданию и 1к4 \+ 2 урона.*Внимательность 14/);
 assert.ok(get('homunculus-servant-stat-block').links.includes('srd51:2014:monster:homunculus'));
});

test('All seven reviewed cards and their internal references install atomically and preserve the game',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 const {version}=bundledCatalog();
 store.catalog.installBundled({version});
 const before=store.read();
 const {added,bundledLinks}=store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 assert.equal(added,7+bundledLinks.length);
 const repeat=store.catalog.importEntries(pack,{apply:true});
 assert.equal(repeat.added,0);
 assert.equal(repeat.unchanged,7);
 for(const card of cards){
  assert.ok(isReviewedCatalogEntry(card));
  for(const name of Object.values(card.name)){
   const result=store.catalog.search(new URLSearchParams({kind:card.kind,q:name}));
   assert.ok(result.entries.some(entry=>entry.id===card.id),name);
  }
  const {entry,related}=store.catalog.lookup(new URLSearchParams({id:card.id}));
  assert.deepEqual(entry,card);
  assert.deepEqual(related.map(({id})=>id).sort(),card.links);
 }
 const replicated=store.catalog.lookup(new URLSearchParams({id:get('replicate-magic-item-level-two').id}));
 for(const {id} of replicated.related.filter(entry=>entry.kind==='item')){
  const {entry}=store.catalog.lookup(new URLSearchParams({id}));
  assert.equal(entry.item.attunement,false,id);
 }
 assert.deepEqual(store.read(),before);
});
