import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-navigation-names-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const names={
 play:['Быстрый доступ','Игра · Быстрый доступ'], hero:['Персонаж','Лист персонажа'],
 spells:['Магия'], inventory:['Инвентарь','Вещи'], map:['Карта'], quests:['Задания'],
 journal:['Журнал'], campaign:['Кампания'], people:['Персонажи кампании'],
 library:['Справочник','Справочник · Справка']
};
const byName=(nav,name)=>nav.getByRole('button',{name,exact:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const profiles=[
 [1512,982,'wide'],[1319,900,'side'],[1320,900,'wide'],[1320,899,'side'],
 [1180,820,'side'],[820,1180,'dock'],[744,1133,'dock'],[390,844,'dock'],[1512,982,'wide']
];

async function checkMenu(page,layout,enabled,route){
 const dock=layout==='dock';
 const nav=page.getByRole('navigation',{name:dock?'Навигация по игре':'Основная навигация',exact:true});
 assert.equal(await page.getByRole('navigation',{name:/^(Основная навигация|Навигация по игре)$/}).count(),1);
 const expected=Object.keys(names).filter(key=>{
  if(key==='people')return enabled&&layout==='wide';
  if(key==='campaign')return enabled;
  return key!=='map'||!enabled||!dock;
 });
 const label=[layout,enabled,route].join(' ');
 assert.equal(await nav.getByRole('button').count(),expected.length,label);
 for(const key of expected){
  const [full,short=full]=names[key];
  const button=byName(nav,dock?short:full);
  const target=key==='people'?'[data-campaign-people-shortcut]':'[data-page='+key+']';
  assert.equal(await button.and(nav.locator(target)).count(),1,label+' '+key);
 }
 const current=nav.locator('[aria-current=page]:visible');
 assert.equal(await current.count(),1,label);
 assert.equal(await nav.locator('button.active:visible').count(),1,label);
 assert.ok(await current.evaluate(el=>el.classList.contains('active')),label);
 const selected=route==='people'&&layout!=='wide'?'campaign':route;
 assert.equal(await current.and(nav.locator(selected==='people'?'[data-campaign-people-shortcut]':'[data-page='+selected+']')).count(),1,label);
 if(route==='people'){
  const sections=page.getByRole('navigation',{name:'Разделы кампании'});
  assert.equal(await sections.locator('[aria-current=page]').count(),1,label);
  assert.equal(await byName(sections,'Персонажи').getAttribute('aria-current'),'page',label);
 }
 return nav;
}

async function run(browser,enabled,theme){
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto('http://127.0.0.1:4337/#play');
  await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
  const nav=await checkMenu(page,'wide',enabled,'play');
  await byName(nav,'Персонаж').press('Enter');
  await page.locator('nav [data-page=hero][aria-current=page]:visible').waitFor();
  await checkMenu(page,'wide',enabled,'hero');
  await byName(nav,'Магия').locator('svg').tap();
  await page.locator('nav [data-page=spells][aria-current=page]:visible').waitFor();
  await checkMenu(page,'wide',enabled,'spells');
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  if(enabled){
   await byName(nav,'Персонажи кампании').press('Enter');
   await page.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
  }
  for(const [width,height,layout] of profiles){
   await page.setViewportSize({width,height});
   await settle(page);
   await checkMenu(page,layout,enabled,enabled?'people':'spells');
  }
  console.log({theme,enabled,profiles:profiles.length});
 }finally{await page.close();}
}

for(const campaignPeople of [true,false]){
 const fixture=createQuickAccessFixture({campaignPeople});
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const browser=await chromium.launch({channel:'msedge'});
  try{
   for(const theme of ['polar','coal','atlas'])await run(browser,campaignPeople,theme);
  }finally{await browser.close();}
 }finally{await fixture.stop();}
}
