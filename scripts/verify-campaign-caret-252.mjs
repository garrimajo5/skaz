import {execFileSync} from 'node:child_process';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
if(!process.argv[2])throw Error('Usage: node scripts/verify-campaign-caret-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--sibling] [--draft-compat|--escape|--retry|--offline-retry|--conflict|--quota]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

async function keyboard(page,offset){
 await page.evaluate(offset=>{
  const v=visualViewport;
  for(const [key,value] of Object.entries({height:215,offsetTop:offset})){
   if(offset===null)delete v[key];else Object.defineProperty(v,key,{configurable:true,value});
  }
  v.dispatchEvent(new Event(offset?'scroll':'resize'));
 },offset);
 await settle(page);
}

async function delayedHint(page,theme){
 const field=name=>page.locator('.campaign-form [name='+name+']');
 const name='Маяк Речной '+theme;
 await field('name').fill(name);
 await page.locator('#campaign-editor-submit').tap();
 await page.getByRole('button',{name:'К списку персонажей',exact:true}).tap();
 await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
 let release;
 const pending=new Promise(resolve=>release=resolve);
 await page.route('**/api/campaign-people?q=*',async route=>{
  await pending;await route.continue();
 });
 const description=field('description');
 const position=()=>description.evaluate(el=>el.getBoundingClientRect().top);
 let before;
 try{
  await page.setViewportSize({width:320,height:568});
  await field('name').fill(name);
  await field('name').press('Tab');
  await description.fill('Страж у ворот.\n'.repeat(12)+'Читает');
  await description.press('Shift+ArrowLeft');
  await keyboard(page,0);
  before=await position();
 }finally{release();}
 const hint=page.locator('#campaign-name-hint');
 await hint.waitFor();
 await settle(page);
 assert.ok(Math.abs(await position()-before)<=1,'duplicate hint moved the editor');
 assert.deepEqual(await description.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,185,186]);

 assert.match(await hint.textContent(),/Такое имя уже есть/);
 assert.equal(await page.locator('#campaign-editor-submit').isEnabled(),true);
 // Correcting the name removes the hint before native Tab scrolling finishes.
 await page.keyboard.press('Shift+Tab');
 await settle(page);
 assert.ok(await field('name').evaluate(el=>el===document.activeElement));
 await field('name').fill(name+' II');
 for(const id of ['field-description','field-relation','field-knowledge','field-kind','editor-submit','editor-cancel']){
  await page.keyboard.press('Tab');
  await settle(page);
  const control=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const bounds=document.querySelector('#dialog-content').getBoundingClientRect();
   return [el.id,box.top>=bounds.top-1&&box.bottom<=bounds.bottom+1];
  });
  assert.deepEqual(control,['campaign-'+id,true]);
 }
 assert.ok(await hint.isHidden());
 await keyboard(page,null);
 page.once('dialog',dialog=>dialog.accept());
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
}

async function focusedInDialog(control,label){
 const position=await control.evaluate(el=>{
  const box=el.getBoundingClientRect(),bounds=el.closest('#dialog-content').getBoundingClientRect();
  const v=visualViewport;
  return {focused:el.contains(document.activeElement),top:box.top-Math.max(v.offsetTop,bounds.top),
   bottom:Math.min(bounds.bottom,v.offsetTop+v.height)-box.bottom};
 });
 assert.ok(position.focused&&position.top>=-1&&position.bottom>=-1,label+' '+JSON.stringify(position));
}

async function openSibling(page,origin){
 // A window with an opener inherits sessionStorage before the client claims a tab ID.
 const opened=page.waitForEvent('popup');
 await page.evaluate(()=>{window.open('about:blank','_blank');});
 const other=await opened;
 other.setDefaultTimeout(7500);
 try{
  const tabId=p=>p.evaluate(()=>sessionStorage.getItem('skaz-tab-id'));
  const original=await tabId(page);
  assert.ok(original);
  assert.equal(await tabId(other),original);
  let writes=0;
  other.on('request',req=>{if(req.method()==='POST')writes++;});
  await other.goto(origin+'/#campaign');
  await other.locator('.campaign-sections button[data-target=people]').click();
  assert.ok(await tabId(other));
  assert.notEqual(await tabId(other),original);
  assert.equal(await other.locator('[data-campaign-action=recover-person]').count(),0);
  assert.equal(writes,0);
  return other;
 }catch(error){
  await other.close();
  throw error;
 }
}

async function checkSibling(page,origin){
 const other=await openSibling(page,origin);
 try{
  await other.getByRole('button',{name:'Добавить персонажа',exact:true}).click();
  for(const key of ['name','description']){
   assert.equal(await other.locator('.campaign-form [name='+key+']').inputValue(),'');
  }
 }finally{await other.close();}
 await page.bringToFront();
}

async function checkDrafts(page,other,edit,text,draft,updated){
 for(const tab of [other,page]){
  await tab.bringToFront();
  tab.once('dialog',d=>d.accept());
  await tab.keyboard.press('Escape');
  await tab.locator('#dialog').waitFor({state:'hidden'});
 }
 // Reopen only after both writes so a shared key would lose the first draft.
 for(const [tab,value] of [[other,updated],[page,draft]]){
  await tab.bringToFront();
  await edit(tab).click();
  assert.equal(await text(tab).inputValue(),value);
 }
 await other.bringToFront();
}

async function visibleMessageWhenItFits(action){
 const geometry=await action.evaluate(el=>{
  const message=document.querySelector('#campaign-editor-message');
  if(!message?.textContent)return null;
  const area=el.closest('#dialog-content').getBoundingClientRect();
  const top=message.getBoundingClientRect().top;
  return {space:area.height,needed:el.getBoundingClientRect().bottom-top+6,margin:top-area.top};
 });
 assert.ok(geometry,'expected a campaign warning');
 if(geometry.needed<=geometry.space)assert.ok(geometry.margin>=-1,JSON.stringify(geometry));
}

async function retryCard(page,theme,origin){
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const offline=process.argv.includes('--offline-retry');
 const before=await revision();
 await page.goto(origin+'/#campaign');
 await page.locator('.campaign-sections button[data-target=people]').tap();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
 const name='Летописец '+theme;
 const text='У ворот.\n'.repeat(12)+'Читает карту';
 const field=page.locator('.campaign-form [name=description]');
 await page.locator('.campaign-form [name=name]').fill(name);
 await field.fill(text);
 await page.locator('#campaign-field-knowledge').fill('Ищет тайный вход');
 const kind=page.getByRole('radiogroup',{name:'Вид сведения'});
 const known=kind.getByRole('radio',{name:'Известно'});
 const assumption=kind.getByRole('radio',{name:'Предположение'});
 assert.ok(await known.isChecked());
 const originalViewport=page.viewportSize();
 await page.setViewportSize({width:320,height:568});
 await settle(page);
 const knowledge=page.locator('#campaign-field-knowledge');
 // Reproduce a user reading the last field with only the first option exposed.
 await known.evaluate(el=>el.closest('label').scrollIntoView({block:'end',behavior:'instant'}));
 await settle(page);
 await knowledge.press('Tab');
 await settle(page);
 await focusedInDialog(kind,theme+' both choices before selecting');
 await page.keyboard.press('ArrowDown');
 await settle(page);
 await focusedInDialog(kind,theme+' both choices after selecting');
 await page.setViewportSize({width:320,height:185});
 await settle(page);
 await focusedInDialog(assumption.locator('..'),theme+' selected option on short screen');
 await page.setViewportSize({width:320,height:568});
 await settle(page);
 await focusedInDialog(kind,theme+' both choices after rotation');
 await page.setViewportSize(originalViewport);
 assert.ok(await assumption.isChecked());
 const commands=[];
 let firstStatus;
 await page.route('**/api/campaign-people',async route=>{
  commands.push(route.request().postDataJSON());
  if(commands.length!==1)return route.continue();
  if(offline)return route.abort('internetdisconnected');
  const response=await route.fetch();
  firstStatus=response.status();
  await response.dispose();
  await route.abort('connectionreset');
 });
 const submit=page.locator('#campaign-editor-submit');
 await submit.press('Enter');
 await page.getByRole('button',{name:'Повторить тот же запрос',exact:true}).waitFor();
 if(process.argv.includes('--sibling'))await checkSibling(page,origin);
 if(offline){
  assert.equal(await revision(),before);
  page.once('dialog',d=>d.accept());
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await page.reload();
  await page.getByRole('button',{name:'Открыть запрос карточки',exact:true}).tap();
  await submit.waitFor();
  assert.equal(await field.inputValue(),text);
  for(let i=0;i<8&&!await submit.evaluate(el=>el===document.activeElement);i++){
   await page.keyboard.press('Tab');
   await settle(page);
   assert.ok(await page.locator('#dialog').evaluate(el=>el.contains(document.activeElement)));
  }
  assert.ok(await submit.evaluate(el=>el===document.activeElement));
 }else{
  assert.equal(firstStatus,200);
  assert.equal(await revision(),before+1);
 }
 for(const [width,height] of [[320,568],[820,1180],[1180,820],[390,844]]){
  await page.setViewportSize({width,height});
  await settle(page);
  await keyboard(page,0);
  assert.equal(await field.inputValue(),text);
  assert.ok(await field.isDisabled());
  assert.ok(await assumption.isChecked());
  assert.ok(await kind.evaluate(group=>[...group.querySelectorAll('label span')].every(span=>
   span.scrollWidth<=span.clientWidth&&span.getBoundingClientRect().right<=group.getBoundingClientRect().right+1)));
  await focusedInDialog(submit,theme+' retry '+width);
  await keyboard(page,null);
  await focusedInDialog(submit,theme+' after keyboard '+width);
  await visibleMessageWhenItFits(submit);
 }
 await page.keyboard.press('Enter');
 await page.getByRole('button',{name:'Изменить карточку',exact:true}).waitFor();
 assert.equal(commands.length,2);
 assert.deepEqual(commands[0],commands[1]);
 assert.equal(await revision(),before+1);
 await page.getByRole('button',{name:'К списку персонажей',exact:true}).tap();
 const card=page.getByRole('button',{name:'Открыть карточку '+name,exact:true});
 await card.waitFor();
 assert.equal(await card.count(),1);
 await card.tap();
 await page.getByText('Ищет тайный вход',{exact:true}).waitFor({timeout:3000});
 await page.getByRole('button',{name:'Подтвердить как факт',exact:true}).waitFor({timeout:3000});
 await page.getByRole('button',{name:'Изменить карточку',exact:true}).tap();
 assert.equal(await field.inputValue(),text);
 console.log(theme,offline?'offline':'lost 200','exact retry, one revision and one card');
}

async function conflictCard(page,theme,origin){
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 const name='Страж '+theme;
 const people=p=>p.locator('.campaign-sections button[data-target=people]');
 const save=p=>p.locator('#campaign-editor-submit');
 const text=p=>p.locator('.campaign-form [name=description]');
 const edit=p=>p.getByRole('button',{name:'Изменить карточку',exact:true});
 await page.goto(origin+'/#campaign');
 await people(page).tap();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
 await page.locator('.campaign-form [name=name]').fill(name);
 await save(page).tap();
 await edit(page).tap();
 const draft='Текст из первой вкладки';
 const updated='Другая запись';
 await text(page).fill(draft);
 const sibling=process.argv.includes('--sibling');
 const other=sibling?await openSibling(page,origin):await page.context().browser().newPage();
 try{
  if(!sibling){
   other.setDefaultTimeout(7500);
   await other.goto(origin+'/#campaign');
   await people(other).click();
  }
  await other.getByRole('button',{name:'Открыть карточку '+name,exact:true}).click();
  await edit(other).click();
  assert.equal(await text(other).inputValue(),'');
  await text(other).fill(updated);
  if(sibling)await checkDrafts(page,other,edit,text,draft,updated);
  await save(other).click();
  await other.locator('#dialog').waitFor({state:'hidden',timeout:7500});
 }finally{await other.close();}
 await page.bringToFront();
 assert.equal(await revision(),before+2);
 await page.setViewportSize({width:320,height:568});
 const reply=page.waitForResponse('**/api/campaign-people');
 await save(page).press('Enter');
 assert.equal((await reply).status(),409);
 const compare=page.locator('#campaign-reconcile');
 await compare.waitFor();
 await settle(page);
 assert.equal(await text(page).inputValue(),draft);
 assert.ok(await save(page).isDisabled());
 await focusedInDialog(compare,theme+' compare');
 await visibleMessageWhenItFits(compare);
 await page.keyboard.press('Enter');
 const title=page.locator('#campaign-compare-title');
 await title.waitFor();
 await settle(page);
 assert.equal(await text(page).inputValue(),draft);
 assert.ok((await page.locator('#campaign-compare').textContent()).includes(updated));
 assert.equal(await revision(),before+2);
 for(const [width,height] of [[320,568],[568,320],[820,1180],[1180,820],[390,844]]){
  await page.setViewportSize({width,height});await settle(page);
  await keyboard(page,0);
  await focusedInDialog(title,theme+' server snapshot '+width);
  await keyboard(page,null);
 }
 await page.keyboard.press('Tab');
 await settle(page);
 await focusedInDialog(save(page),theme+' save');
 await page.keyboard.press('Enter');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await edit(page).tap();
 assert.equal(await text(page).inputValue(),draft);
 assert.equal(await revision(),before+3);
 console.log(theme,'conflict, comparison and explicit save OK');
}

async function draftCompatibility(browser,theme,origin){
 // Exercise the real pre-radio editor. All data and API calls stay on the synthetic fixture.
 const old='55d22c54e46696f62ed55cc57309d06fdf313482';
 const assets=new Map(['app.js','campaign-people.js','campaign-people.css','campaign-people-model.js'].map(file=>
  ['/'+file,execFileSync('git',['show',old+':client/'+file],{cwd:new URL('../',import.meta.url),maxBuffer:4*1024*1024})]));
 for(const width of [320,1512])for(const rollback of [false,true]){
  const context=await browser.newContext({viewport:{width,height:width===320?568:982},hasTouch:true});
  try{
   await context.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   const p=await context.newPage();
   p.setDefaultTimeout(7500);
   let previous=!rollback,posts=0;
   p.on('request',req=>{if(req.method()==='POST')posts++;});
   const delivered=new Set();
   await p.route(url=>url.origin===origin&&assets.has(url.pathname),route=>{
    const file=new URL(route.request().url()).pathname;
    if(!previous)return route.continue();
    delivered.add(file);
    return route.fulfill({body:assets.get(file),contentType:file.endsWith('.css')?'text/css':'application/javascript'});
   });
   async function open(){
    await p.locator('#sync-status[data-status=ready]').waitFor();
    assert.equal(await p.locator('body').getAttribute('data-theme'),theme);
    if(width===320){
     await p.locator('.bottomnav [data-page=campaign]').tap();
     await p.locator('.campaign-sections [data-target=people]').tap();
    }else await p.locator('.sidebar [data-campaign-people-shortcut]').tap();
    await p.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
    await p.locator('#campaign-field-knowledge').waitFor();
    if(previous)assert.equal(delivered.size,assets.size);
   }
   await p.goto(origin+'/#play');
   await open();
   const text='Догадка '+theme+' '+width+' '+(rollback?'откат':'обновление');
   const field=p.locator('#campaign-field-knowledge');
   const select=p.locator('select[name=kind]');
   const radio=p.getByRole('radio',{name:'Предположение'});
   await field.fill(text);
   if(previous)await select.selectOption('assumption');
   else await radio.check();
   p.once('dialog',d=>d.accept());
   await p.keyboard.press('Escape');
   await p.locator('#dialog').waitFor({state:'hidden'});
   previous=!previous;
   await p.reload();
   await open();
   assert.equal(await field.inputValue(),text);
   if(previous)assert.equal(await select.inputValue(),'assumption');
   else assert.ok(await radio.isChecked());
   assert.equal(posts,0);
   console.log(theme,width,rollback?'rollback':'upgrade','draft kind and text OK');
  }finally{await context.close();}
 }
}

async function checkDraftStatus(page,theme,origin){
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 await page.setViewportSize({width:320,height:568});
 await page.goto(origin+'/#campaign');
 await page.locator('.campaign-sections button[data-target=people]').tap();
 const add=page.getByRole('button',{name:'Добавить персонажа',exact:true});
 await add.tap();
 const field=page.locator('#campaign-field-knowledge');
 const warning=page.locator('#campaign-details-draft-status');
 const note=page.locator('#campaign-details-form .campaign-save-note');
 // Fail only the first campaign details draft in this disposable page.
 await page.evaluate(()=>{
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(String(value).includes('"entityKind":"campaign-details"')){
    Storage.prototype.setItem=original;
    throw new DOMException('Full','QuotaExceededError');
   }
   return original.call(this,key,value);
  };
 });
 await field.tap();
 await field.fill('Проводник');
 assert.match(await warning.textContent(),/Черновик не сохранён/);
 assert.match(await note.textContent(),/Скопируй/);
 await settle(page);
 const visible=await warning.evaluate(el=>{
  const r=el.getBoundingClientRect(),f=document.activeElement.getBoundingClientRect();
  const d=el.closest('dialog').getBoundingClientRect();
  return document.activeElement.id==='campaign-field-knowledge'&&r.top>=d.top-1&&
   r.bottom<=f.top+1&&f.bottom<=d.bottom+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 });
 assert.ok(visible,theme+' quota notice and active field');
 assert.equal(await field.inputValue(),'Проводник');
 await field.press('End');
 await field.press('1');
 assert.equal(await warning.textContent(),'');
 assert.match(await note.textContent(),/Черновик сохранён/);
 page.once('dialog',d=>d.accept());
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await add.tap();
 assert.match(await warning.textContent(),/Восстановлен черновик/);
 assert.equal(await note.textContent(),'');
 assert.equal(await field.inputValue(),'Проводник1');
 assert.equal(await revision(),before);
 console.log(theme,'quota, recovery and local draft without server write OK');
}

async function repeatEscape(page,theme){
 await page.setViewportSize({width:1512,height:982});
 let posts=0;page.on('request',req=>{if(req.method()==='POST')posts++});
 await page.goto('http://127.0.0.1:4337/#play');
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 await nav.locator('[data-campaign-people-shortcut]').tap();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 const trigger=page.getByRole('button',{name:'Добавить персонажа',exact:true});
 await trigger.tap();
 const field=page.locator('.campaign-form [name=description]');
 const value='Вымышленная запись.\n'.repeat(10)+'Конец';
 await field.fill(value);await field.press('Shift+ArrowLeft');await settle(page);
 for(const [width,height] of [[820,1180],[1180,820],[320,568]]){
  await page.setViewportSize({width,height});await settle(page);
  await keyboard(page,0);
  const question=page.waitForEvent('dialog');
  const escape=page.keyboard.press('Escape');
  const confirm=await question;
  await confirm.dismiss();
  assert.equal(confirm.type(),'confirm');
  await escape;await settle(page);
  assert.ok(await page.locator('#dialog').evaluate(el=>el.open));
  assert.deepEqual(await field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e===document.activeElement]),[value,value.length-1,value.length,true]);
  await keyboard(page,null);
 }
 const question=page.waitForEvent('dialog');
 const escape=page.keyboard.press('Escape');
 const confirm=await question;
 assert.equal(confirm.type(),'confirm');
 await confirm.accept();
 await escape;
 await page.locator('#dialog').waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(e=>e===document.activeElement));
 assert.equal(await nav.locator('[aria-current=page] [data-ui-icon]').getAttribute('data-ui-icon'),'campaign');
 await trigger.press('Enter');
 assert.equal(await field.inputValue(),value);
 assert.equal(posts,0);
 // A disabled submit control can leave the document body as the keyboard target.
 await page.locator('.campaign-form [name=name]').fill('Гонец '+theme);
 const endpoint='**/api/campaign-people';
 let release,questions=0;
 const pending=new Promise(resolve=>release=resolve);
 page.on('dialog',async dialog=>{questions++;await dialog.dismiss();});
 await page.route(endpoint,async route=>{await pending;await route.continue();});
 const request=page.waitForRequest(endpoint);
 const response=page.waitForResponse(endpoint);
 try{
  await page.locator('#campaign-editor-submit').tap();
  await request;
  for(let i=0;i<4;i++){
   await page.keyboard.press('Escape');
   await settle(page);
   assert.ok(await page.locator('#dialog').evaluate(el=>el.open));
  }
  assert.equal(questions,0);
 }finally{release();}
 assert.equal((await response).status(),200);
 await page.getByRole('button',{name:'Изменить карточку',exact:true}).tap();
 assert.equal(await field.inputValue(),value);
 assert.equal(posts,1);
 console.log(theme,'draft restored without POST, four pending Escapes, one save OK');
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const origin='http://127.0.0.1:4337';
 const browser=await chromium.launch({
  ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
  args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
 });
 try{
  for(const theme of ['polar','coal','atlas']){
   if(process.argv.includes('--draft-compat')){
    await draftCompatibility(browser,theme,origin);
    continue;
   }
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
   await context.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   const page=await context.newPage();
   page.setDefaultTimeout(7500);
   if(process.argv.includes('--quota')){
    await checkDraftStatus(page,theme,origin);
    await context.close();
    continue;
   }
   if(process.argv.includes('--conflict')){
    await conflictCard(page,theme,origin);
    await context.close();
    continue;
   }
   if(process.argv.includes('--retry')||process.argv.includes('--offline-retry')){
    await retryCard(page,theme,origin);
    await context.close();
    continue;
   }
   if(process.argv.includes('--escape')){
    await repeatEscape(page,theme);
    await context.close();
    continue;
   }
   await page.goto(origin+'/#campaign');
   await page.locator('.campaign-sections button[data-target=people]').tap();
   await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
   assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
   for(const name of ['description','relation','knowledge']){
    const field=page.locator('.campaign-form [name='+name+']');
    for(const mode of ['end','middle','manual']){
     const prefix='Страж у ворот.\n'.repeat(12)+'Читает';
     const value=prefix+(mode==='middle'?'\nПродолжение'.repeat(12):'');
     await field.fill(value);
     await field.press('Control+End');
     if(mode==='middle'){
      await field.press('Control+Home');
      for(let i=0;i<12;i++)await field.press('Control+ArrowDown');
      await field.press('End');
     }
     await field.press('Shift+ArrowLeft');
     if(mode==='manual')await field.evaluate(el=>el.scrollTop=0);
     await settle(page);
     for(const [width,height] of [[390,844],[320,568],[568,320],[820,1180],[1180,820],[390,844]]){
      await page.setViewportSize({width,height});await settle(page);
      for(const offset of [0,(height-215)/2,null]){
       await keyboard(page,offset);
       const result=await field.evaluate(el=>{
        const r=el.getBoundingClientRect(),v=visualViewport;
        // A native textarea containing only the prefix gives the last line's bottom.
        const probe=el.cloneNode(false);
        probe.removeAttribute('name');probe.removeAttribute('id');
        probe.style.cssText='position:fixed;visibility:hidden;min-height:0;height:0;padding-block:0;width:'+r.width+'px';
        probe.value=el.value.slice(0,el.selectionEnd);
        el.after(probe);
        const style=getComputedStyle(el);
        const bottom=probe.scrollHeight+parseFloat(style.paddingTop)-el.scrollTop;
        const caption=el.labels[0].getBoundingClientRect();
        const dialog=el.closest('dialog'),content=el.closest('#dialog-content').getBoundingClientRect();
        const start=dialog.getBoundingClientRect().top+dialog.clientTop;
        const top=Math.max(start,content.top,v.offsetTop);
        const end=Math.min(start+dialog.clientHeight,content.bottom,v.offsetTop+v.height);
        const clearance=Math.max(0,parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset));
        probe.remove();
        return {
         visible:r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1,
         captionFits:r.bottom-caption.top+2*clearance<=end-top,
         captionVisible:caption.top>=top-1&&r.bottom<=end+1,
         focus:document.activeElement===el,range:[el.selectionStart,el.selectionEnd,el.selectionDirection],
         scroll:el.scrollTop,bottom,line:parseFloat(style.lineHeight),height:el.clientHeight,
        };
       });
       const label=JSON.stringify({theme,name,mode,width,offset,result});
       assert.ok(result.visible&&result.focus,label);
       if(result.captionFits)assert.ok(result.captionVisible,label);
       assert.deepEqual(result.range,[prefix.length-1,prefix.length,'backward'],label);
       if(mode==='manual')assert.equal(result.scroll,0,label);
       // The native editor can clip a few pixels of line leading at the bottom.
       else assert.ok(result.bottom>=result.line-1&&result.bottom<=result.height+result.line/4,label);
      }
     }
     assert.equal(await field.inputValue(),value);
    }
   }
   await delayedHint(page,theme);
   console.log(browser.version(),theme,'3 fields × 3 selections × 6 sizes × 3 viewport states + delayed hint + Tab OK');
   await context.close();
  }
 }finally{await browser.close();}
}finally{await fixture.stop();}
