import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/storage.js',import.meta.url),'utf8');
const ui=readFileSync(new URL('../client/ui.js',import.meta.url),'utf8');
const reader=source.slice(source.indexOf('  function readInventoryItem('),source.indexOf('  function addInventory('));
test('inventory reader uses the saved snapshot, escapes imported fields and returns to the standalone inventory without writes',()=>{
 let html='',modalOptions,returned=0;const button={};const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context=vm.createContext({
  URL,esc,page:'play',contextKey:()=>'hero',snapshotKey:()=>'hero:0',
  state:{profile:{name:'Hero'}},modal:(value,options)=>{html=value;modalOptions=options;},$:()=>button,inventory:()=>returned++
 });
 vm.runInContext(ui+'\n'+reader,context);
 const item={quantity:2,entry:{name:{ru:'<script>name</script>',en:'Item'},text:'<img src=x onerror=bad()>',source:{title:'Source',version:'1',url:'https://example.com/source#page=2',terms:'Terms',attribution:'Author',changes:'Summary'},item:{attunement:true,attunementRequirement:'<condition>'}}};context.item=item;
 vm.runInContext('readInventoryItem(item)',context);assert.equal(modalOptions.revealFocusOnResize,'when-visible');assert.match(html,/В наличии: 2/);assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img/);assert.match(html,/&lt;condition&gt;/);assert.doesNotMatch(html,/<script>|<img/);assert.match(html,/noopener noreferrer/);assert.match(html,/Author/);button.onclick();assert.equal(returned,1);
 for(const url of ['javascript:alert(1)','data:text/html,test','https://name:password@example.com']){item.entry.source.url=url;vm.runInContext('readInventoryItem(item)',context);assert.doesNotMatch(html,/href=/);}
 item.entry.text='';vm.runInContext('readInventoryItem(item)',context);assert.match(html,/Текст не импортирован/);
});

test('inventory reads the ordinary weapon snapshot including exceptional measurements and properties',()=>{
 const pack=JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-weapons.json',import.meta.url),'utf8'));
 const cases=[
  ['net',/Урон<\/dt><dd>Не указан/,/Метательное 5\/15 фт/],
  ['sling',/Вес<\/dt><dd>Не указан/,/Боеприпасы 30\/120 фт/],
  ['blowgun',/Урон<\/dt><dd>1 колющий/,/Перезарядка/],
  ['quarterstaff',/Урон<\/dt><dd>1к6 дробящий/,/1к8 двумя руками в ближнем бою/],
 ];
 let html='';
 const context=vm.createContext({URL,esc:String,page:'play',contextKey:()=>'hero',snapshotKey:()=>'hero:0',
  state:{profile:{name:'Hero'}},modal:value=>{html=value;},$:()=>({})});
 vm.runInContext(ui+'\n'+reader,context);
 for(const [key,measurement,property] of cases){
  context.item={quantity:1,entry:pack.entries.find(({id})=>id==='srd51:2014:item:'+key)};
  vm.runInContext('readInventoryItem(item)',context);
  assert.match(html,measurement,key);
  assert.match(html,property,key);
  assert.doesNotMatch(html,/Редкость|Настройка:/,key);
 }
});

test('inventory reads ordinary tool estimates and retains an unlisted weight',()=>{
 const pack=JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-tools.json',import.meta.url),'utf8'));
 const cases=[
  ['dice-set','Игровой набор','0,1 зм','Не указан'],
  ['alchemists-supplies','Ремесленные инструменты','50 зм','8 фнт'],
 ];
 let html='';
 const context=vm.createContext({URL,esc:String,page:'play',contextKey:()=>'hero',snapshotKey:()=>'hero:0',
  state:{profile:{name:'Hero'}},modal:value=>{html=value;},$:()=>({})});
 vm.runInContext(ui+'\n'+reader,context);
 for(const [key,category,price,weight] of cases){
  context.item={quantity:1,entry:pack.entries.find(({id})=>id==='srd51:2014:item:'+key)};
  vm.runInContext('readInventoryItem(item)',context);
  assert.ok(html.includes('<h3>'+category+'</h3>'),key);
  assert.ok(html.includes('<dt>Цена</dt><dd>'+price+'</dd>'),key);
  assert.ok(html.includes('<dt>Вес</dt><dd>'+weight+'</dd>'),key);
  assert.doesNotMatch(html,/Редкость|Настройка:/,key);
 }
});

test('gear uses the same price and weight in catalog previews and inventory, with distinct capacity formats',()=>{
 const pack=JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-adventuring-gear.json',import.meta.url),'utf8'));
 const cases=[
  ['paper-sheet','0,2 зм','Не указан',null],
  ['waterskin','0,2 зм','5 фнт (в полном виде)','4 пинт.'],
  ['backpack','2 зм','5 фнт','1 куб. фт / 30 фнт'],
  ['barrel','2 зм','70 фнт','40 гал. жидкости или 4 куб. фт твёрдого груза'],
 ];
 let html='';
 const context=vm.createContext({URL,esc:String,page:'play',contextKey:()=>'hero',snapshotKey:()=>'hero:0',
  state:{profile:{name:'Hero'}},modal:value=>{html=value;},$:()=>({})});
 vm.runInContext(ui+'\n'+reader,context);
 for(const [key,price,weight,capacity] of cases){
  context.item={quantity:1,entry:pack.entries.find(({id})=>id==='srd51:2014:item:'+key)};
  const summary=vm.runInContext('SkazUI.ordinaryEquipmentFacts(item.entry.item)',context);
  assert.deepEqual(JSON.parse(JSON.stringify(summary.summaryFacts)),[['Цена',price],['Вес',weight]],key);
  vm.runInContext('readInventoryItem(item)',context);
  assert.ok(html.includes('<h3>Походное снаряжение</h3>'),key);
  assert.ok(html.includes('<dt>Цена</dt><dd>'+price+'</dd>'),key);
  assert.ok(html.includes('<dt>Вес</dt><dd>'+weight+'</dd>'),key);
  if(capacity)assert.ok(html.includes('<dt>Вместимость</dt><dd>'+capacity+'</dd>'),key);
  else assert.doesNotMatch(html,/Вместимость/,key);
  assert.doesNotMatch(html,/Редкость|Настройка:/,key);
 }
});

test('vehicle price, water speed and weight render from the same facts in previews and inventory',()=>{
 const pack=JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-vehicles.json',import.meta.url),'utf8'));
 const cases=[
  ['cart','Наземный транспорт','15 зм','Не указана','200 фнт','200 фнт'],
  ['rowboat','Водный транспорт','50 зм','1,5 мили/ч','100 фнт','1,5 мили/ч'],
  ['warship','Водный транспорт','25 000 зм','2,5 мили/ч','Не указан','2,5 мили/ч'],
 ];
 let html='';
 const context=vm.createContext({URL,esc:String,page:'play',contextKey:()=>'hero',snapshotKey:()=>'hero:0',
  state:{profile:{name:'Hero'}},modal:value=>{html=value;},$:()=>({})});
 vm.runInContext(ui+'\n'+reader,context);
 for(const [key,category,price,speed,weight,primary] of cases){
  context.item={quantity:1,entry:pack.entries.find(({id})=>id==='srd51:2014:vehicle:'+key)};
  const summary=vm.runInContext('SkazUI.ordinaryEquipmentFacts(item.entry.item)',context);
  assert.equal(summary.category,category,key);
  assert.equal(summary.primary,primary,key);
  assert.deepEqual(JSON.parse(JSON.stringify(summary.summaryFacts)),[['Цена',price],['Скорость',speed],['Вес',weight]],key);
  vm.runInContext('readInventoryItem(item)',context);
  assert.ok(html.includes('<h3>'+category+'</h3>'),key);
  for(const [label,value] of [['Цена',price],['Скорость',speed],['Вес',weight]])
   assert.ok(html.includes('<dt>'+label+'</dt><dd>'+value+'</dd>'),key+' '+label);
  assert.doesNotMatch(html,/Редкость|Настройка:/,key);
 }
});
