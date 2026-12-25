import SkazItemCharges from '../client/item-charges.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const context=vm.createContext({});vm.runInContext(source,context);
const row=vm.runInContext('SkazUI.entryRow',context);
test('paging reveals the focused workspace action including the reverse direction, but leaves dialog scrolling alone',()=>{
 const seen=[];
 const env=vm.createContext({revealReadingFocus:button=>seen.push('reveal '+button.id)});
 vm.runInContext(source,env);
 const pager=vm.runInContext('SkazUI.focusPager',env);
 const control=(id,inMain=true)=>({id,focus:()=>seen.push('focus '+id),closest:selector=>selector==='#main'&&inMain});
 const next=control('next'),prev=control('prev');
 assert.equal(pager(next,prev),true);
 next.disabled=true;
 assert.equal(pager(next,prev),true);
 prev.disabled=true;
 assert.equal(pager(next,prev),false);
 assert.equal(pager(control('dialog',false)),true);
 assert.deepEqual(seen,['focus next','reveal next','focus prev','reveal prev','focus dialog']);
});
const storage=await readFile(new URL('../client/storage.js',import.meta.url),'utf8');
const metadataSource=storage.slice(storage.indexOf('  function inventoryRowMetadata('),storage.indexOf('  async function inventory(',storage.indexOf('  function inventoryRowMetadata(')));
test('collapsed inventory metadata distinguishes zero and unknown charges per unit and bounds long stacks',()=>{
 const c=vm.createContext({esc:String,SkazItemCharges});vm.runInContext(source+'\n'+metadataSource,c);const metadata=vm.runInContext('inventoryRowMetadata',c);
 const text=metadata({quantity:4,chargeCounts:[0,null,7,2],entry:{item:{attunement:true,charges:{max:7}}}});
 assert.equal(text,'Требует настройки · Заряды: №1 0/7 · №2 укажи остаток · №3 7/7 · ещё 1');
 const html=row({name:{ru:'Палочка'},metadata:text});assert.match(html.match(/<summary>([\s\S]*?)<\/summary>/)[1],/№1 0\/7 · №2 укажи остаток · №3 7\/7/);
 assert.equal(metadata({quantity:1,entry:{}}),'Требование настройки не указано');
});
test('imported names, descriptions and badge cannot introduce active markup into shared rows',()=>{
 const html=row({name:{ru:'<img src=x onerror=alert(1)>',en:'" onclick="evil'},badge:'<script>x</script>',description:'</p><iframe src=x></iframe>',className:'" onclick="evil',detailsClass:'" open onclick="evil'});
 assert.doesNotMatch(html,/<(?:img|script|iframe)\b/);assert.doesNotMatch(html,/class="[^"]*" onclick=/);
 assert.match(html,/&lt;img/);assert.match(html,/&lt;\/p&gt;/);assert.match(html,/&quot; onclick=&quot;evil/);
});
test('description disclosure and mutations are separate keyboard targets, including absent descriptions',()=>{
 const html=row({name:{ru:'Предмет'},actions:'<button data-item="stable-id">Списать</button>',metadata:'Без настройки'});
 const summary=html.match(/<summary>([\s\S]*?)<\/summary>/)[1];assert.doesNotMatch(summary,/<button/);
 assert.ok(html.indexOf('</details>')<html.indexOf('data-item="stable-id"'));
 assert.match(html,/Сохранена справочная ссылка; описание не импортировано/);assert.doesNotMatch(html,/undefined|null/);
});

test('campaign retry stays before changing error text and describes its current reason',()=>{
 const render=vm.runInContext('SkazUI.sectionLoadFailure',context);
 const output=render('Карта недоступна','<b>Новый отказ</b>','map-retry',false);
 assert.match(output,/<button[^>]+aria-describedby="map-retry-message"[^>]*>.*<\/button><p[^>]+id="map-retry-message"[^>]*>&lt;b&gt;Новый отказ&lt;\/b&gt;/);
});

test('campaign results keep the retry button through waiting and another failure',()=>{
 const update=vm.runInContext('SkazUI.refreshSectionResults',context);
 const attributes=new Map();
 const control={setAttribute:(name,value)=>attributes.set(name,value),removeAttribute:name=>attributes.delete(name)};
 const message={textContent:'Первая ошибка'};
 const region={
  querySelector:selector=>selector==='.section-retry'?control:message,
  ownerDocument:{activeElement:control},
  setAttribute:(name,value)=>attributes.set(name,value),
  set innerHTML(_){assert.fail('retry control was replaced');},
  focus(){assert.fail('retry control lost focus');}
 };
 const render=()=>assert.fail('retry panel was re-rendered');
 update(region,{failure:'Первая ошибка',busy:true,render});
 assert.equal(attributes.get('aria-disabled'),'true');
 assert.equal(attributes.get('aria-busy'),'true');
 update(region,{failure:'Вторая ошибка',busy:false,render});
 assert.equal(message.textContent,'Вторая ошибка');
 assert.equal(attributes.has('aria-disabled'),false);
 assert.equal(attributes.get('aria-busy'),'false');
 assert.equal(region.ownerDocument.activeElement,control);
});

test('recovered campaign results receive focus only if the removed retry owned it',()=>{
 const update=vm.runInContext('SkazUI.refreshSectionResults',context);
 const retry={};
 const search={};
 for(const previousFocus of [retry,search]){
  const calls=[];
  const region={
   querySelector:()=>retry,ownerDocument:{activeElement:previousFocus},
   setAttribute(){},set innerHTML(value){calls.push(value);},
   focus(options){assert.equal(options.preventScroll,true);calls.push('focus');}
  };
  update(region,{failure:null,busy:false,render:()=>'results',decorate:()=>calls.push('decorate')});
  assert.deepEqual(calls,previousFocus===retry?['results','decorate','focus']:['results','decorate']);
 }
});

test('inline focus clears fractional edges even when scrollLeft truncates pixels',()=>{
 const reveal=vm.runInContext('SkazUI.revealInlineControl',context);
 let x=40;
 const rail={clientWidth:622,clientLeft:0,scrollWidth:1100,getBoundingClientRect:()=>({left:60}),
  get scrollLeft(){return x;},set scrollLeft(value){x=Math.trunc(value);}};
 const button=(left,right)=>({getClientRects:()=>[{}],getBoundingClientRect:()=>({left:left-x,right:right-x})});
 const end=button(625,722.875);
 reveal(rail,end);
 assert.equal(x,41);
 reveal(rail,end);
 assert.equal(x,41);
 reveal(rail,button(100.75,180));
 assert.equal(x,40);
});

test('a full-width shortcut stays visible when its outline cannot fit the rail',()=>{
 const env=vm.createContext({getComputedStyle:()=>({outlineWidth:'2px',outlineOffset:'1px'})});
 vm.runInContext(source,env);
 const reveal=vm.runInContext('SkazUI.revealInlineControl',env);
 for(const [width,offset,expected] of [[195,0,538],[195,0.375,538],[195,-12,526],[191,0,536],[180,0,535]]){
  let x=538;
  const rail={clientWidth:195,clientLeft:1,scrollWidth:1400,getBoundingClientRect:()=>({left:57}),
   get scrollLeft(){return x;},set scrollLeft(value){x=Math.trunc(value);}};
  const button={getClientRects:()=>[{}],getBoundingClientRect(){
   const left=58+538+offset-x;
   return {left,right:left+width};
  }};
  for(let i=0;i<3;i++){
   reveal(rail,button,{includeOutline:true});
   assert.equal(x,expected,'stable scroll for width '+width+' and offset '+offset);
  }
 }
});
