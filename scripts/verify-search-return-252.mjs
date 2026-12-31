import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-search-return-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});

async function selectWord(input,text){
 await input.fill(text);
 await input.press('End');
 for(let i=0;i<4;i++)await input.press('Shift+ArrowLeft');
}
async function checkWord(input,text){
 const cursor=await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
 assert.deepEqual(cursor,[text,text.length-4,text.length,'backward']);
}
async function tabTo(page,input,text){
 const active=()=>input.evaluate(el=>document.activeElement===el);
 for(let i=0;i<70&&!await active();i++)await page.keyboard.press('Tab');
 assert.equal(await active(),true);
 await frame(page);
 await checkWord(input,text);
}
async function verify(theme,width,height,returnWidth,returnHeight){
 const game=createQuickAccessFixture({campaignPeople:true,quests:[{title:'Встреча у реки',description:'',status:'active',steps:[]}],secondBook:{name:'Лира',spells:['light']}});
 const page=await browser.newPage({hasTouch:true,viewport:{width:1512,height:982}});
 page.setDefaultTimeout(6000);
 const l=selector=>page.locator(selector);
 const nav=l('.sidebar nav:visible,.bottomnav:visible');
 const book=l('#personal-spell-search input[name=q]');
 const people=l('#campaign-query');
 const waitList=()=>l('#campaign-people-results[aria-busy=false]').waitFor();
 const gate=Promise.withResolvers();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const roster=async()=>{
  const direct=nav.locator('[data-campaign-people-shortcut]');
  if(await direct.isVisible())await direct.tap();
  else{
   await nav.locator('[data-page=campaign]').tap();
   await l('.campaign-sections [data-target=people]').tap();
  }
  await people.waitFor();
 };
 const magic=async()=>{
  await nav.locator('[data-page=spells]').press('Enter');
  await l('#personal-spell-scopes').waitFor();
  if(!await book.isVisible())await l('.book-filters summary').tap();
 };
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await l('#sync-status[data-state=ready]').waitFor();
  const before=await (await fetch(origin+'/api/workspace')).json();
  await magic();
  await selectWord(book,'Луч огня');
  await page.setViewportSize({width,height});await frame(page);
  await checkWord(book,'Луч огня');
  await roster();await waitList();
  await people.fill('Страж');
  await people.press('Enter');await waitList();
  await selectWord(people,'Страж леса');
  await page.setViewportSize({width:returnWidth,height:returnHeight});await frame(page);
  await checkWord(people,'Страж леса');
  await magic();
  await checkWord(book,'Луч огня');
  await tabTo(page,book,'Луч огня');await page.keyboard.insertText('света');
  assert.equal(await book.inputValue(),'Луч света');
  // Delay the applied search. Neither navigation nor a late response should submit the draft.
  const calls=[];
  await page.route('**/api/campaign-people?*',async route=>{
   const query=new URL(route.request().url()).searchParams.get('q');
   if(query){calls.push(query);await gate.promise;}
   await route.continue();
  });
  await roster();await frame(page);
  await checkWord(people,'Страж леса');
  assert.notEqual(await people.evaluate(el=>document.activeElement===el),true);
  await tabTo(page,people,'Страж леса');await page.keyboard.insertText('моря');
  await resizeVisibleArea(page,Math.floor(returnHeight*.56),0);
  gate.resolve();await waitList();await frame(page);
  assert.deepEqual(calls,['Страж']);
  assert.deepEqual(await people.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el===document.activeElement]),['Страж моря',10,10,true]);
  await resizeVisibleArea(page,null,null);
  assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>history.state)),/Страж|Луч/);
  const jump=async key=>nav.locator('[data-page='+key+']').press('Enter');
  const quest=l('#personal-quest-search input[name=q]');
  const status=l('#personal-quest-search select[name=status]');
  const library=l('#catalog-search input[name=q]');
  const card=l('#personal-quest-results').getByText('Встреча у реки',{exact:true}).first();
  await jump('quests');await card.waitFor();
  await status.selectOption('completed');
  await selectWord(quest,'Слуги тени');
  await jump('library');
  await selectWord(library,'Луч огня');
  await magic();
  await jump('quests');await card.waitFor();
  await checkWord(quest,'Слуги тени');
  assert.equal(await status.inputValue(),'completed');
  assert.equal(await quest.evaluate(e=>document.activeElement===e),false);
  await tabTo(page,quest,'Слуги тени');await page.keyboard.insertText('ночи');
  assert.equal(await quest.inputValue(),'Слуги ночи');
  // A tap must still place the caret instead of restoring the old selection.
  const full='Лес '.repeat(49)+'река';
  await selectWord(quest,full);
  await jump('library');await jump('quests');
  await tabTo(page,quest,full);
  assert.ok(await quest.evaluate(e=>e.scrollLeft+e.clientWidth>=e.scrollWidth-2));
  await jump('library');await jump('quests');
  await quest.tap({position:{x:22,y:20}});await frame(page);
  assert.ok(await quest.evaluate(e=>e.selectionStart===e.selectionEnd&&e.selectionStart<196));
  await quest.fill('Слуги ночи');
  await quest.press('Enter');await card.waitFor({state:'detached'});
  await jump('library');await checkWord(library,'Луч огня');
  assert.equal(await library.evaluate(e=>document.activeElement===e),false);
  await tabTo(page,library,'Луч огня');await page.keyboard.insertText('света');
  assert.equal(await library.inputValue(),'Луч света');
  await library.press('Enter');
  assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>history.state)),/Слуги|Луч/);
  const after=await (await fetch(origin+'/api/workspace')).json();
  assert.equal(after.revision,before.revision);
  await magic();
  assert.equal(await book.inputValue(),'Луч света');
  await l('#session-menu-trigger').press('Enter');
  await l('#campaign-settings').press('Enter');
  await l('[data-select-character]:enabled').filter({hasText:'Лира'}).press('Enter');
  await l('.play-hero-name strong').filter({hasText:'Лира'}).first().waitFor();
  await roster();await waitList();
  assert.equal(await people.inputValue(),'');
  await magic();
  assert.equal(await book.inputValue(),'');
  assert.deepEqual(calls,['Страж']);
  await jump('quests');await card.waitFor();
  assert.equal(await quest.inputValue(),'');
  assert.equal(await status.inputValue(),'all');
  await jump('library');
  assert.equal(await library.inputValue(),'');
  assert.deepEqual(errors,[]);
  console.log(theme,width,height,returnWidth,returnHeight,'OK');
 }finally{
  gate.resolve();
  await page.close();
  if(game.server.listening)await game.stop();
 }
}

try{
 for(const profile of [['polar',744,1133,1512,982],['coal',320,568,568,320],['atlas',1180,820,820,1180],
  ['polar',1512,982,390,844],['coal',390,844,1512,982],['atlas',568,320,320,568]])await verify(...profile);
}finally{await browser.close()}
