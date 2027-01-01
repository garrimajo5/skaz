import {resizeVisibleArea} from './summon-viewport-252.mjs';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createAdvancementFieldFixture} from './field-fixture.mjs';
import {reviewedFeatReferences} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {randomUUID} from 'node:crypto';

const [pkg,out,mode,...extra]=process.argv.slice(2);
if(!pkg||!out||extra.length||mode&&!['--history','--large-type'].includes(mode))throw Error('Usage: node scripts/verify-class-footer-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type|--history]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const insetsOnly=process.env.SKAZ_QA_LEVEL_INSETS==='1';
if(mode==='--history'){
 for(const size of [0,24])await run('history',size);
}else if(insetsOnly){
 for(const size of [0,16,24]){
  await run('single',size);
  await run('advance',size);
 }
}else{
 await run('reconcile');
 await run('advance');
}

async function verifyWideLevelSteps(page,level,host,frame,size){
 const dialog=page.locator('#dialog');
 const row=host.locator('.advancement-wizard-nav');
 const next=row.locator('button').last();
 const steps=host.locator('.advancement-steps li');
 await page.setViewportSize({width:1512,height:982});await frame();
 await level.press('Enter');await row.waitFor();await frame();
 let start;
 for(let i=0;i<5;i++){
  if(i===3)await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
  await frame();
  assert.equal(await steps.count(),5);
  assert.equal(await steps.nth(i).getAttribute('aria-current'),'step');
  const data=await row.evaluate(el=>{
   const rect=node=>node.getBoundingClientRect();
   const content=el.closest('#dialog-content');
   const steps=content.querySelector('.advancement-steps');
   const stage=[...steps.querySelectorAll('li')];
   const button=rect(el.lastElementChild);
   const count=rect(el.children[1]);
   return {x:button.x,y:button.y,right:button.right,width:button.width,
    delta:count.x+count.width/2-rect(el).x-rect(el).width/2,
    top:rect(stage[0]).top,widths:stage.map(item=>rect(item).width),
    overflow:Math.max(...[content,steps,el,...stage,...el.children].map(node=>node.scrollWidth-node.clientWidth))};
  });
  assert.ok(data.overflow<=1&&Math.abs(data.delta)<=1&&data.width>=139,JSON.stringify({size,i,data}));
  start??=data;
  if(!size){
   assert.ok(Math.max(...data.widths)-Math.min(...data.widths)<=1);
   for(const key of ['top','y','right'])assert.ok(Math.abs(start[key]-data[key])<=1,JSON.stringify({i,key,start,data}));
   if(i<3)assert.ok(Math.abs(start.x-data.x)<=1);
  }
  if(i<4){
   await next.press('Enter');
   await host.locator('.advancement-steps li[aria-current="step"]:nth-child('+(i+2)+')').waitFor();
  }
 }
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await frame();
}

async function classLayout(dialog,nav,profile){
 const rows=await dialog.locator('.advancement-class-card strong').evaluateAll(names=>names.map(name=>{
  const range=document.createRange();
  range.selectNodeContents(name);
  const card=name.closest('.advancement-class-card');
  return {title:name.textContent,lines:range.getClientRects().length,overflow:card.scrollWidth-card.clientWidth};
 }));
 assert.equal(rows.length,13);
 for(const row of rows)assert.ok(row.lines===1&&row.overflow<=1,JSON.stringify({profile,row}));
 const box=await dialog.locator('#dialog-content').boundingBox();
 const close=await dialog.locator('.dialog-close').boundingBox();
 assert.ok(box.y>=close.y+close.height,'close must clear the class list');
 assert.ok(await nav.evaluate(n=>n.getBoundingClientRect().bottom<=n.closest('dialog').getBoundingClientRect().bottom),'navigation inside dialog');
}

// Rotate an already selected class across both layout thresholds without reopening the wizard.
async function verifyClassBreakpoints(page,level,nav,frame){
 const dialog=page.locator('#dialog');
 const selected=dialog.getByRole('radio',{checked:true});
 const session=await page.context().newCDPSession(page);
 try{
  for(const right of [0,44]){
   await page.setViewportSize({width:419,height:480});
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{right}});
   await frame();await level.press('Enter');await nav.waitFor();await selected.focus();await frame();
   const expected=await selected.inputValue();
   for(const [width,height] of [[419,480],[420,480],[420,479],[419,479],[320,479],[320,480],[419,480]]){
    await page.setViewportSize({width,height});await frame();await frame();
    const result=await selected.evaluate(input=>{
     const title=input.nextElementSibling.querySelector('strong');
     const r=title.getBoundingClientRect(),content=input.closest('#dialog-content');
     const bar=content.querySelector('[data-advancement-class-navigation]').getBoundingClientRect();
     return {
      choice:input.value,focused:document.activeElement===input,
      visible:r.top>=content.getBoundingClientRect().top-1&&r.bottom<=bar.top+1&&
       title.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),
      overflow:content.scrollWidth-content.clientWidth
     };
    });
    const details=JSON.stringify({width,height,right,result});
    assert.equal(result.choice,expected,details);
    assert.ok(result.focused&&result.visible&&result.overflow<=1,details);
   }
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await frame();
  }
 }finally{
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
  await session.detach();
 }
}


async function verifyClassExitNavigation(page,level,nav,frame,hit,colorScheme){
 await page.emulateMedia({forcedColors:'active',colorScheme});
 assert.ok(await page.evaluate(()=>matchMedia('(forced-colors:active)').matches));
 const rail=page.locator('.sidebar nav:visible,.bottomnav:visible');
 const selected=page.locator('#class-advancement-host').getByRole('radio',{checked:true});
 const checkTab=async (route,icon,focused=true)=>{
  await page.locator('body[data-page='+route+']').waitFor();
  await frame();
  const current=rail.locator('[aria-current=page]:visible');
  assert.equal(await current.count(),1);
  assert.equal(await current.getAttribute('data-page'),route);
  assert.equal(await current.locator('[data-ui-icon]').getAttribute('data-ui-icon'),icon);
  assert.ok(await current.evaluate(hit));
  assert.ok(await current.evaluate(e=>getComputedStyle(e).textDecorationLine.includes('underline')));
  if(focused)assert.ok(await current.evaluate(e=>e===document.activeElement));
 };
 for(const [w,h,width,height] of [[1512,982,390,844],[820,1180,1180,820],[1180,820,820,1180],[320,568,568,320],[390,844,1512,982]]){
  await page.setViewportSize({width:w,height:h});await frame();
  await level.press('Enter');await nav.waitFor();await selected.focus();
  await page.keyboard.press('ArrowDown');await frame();
  const choice=await selected.inputValue();
  await page.setViewportSize({width,height});await frame();await frame();
  assert.equal(await selected.inputValue(),choice);
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});await frame();
  assert.ok(await level.evaluate(hit));
  assert.ok(await level.evaluate(e=>document.activeElement===e));
  await checkTab('hero','helmet',false);
  await rail.locator('button[data-page=spells]').press('Enter');
  await checkTab('spells','magic');
  await rail.locator('button[data-page=hero]').tap();
  await checkTab('hero','helmet');
 }
}


async function verifyLevelInsets(page,level,nav,frame){
 const dialog=page.locator('#dialog');
 const session=await page.context().newCDPSession(page);
 const selected=dialog.getByRole('radio',{checked:true});
 const controls=[dialog.locator('.dialog-close'),nav.getByRole('button',{name:/Далее/}),selected];
 async function visible(control,insets,expectFocus=true){
  const state=await control.evaluate(el=>{
   // Class radios are visually hidden. Their sibling is the interactive card.
   const target=el.type==='radio'?el.nextElementSibling:el;
   const b=target.getBoundingClientRect();
   const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
   return {id:el.id||el.className,width:innerWidth,height:innerHeight,
    left:b.left,right:innerWidth-b.right,top:b.top,bottom:innerHeight-b.bottom,
    active:document.activeElement===el,hit:target.contains(hit)};
  });
  assert.ok((!expectFocus||state.active)&&state.hit&&Object.entries(insets).every(([edge,n])=>state[edge]>=n-1),
   JSON.stringify({insets,state}));
 }
 await page.evaluate(()=>document.fonts.ready);
 for(const [w,h] of [[320,568],[360,740],[390,844],[419,800],[744,1133],[820,1180],[1000,568],[1512,982]]){
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   const insets={left,right,top,bottom};
   await page.setViewportSize({width:w,height:h});
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await frame();
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await frame();
   await level.press('Enter');await nav.waitFor();
   for(const [width,height] of [[w,h],[h,w]]){
    await page.setViewportSize({width,height});
    await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await frame();
    if(width<=419&&height>=480)await classLayout(dialog,nav,{width,height,insets});
    for(const control of controls){
     await control.focus();await frame();
     await visible(control,insets);
    }
   }
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await frame();
   await visible(level,insets);
  }
 }
 // A simulated keyboard can pan an already inset viewport without resizing it.
 await page.setViewportSize({width:390,height:844});
 await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:0,right:44,top:0,bottom:20}});await frame();
 await level.press('Enter');await nav.waitFor();
 await nav.getByRole('button',{name:/Далее/}).press('Enter');
 const host=page.locator('#class-advancement-host');
 await host.getByRole('heading',{name:'Хиты и умения'}).waitFor();
 await host.locator('select').filter({has:page.locator('option[value="roll"]')}).selectOption('roll');
 const roll=host.getByRole('spinbutton',{name:'Результат броска'});
 await roll.fill('6');
 for(const [width,height,k] of [[320,568,260],[390,844,320],[568,320,154],[844,390,168],[744,1133,570],[1133,744,330],[820,1180,580],[1180,820,374]]){
  await page.setViewportSize({width,height});await frame();
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top,bottom}});await frame();
   for(const offset of [0,42]){
    await resizeVisibleArea(page,k,offset,offset?'scroll':'resize');await frame();
    const bounds={left,right,top:Math.max(offset,top),bottom:height-offset-k};
    await visible(roll,bounds);
    await visible(dialog.locator('.dialog-close'),bounds,false);
    assert.equal(await roll.inputValue(),'6');
   }
   await resizeVisibleArea(page,null,null);await frame();
  }
 }
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}

async function run(path,size=mode?24:0){
const source=createAdvancementFieldFixture(path==='single'?'fighter':'multiclass');
const file=source.exportActive(15);
source.close();
const store=openStore(':memory:',{featWrites:true,campaignPeople:true,coinWalletWrites:true,multiclassRead:true,multiclassWrites:true,classAdvancement:true});
const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
store.importActive(command({destination:'new-campaign',file}));
store.catalog.installBundled({version:store.catalog.previewBundled().version});
store.catalog.importEntries({schemaVersion:1,entries:reviewedFeatReferences()},{apply:true,withBundledLinks:true});
store.saveCharacterBiography(command({characterId:store.read().context.characterId,field:'backstory',value:'Путь к вымышленному маяку.\n'.repeat(50)}));
const userId='qa-level-owner';
store.access.apply({action:'bootstrap-owner',userId,displayName:'Вымышленный тестер',campaignId:store.read().context.campaignId,characterId:store.read().context.characterId});
// Disposable owner and confirmed rows, as in the storage tests. No real account or persistent data.
const view=store.forUser(userId,'qa-class-footer',{write:true});
if(path!=='single')view.confirmMulticlass({
 mutationId:randomUUID(),expectedRevision:view.read().revision,characterId:view.read().context.characterId,
 version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:'artificer',
});
const revision=view.read().revision;
const sessions={authenticate:()=>userId,check:()=>userId,login:()=>{throw Error('No login on synthetic fixture')},logout:()=>{}};
const server=createApp(store,{classAdvancement:true,individualWrites:true,publicOrigin:'https://fixture.invalid',sessions});
const nativeBars=insetsOnly||process.env.SKAZ_QA_NATIVE_SCROLLBARS==='1';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_CHROMIUM?{executablePath:process.env.SKAZ_QA_CHROMIUM}:{channel:'msedge'}),
 args:size?['--blink-settings=minimumFontSize='+size]:[],
 ignoreDefaultArgs:nativeBars?['--hide-scrollbars']:false,
});
try{
 mkdirSync(out,{recursive:true});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const context=await browser.newContext({hasTouch:true});
 const page=await context.newPage();
 page.setDefaultTimeout(6000);
 if(insetsOnly)await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),size===24?'coal':size===16?'atlas':'polar');
 await page.goto('http://127.0.0.1:4337/#hero');
 const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const level=page.locator('.hero-toolbar #advance-class');
 const host=page.locator('#class-advancement-host');
 const choices=host.getByRole('radio');
 const nav=host.locator('[data-advancement-class-navigation]');
 const manual=host.getByRole('button',{name:'Изменить уровни вручную'});
 const hit=el=>{
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 };
 await level.waitFor();
 if(insetsOnly)await verifyClassBreakpoints(page,level,nav,frame);
 if(path==='single'){
  await page.setViewportSize({width:320,height:568});await frame();
  await level.press('Enter');await nav.waitFor();await frame();
  const dialog=page.locator('#dialog');
  assert.equal(await dialog.getAttribute('data-class-advancement'),'single');
  await classLayout(dialog,nav,{size,path});
  const target=host.locator('.advancement-class-card').filter({hasText:'Изобретатель'});
  await target.scrollIntoViewIfNeeded();await frame();
  assert.ok(await target.evaluate(hit));
  await page.screenshot({path:join(out,'single-'+size+'.png')});
  await target.tap();await frame();
  assert.equal(await host.getByRole('radio',{checked:true}).inputValue(),'enter:artificer');
  const next=nav.getByRole('button',{name:/Далее/});
  assert.ok(await next.evaluate(hit));
  await next.tap();
  await dialog.getByText('Сверка классов персонажа',{exact:true}).waitFor();await frame();
  assert.equal(await dialog.getAttribute('data-class-advancement'),'multiclass');
  assert.match(await dialog.innerText(),/Новый класс — Изобретатель/);
  assert.equal(await nav.count(),0);
  assert.equal(await dialog.locator('#dialog-content').evaluate(el=>el.scrollWidth-el.clientWidth),0);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  await verifyClassExitNavigation(page,level,nav,frame,hit,'dark');
  assert.equal(view.read().revision,revision);
  console.log(size,'single class to multiclass reconciliation OK');
  return;
 }
 if(insetsOnly){
  await page.evaluate(()=>document.fonts.ready);
  await verifyWideLevelSteps(page,level,host,frame,size);
  await verifyLevelInsets(page,level,nav,frame);
  await verifyClassExitNavigation(page,level,nav,frame,hit,'light');
  assert.equal(view.read().revision,revision);
  console.log(size,'level dialog edges and focus return OK');
  return;
 }
 // Both paths write to different in-memory copies of the same fictional sheet.
 async function loseFirstReply(endpoint){
  const attempts=[];
  await context.route('http://127.0.0.1:4337/api/**',async route=>{
   const request=route.request(),headers=request.headers();
   if(request.method()!=='POST'||headers.origin!=='http://127.0.0.1:4337')return route.continue();
   const response=await route.fetch({headers:{...headers,origin:'https://fixture.invalid'},maxRedirects:0});
   if(request.url().endsWith('/'+endpoint)){
    attempts.push({body:request.postData(),status:response.status()});
    if(attempts.length===1)return route.abort('failed');
   }
   await route.fulfill({response});
  });
  return attempts;
 }
 if(path==='history'){
  const raises=await loseFirstReply('class-advancement/multiclass-raise');
  // Give the sheet a real previous entry. The application replaces ordinary
  // sidebar visits rather than adding an entry on every tap.
  await page.goto('http://127.0.0.1:4337/#spells');
  await page.locator('body[data-page=spells]').waitFor();
  await page.goto('http://127.0.0.1:4337/#hero');
  await level.waitFor();
  await page.goto('http://127.0.0.1:4337/#inventory');
  await page.locator('body[data-page=inventory]').waitFor();
  await page.goBack();await level.waitFor();
  const length=await page.evaluate(()=>history.length);
  await page.setViewportSize({width:820,height:1180});
  await level.press('Enter');await nav.waitFor();
  for(const name of ['Хиты и умения','Заклинания','Характеристики и черты']){
   await host.getByRole('button',{name:/^Далее/}).press('Enter');
   await host.getByRole('heading',{name,exact:true}).waitFor();
  }
  await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
  await host.getByRole('button',{name:'Проверить повышение'}).click();
  await host.getByRole('button',{name:'Подтвердить повышение'}).click();
  const retry=host.getByRole('button',{name:'Повторить сохранение'});
  await retry.waitFor();await frame();
  assert.equal(raises.length,1);
  assert.equal(raises[0].status,200);
  assert.equal(view.read().revision,revision+1);
  const prompt=page.getByRole('alertdialog');
  for(const direction of ['goBack','goForward']){
   await page[direction]();
   await prompt.waitFor();
   await page.setViewportSize(direction==='goBack'?{width:1180,height:820}:{width:820,height:1180});await frame();
   const stay=prompt.getByRole('button',{name:'Остаться'});
   assert.ok(await stay.evaluate(hit));
   await stay.press('Enter');await page.waitForURL('**/#hero');await frame();
   assert.equal(await page.evaluate(()=>history.length),length);
   assert.ok(await retry.evaluate(el=>document.activeElement===el));
   assert.ok(await retry.evaluate(hit));
   assert.equal(raises.length,1);
  }
  await retry.tap();await host.waitFor({state:'hidden'});await frame();
  assert.equal(raises.length,2);
  assert.deepEqual(raises[1],raises[0]);
  assert.equal(view.read().revision,revision+1);
  assert.equal(view.read().characterSheet.level,10);
  await page.goBack();await page.locator('body[data-page=spells]').waitFor();
  await page.goForward();await level.waitFor();
  assert.equal(await page.evaluate(()=>history.length),length);
  assert.equal(await prompt.count(),0);
  assert.equal(raises.length,2);
  console.log(size,'history guard and exact level retry OK');
  return;
 }
 if(path==='reconcile'){
  const attempts=await loseFirstReply('multiclass-confirm');
  const start=view.read();
  const dialog=page.locator('#dialog');
  const rotate=async(width,height)=>{await page.setViewportSize({width,height});await frame();};
  const visibleFocus=async target=>{
   assert.ok(await target.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.activeElement===el&&r.top>=0&&r.bottom<=innerHeight;
   }),'focus stays in the viewport');
   assert.ok(await target.evaluate(hit),'focused control is not covered');
  };
  await rotate(320,568);
  await page.locator('#hero-jump-backstory').press('Enter');
  await page.locator('#sheet-edit').press('Enter');
  const field=page.locator('#hero-bio-input-backstory');
  const story='Встретить рассвет у маяка.';
  await field.fill(story);await frame();
  assert.ok(await level.evaluate(hit),'pinned level command above the last editor');
  await level.press('Enter');await nav.waitFor();
  await manual.press('Enter');
  await dialog.locator('#sheet-level').fill('10');
  const classes='Изобретатель 3 / Волшебник 7';
  await dialog.locator('#sheet-class').fill(classes);
  await dialog.getByRole('button',{name:'Проверить лист'}).click();
  await dialog.locator('#sheet-confirm').waitFor();
  assert.ok((await dialog.innerText()).includes(classes));
  await dialog.locator('#sheet-confirm').click();
  await dialog.waitFor({state:'hidden'});await frame();
  assert.equal(await level.innerText(),'Сверить уровни');
  await level.press('Enter');
  const confirm=dialog.getByRole('button',{name:'Подтвердить уровни'});
  await confirm.tap();await frame();
  const sum=dialog.getByText(/Сумма уровней: 9 из 10/);
  await visibleFocus(sum);
  await rotate(568,320);
  await visibleFocus(sum);
  await page.keyboard.press('Tab');
  const levels=dialog.locator('input[type=number]');
  assert.ok(await levels.first().evaluate(n=>n===document.activeElement));
  const wizard=levels.nth(1);
  await wizard.fill('0');await confirm.tap();await frame();
  await visibleFocus(wizard);
  await rotate(320,568);
  await visibleFocus(wizard);
  const error=dialog.locator('#'+await wizard.getAttribute('aria-describedby'));
  assert.match(await error.innerText(),/1 до 20/);
  assert.ok(await error.evaluate(hit));
  assert.equal(attempts.length,0);
  assert.equal(view.read().revision,revision+1);
  await wizard.fill('7');
  assert.equal(await wizard.getAttribute('aria-describedby'),null);
  await confirm.tap();
  const retry=dialog.getByRole('button',{name:'Повторить сохранение'});
  await retry.waitFor();await frame();
  assert.equal(attempts.length,1);
  assert.equal(attempts[0].status,200);
  assert.equal(view.read().revision,revision+2);
  await retry.tap();await nav.waitFor();
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0],attempts[1]);
  assert.match(await dialog.innerText(),/7\s*→\s*8/);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(await field.inputValue(),story);
  const end=view.read();
  assert.equal(end.revision,revision+2);
  assert.equal(end.characterSheet.level,10);
  assert.equal(end.multiclassClassLabel,classes);
  assert.equal(end.multiclassProfile.firstClassKey,start.multiclassProfile.firstClassKey);
  assert.deepEqual(end.state,start.state);
  assert.deepEqual(end.characterSheet.counters,start.characterSheet.counters);
  assert.deepEqual(end.spellbook,start.spellbook);
  await page.reload();await level.waitFor();
  assert.equal(await level.innerText(),'Повысить уровень');
  console.log('Manual level reconciliation, rotation and exact retry OK');
  return;
 }
 const original=page.viewportSize();
 // Keep the keyboard-opened menu above the hovered sidebar link. Neither
 // opening it nor returning to the logo should scroll the character sheet.
 const logo=page.locator('#session-menu-trigger');
 for(const [width,height] of [[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame();
  await page.locator('#hero-jump-backstory').press('Enter');await frame();
  const readingPosition=()=>page.evaluate(()=>[scrollY,document.querySelector('.profile-sections').scrollLeft]);
  const before=await readingPosition();
  assert.ok(before[0]>0);
  await page.locator('.sidebar nav [data-page="spells"]').hover();
  await logo.press('Enter');await frame();
  assert.deepEqual(await readingPosition(),before,'opening logo menu moved the sheet');
  const refresh=page.locator('#sync-check');
  await page.keyboard.press('Tab');await frame();
  assert.ok(await refresh.evaluate(n=>document.activeElement===n));
  assert.ok(await refresh.evaluate(hit),'sidebar link overlaps refresh');
  assert.ok(await refresh.evaluate(n=>{
   const r=n.getBoundingClientRect();
   return [.15,.5,.85].every(y=>n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height*y)));
  }),'hovered sidebar link covers part of refresh');
  await page.keyboard.press('Escape');await frame();
  assert.ok(await logo.evaluate(n=>document.activeElement===n));
  assert.deepEqual(await readingPosition(),before,'closing logo menu moved the sheet');
  assert.ok(await level.evaluate(hit));
 }
 // Leaving by Tab or Shift+Tab hides the overlay without taking focus
 // back from the destination. Test both the sidebar and compact navigation.
 const menu=page.locator('#session-menu');
 for(const [width,height] of [[1180,820],[390,844]]){
  await page.setViewportSize({width,height});await frame();
  await page.locator('#hero-jump-backstory').press('Enter');await frame();
  await page.locator('#sheet-edit').press('Enter');
  const story=page.locator('#hero-bio-input-backstory');
  const text='Встретить рассвет у маяка.';
  await story.fill(text);
  await logo.press('Enter');
  await page.locator('#sync-history-chip').press('Tab');await frame();
  assert.equal(await story.inputValue(),text);
  const next=page.locator(width===1180?'.sidebar nav [data-page="play"]':'#workspace-hero-link');
  assert.equal(await menu.evaluate(n=>n.open),false);
  assert.ok(await next.evaluate(n=>document.activeElement===n));
  assert.ok(await next.evaluate(hit),'next control hidden behind the logo menu');
  await page.keyboard.press('Shift+Tab');await frame();
  assert.ok(await logo.evaluate(n=>document.activeElement===n));
  await logo.press('Enter');
  await page.keyboard.press('Shift+Tab');await frame();
  assert.equal(await menu.evaluate(n=>n.open),false);
  const skip=page.locator('#skip-to-content');
  assert.ok(await skip.evaluate(n=>document.activeElement===n));
  assert.ok(await skip.evaluate(hit));
  assert.equal(await story.inputValue(),text);
  await page.locator('#sheet-cancel').press('Enter');
  await story.waitFor({state:'detached'});
 }
 await page.setViewportSize(original);await frame();
 // From Magic, opening the hero by name must leave keyboard focus on screen.
 for(const [width,height] of [[1180,820],[600,300],[600,320],[600,330],[700,240]]){
  await page.setViewportSize({width,height});
  await page.locator(':is(.bottomnav,.sidebar nav) [data-page="spells"]:visible').press('Enter');
  await page.locator('body[data-page=spells]').waitFor();
  await page.locator('#workspace-hero-link').press('Enter');
  await page.locator('body[data-page=hero]').waitFor();
  await frame();
  // At the boundary the scrollbar itself can push the heading above the viewport.
  const heading=page.locator('#main .play-heading h1');
  const clipped=await heading.evaluate(el=>el.getBoundingClientRect().top<0);
  if(width===1180)assert.equal(clipped,false);
  if(height<=300)assert.equal(clipped,true);
  const destination=clipped?page.locator('#hero-jump-stats'):heading;
  assert.ok(await destination.evaluate(el=>el===document.activeElement));
  assert.ok(await destination.evaluate(hit));
  const initial=page.locator('.play-hero-band .play-hero-initial');
  assert.equal(await initial.isVisible(),height>=600);
  if(height<600){
   const crest=await page.locator('#session-menu-trigger').boundingBox();
   const name=await page.locator('#workspace-hero-link').boundingBox();
   assert.ok(name.x>=crest.x+crest.width,'hero name clears fixed crest');
  }
  const offset=await page.evaluate(()=>scrollY);
  await page.keyboard.press('Tab');
  await frame();
  const next=page.locator(clipped?'#hero-jump-alignment':'#workspace-hero-link');
  assert.ok(await next.evaluate(el=>el===document.activeElement));
  assert.ok(await next.evaluate(hit));
  assert.equal(await page.evaluate(()=>scrollY),offset,'Tab should not move the open sheet');
 }
 if(nativeBars){
  const rail=page.locator('.hero-toolbar .profile-sections');
  for(const [width,height] of [[390,844],[820,1180],[1180,820]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await rail.evaluate(el=>el.scrollLeft=0);
   await frame();
   const {left,right,y,top,bar}=await rail.evaluate(el=>{
    const r=el.getBoundingClientRect(),bar=el.offsetHeight-el.clientHeight;
    return {left:r.left,right:r.right,y:r.bottom-bar/2,top:scrollY,bar};
   });
   assert.ok(bar>0,'Native scrollbar required for mouse test');
   for(const end of [true,false]){
    // Start past the scrollbar arrow on engines that draw one.
    const inset=bar+6;
    await page.mouse.move(end?left+inset:right-inset,y);
    await page.mouse.down();
    await page.mouse.move(end?right-1:left+1,y,{steps:6});
    await page.mouse.up();
    await frame();
    const edge=page.locator(end?'#hero-jump-backstory':'#hero-jump-stats');
    // Native scrollbar movement can reach the renderer after the mouse-up frame.
    await page.waitForFunction(hit,await edge.elementHandle(),{timeout:1500});
    assert.ok(await edge.evaluate(hit),'Scrollbar must expose the end shortcut at '+width+' end='+end);
    assert.equal(await page.evaluate(()=>scrollY),top,'Dragging the scrollbar moved the sheet');
    assert.ok(await level.evaluate(hit),'Level control remains reachable');
   }
  }
 }
 // Resizing from the top must keep the focused status control above the bottom dock.
 for(const id of ['workspace-hero-link','workspace-health','workspace-wallet']){
  await page.setViewportSize({width:1180,height:820});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  const control=page.locator('#'+id);
  await control.focus();
  await frame();
  assert.ok(await control.evaluate(hit),id+' before resize');
  await page.setViewportSize({width:320,height:212});
  await frame();await frame();
  assert.ok(await control.evaluate(el=>el===document.activeElement),id+' focus after resize');
  assert.ok(await control.evaluate(hit),id+' visible after resize');
 }
 await page.setViewportSize(original);
 await page.goto('http://127.0.0.1:4337/#hero');
 await frame();
 // A single trailing letter is easy to miss even when the target still receives focus.
 const links=page.locator('.hero-toolbar [data-hero-section]');
 assert.equal(await links.count(),9);
 for(const [width,height] of [[320,212],[359,349],[360,299],[540,300],[599,390],[600,350]]){
  await page.setViewportSize({width,height});
  await frame();
  const split=await links.evaluateAll(list=>list.flatMap(button=>{
   const range=document.createRange();
   const variants=[...button.children].filter(el=>el.getClientRects().length);
   const full=button.querySelector('.section-full')?.textContent??button.textContent;
   if(button.title!==full||
      (button.children.length&&variants.length!==1))return [full];
   // Count the visible text lines, without the inline element's own rectangle.
   const visible=variants[0]??button;
   range.selectNodeContents(visible.firstChild);
   const lines=range.getClientRects().length;
   const label=visible.firstChild.textContent.trim();
   return !label||!lines||lines>(label.includes(' ')?2:1)||button.scrollWidth>button.clientWidth+1||
    button.scrollHeight>button.clientHeight+1?[label]:[];
  }));
  assert.deepEqual(split,[],`section labels at ${width}×${height}`);
  const names=await links.evaluateAll(list=>list.map(button=>{
   const short=button.querySelector('.section-short');
   return short?.getClientRects().length?short.firstChild.textContent+' — '+button.title:button.title;
  }));
  for(const name of names){
   assert.equal(await page.getByRole('navigation',{name:'Блоки персонажа'}).getByRole('button',{name,exact:true}).count(),1,name);
  }
  await links.last().press('Enter');
  await frame();
  assert.ok(await level.evaluate(hit),'pinned level control');
  assert.ok(await links.last().evaluate(hit),'pinned backstory');
  assert.ok(await page.locator('#hero-backstory-heading').evaluate(hit),'backstory heading');
 }
 await page.setViewportSize(original);
 await page.evaluate(()=>window.scrollTo(0,0));
 await frame();
 // The taller identity strip on a narrow phone can push a focused control below the dock.
 const draft=page.locator('#hero-bio-input-goals');
 await page.locator('#hero-jump-goals').press('Enter');
 await page.locator('#sheet-edit').press('Enter');
 await draft.fill('Вернуться к маяку');
 const resize=async(width,height)=>{await page.setViewportSize({width,height});await frame();};
 await resize(390,844);
 // Follow a middle line through two resizes, unless the reader scrolled away.
 const rows=Array.from({length:20},(_,i)=>'Ряд '+(i+1)).join('\n');
 await draft.fill(rows);
 await draft.press('Control+Home');
 for(let i=0;i<9;i++)await draft.press('ArrowDown');
 await frame();
 const tenth=rows.indexOf('Ряд 10');
 for(const [w,h] of [[700,212],[320,212]]){
  await resize(w,h);
  await frame();
  assert.ok(await draft.evaluate((field,offset)=>{
   const style=getComputedStyle(field),line=parseFloat(style.lineHeight);
   const y=parseFloat(style.paddingTop)+9*line-field.scrollTop;
   return document.activeElement===field&&field.selectionStart===offset&&y>=-1&&y+line<=field.clientHeight+1;
  },tenth),'tenth line visible at '+w);
 }
 await draft.evaluate(el=>el.scrollTop=0);
 await frame();
 await resize(390,844);
 assert.equal(await draft.evaluate(el=>el.scrollTop),0,'keep the reader at the start');
 assert.equal(await draft.inputValue(),rows);
 // A wrapped line can start at the same offset where the preceding line ends.
 await draft.fill('Вьётся тропа сквозь деревья к затерянной в горах башне. '.repeat(22));
 await draft.press('Control+Home');
 for(let i=0;i<9;i++)await draft.press('ArrowDown');
 await frame();
 await resize(700,212);
 await resize(320,212);
 const scrollBefore=await draft.evaluate(field=>field.scrollTop);
 await draft.press('ArrowRight');
 await frame();
 assert.ok(Math.abs(await draft.evaluate(field=>field.scrollTop)-scrollBefore)<4,'first key must not reveal a hidden line');
 await resize(390,844);
 // Reflow can hide the caret inside a visible textarea.
 const story='По лесной тропе до самой высокой башни на острове шёл маленький отряд.\n'.repeat(10)+'Маяк';
 await draft.fill(story);
 await draft.press('Control+End');
 await frame();
 const position=()=>draft.evaluate(field=>({
  focused:document.activeElement===field,caret:field.selectionEnd,top:field.scrollTop,
  gap:field.scrollHeight-field.scrollTop-field.clientHeight,
 }));
 assert.ok((await position()).top>0);
 await resize(844,390);
 await resize(390,844);
 await frame();
 const end=await position();
 assert.ok(end.focused&&end.caret===story.length&&end.gap<=1,JSON.stringify(end));
 await draft.evaluate(el=>{el.scrollTop=0});
 await frame();
 await resize(844,390);
 await frame();
 assert.equal((await position()).top,0,'respect reading earlier lines');
 async function returnToSheet(width,height){
  await page.evaluate(()=>{location.hash='spells'});
  await page.locator('body[data-page=spells]').waitFor();
  await resize(width,height);
  await page.evaluate(()=>{location.hash='hero'});
  await draft.waitFor();
  await frame();
 }
 // Returning to a wrapped middle line must work before the first keystroke.
 await draft.press('Control+Home');
 for(let i=0;i<9;i++)await draft.press('ArrowDown');
 await frame();
 const middle=await position();
 await returnToSheet(320,620);
 const restored=await position();
 assert.equal(restored.focused,false);
 assert.equal(restored.caret,middle.caret);
 await draft.press('ArrowRight');
 await frame();
 assert.ok(Math.abs((await position()).top-restored.top)<4,'return must reveal the middle line');
 await draft.evaluate(el=>{el.scrollTop=0});
 await returnToSheet(844,390);
 assert.equal((await position()).top,0,'return must respect manual scroll');
 // Rotate while the sheet is unmounted. Check the position before focusing again.
 await draft.press('Control+Home');
 await draft.press('Control+End');
 await frame();
 const landscape=await position();
 await returnToSheet(390,844);
 const portrait=await position();
 assert.equal(portrait.focused,false);
 assert.equal(portrait.caret,story.length);
 assert.ok(portrait.top>landscape.top,'narrower field must wrap the story');
 assert.ok(Math.abs(portrait.gap-landscape.gap)<=1,JSON.stringify({landscape,portrait}));
 assert.equal(await draft.inputValue(),story);
 await draft.fill('Путь\n'.repeat(4)+'Маяк');
 await draft.press('Control+End');
 await frame();
 assert.ok((await position()).top>0);
 await draft.evaluate(el=>{el.scrollTop=0});
 await frame();
 await resize(380,840);
 await frame();
 assert.equal((await position()).top,0,'one extra line must not pull the reader back down');
 await draft.fill('Вернуться к маяку');
 const sectionButtons=page.locator('.hero-toolbar button');
 assert.equal(await sectionButtons.count(),12);
 for(const action of await sectionButtons.all()){
  const id=await action.getAttribute('id');
  await resize(1512,982);
  await page.evaluate(()=>window.scrollTo(0,0));
  await action.focus();
  await frame();
  assert.ok(await action.evaluate(hit),id+' wide');
  await resize(320,568);
  if(id==='advance-class')await page.screenshot({path:join(out,'toolbar-focus.png')});
  assert.ok(await action.evaluate(hit),id+' portrait');
  await resize(320,212);
  assert.ok(await action.evaluate(el=>{
   const style=getComputedStyle(el),rect=el.getBoundingClientRect();
   const width=parseFloat(style.outlineWidth),outside=Math.max(0,width+parseFloat(style.outlineOffset));
   const rail=el.closest('.profile-sections')||el.closest('.hero-toolbar');
   const left=rail.getBoundingClientRect().left+rail.clientLeft;
   return el.matches(':focus-visible')&&width>=2&&rect.left-outside>=left-.5&&
    rect.right+outside<=Math.min(left+rail.clientWidth,document.documentElement.clientWidth)+.5;
  }),id+' focus ring must fit inside the pinned row');
  await resize(320,568);
  assert.equal(await page.evaluate(()=>document.activeElement.id),id);
 }
 await level.focus();
 await frame();
 assert.ok(await level.evaluate(hit));
 await page.keyboard.press('Enter');
 await nav.waitFor();
 await page.keyboard.press('Escape');
 await host.waitFor({state:'hidden'});
 await frame();
 assert.ok(await level.evaluate(hit));
 assert.equal(await page.evaluate(()=>document.activeElement.id),'advance-class');
 assert.equal(await draft.inputValue(),'Вернуться к маяку');
 assert.equal(view.read().revision,revision);
 if(mode==='--large-type'){
  await resize(600,350);
  assert.ok(await level.evaluate(hit));
  await page.evaluate(()=>window.scrollTo(0,0));
  await frame();
  assert.equal(await level.evaluate(hit),false);
  await resize(601,351);
  assert.equal(await page.evaluate(()=>scrollY),0,'respect scrolling away from the toolbar');
 }
 await page.locator('#sheet-cancel').press('Enter');
 await resize(1512,982);
 for(const [width,height,theme] of [[390,630,'polar'],[390,631,'polar'],[390,844,'polar'],[320,212,'polar'],[320,300,'coal'],[481,300,'atlas'],[480,510,'polar'],[545,510,'coal'],[600,212,'atlas'],[700,212,'coal'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']]){
  const profile=width+'x'+height;
  await page.setViewportSize({width,height});
  if(await page.getAttribute('body','data-theme')!==theme){
   await page.evaluate(theme=>localStorage.setItem('skaz-theme',theme),theme);
   await page.reload();await level.waitFor();
   assert.equal(await page.getAttribute('body','data-theme'),theme);
  }
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await frame();
  const before=await page.evaluate(()=>scrollY);
  // Locator.tap() can scroll a pinned button before pointerdown on Chromium 94.
  assert.ok(await level.evaluate(hit),profile+' visible before opening');
  const trigger=await level.boundingBox();
  await page.touchscreen.tap(trigger.x+trigger.width/2,trigger.y+trigger.height/2);
  await nav.waitFor();await frame();
  assert.equal(await choices.count(),13,profile);
  assert.ok(await nav.getByRole('button',{name:/Далее/}).evaluate(hit),profile+' next');
  if(height>=350){
   const gap=await nav.evaluate(row=>{
    const viewport=row.closest('#dialog-content');
    const area=viewport.getBoundingClientRect();
    const manual=row.nextElementSibling.getBoundingClientRect();
    return manual.top>area.bottom?area.bottom-row.getBoundingClientRect().bottom:0;
   });
   assert.ok(Math.abs(gap)<=1,profile+' gap '+gap);
   if(width===390&&height===844)await page.screenshot({path:join(out,profile+'.png')});
  }
  await page.keyboard.press('Tab');await frame();
  const seen=new Set();
  const navHeight=(await nav.boundingBox()).height;
  for(let i=0;i<13;i++){
   if(i){await page.keyboard.press('ArrowRight');await frame();}
   const selected=host.locator('input[name="advancement-class"]:checked');
   assert.equal(await host.locator('.advancement-class-marker [data-ui-icon=saved] svg:visible').count(),1);
   assert.equal(await host.locator('.advancement-class-marker [data-ui-icon=add] svg:visible').count(),12);
   const marker=host.locator('input:checked + .advancement-class-card [data-ui-icon=saved]');
   assert.ok(await marker.locator('svg').isVisible());
   assert.ok(await marker.evaluate(hit),profile+' selected class marker '+i);
   const result=await selected.evaluate((el,large)=>{
    const card=el.nextElementSibling;
    const target=large?card.querySelector('strong'):card;
    const r=target.getBoundingClientRect(),top=card.closest('#dialog-content').getBoundingClientRect().top;
    const bottom=document.querySelector('[data-advancement-class-navigation]').getBoundingClientRect().top;
    return {id:el.value,visible:el===document.activeElement&&r.top>=top-1&&r.bottom<=bottom+1
     &&target.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
   },Boolean(mode));
   assert.ok(result.visible,profile+' '+result.id);
   seen.add(result.id);
   if(result.id==='enter:paladin'){
    const warning=host.locator('.advancement-entry-requirements');
    assert.match(await warning.textContent(),/Паладин.*Можно продолжить/);
    const jump=nav.getByRole('button',{name:'Условия'});
    assert.ok(await jump.evaluate(hit),profile+' requirements');
    assert.equal((await nav.boundingBox()).height,navHeight,profile+' requirements panel height');
    await page.keyboard.press('Tab');await frame();
    assert.ok(await jump.evaluate(el=>el===document.activeElement),profile+' Tab to requirements');
    await page.keyboard.press('Enter');await frame();
    assert.ok(await warning.evaluate(el=>{
     const r=el.getBoundingClientRect();
     const top=el.closest('#dialog-content').getBoundingClientRect().top;
     const bottom=document.querySelector('[data-advancement-class-navigation]').getBoundingClientRect().top;
     return el===document.activeElement&&r.top>=top-1&&r.top+parseFloat(getComputedStyle(el).fontSize)<=bottom;
    }),profile+' requirements start');
    await page.keyboard.press('Tab');await frame();
    const back=nav.getByRole('button',{name:'К классу'});
    assert.ok(await back.evaluate(el=>el===document.activeElement),profile+' Tab to return');
    assert.equal((await nav.boundingBox()).height,navHeight,profile+' return panel height');
    await page.keyboard.press('Enter');await frame();
    assert.equal(await selected.inputValue(),result.id);
    assert.ok(await selected.evaluate(el=>el===document.activeElement),profile+' return focus');
    assert.ok(await selected.locator('..').locator('strong').evaluate(hit),profile+' return visibility');
   }
   if(i===12&&width===320&&height===212)await page.screenshot({path:join(out,profile+'.png')});
  }
  assert.equal(seen.size,13,profile);
  const warning=host.locator('.advancement-entry-requirements');
  if(await warning.textContent()){
   await page.keyboard.press('Tab');await frame();
   const jump=nav.getByRole('button',{name:'Условия'});
   assert.ok(await jump.evaluate(el=>el===document.activeElement),profile+' requirements focus');
   assert.ok(await jump.evaluate(hit),profile+' requirements hit');
  }
  await page.keyboard.press('Tab');await frame();
  assert.ok(await nav.getByRole('button',{name:/Далее/}).evaluate(el=>el===document.activeElement),profile+' next focus');
  await page.keyboard.press('Tab');await frame();
  assert.ok(await manual.evaluate(el=>el===document.activeElement),profile+' manual focus');
  assert.ok(await manual.evaluate(hit),profile+' manual');
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});await frame();
  assert.ok(await level.evaluate(el=>document.activeElement===el),profile+' return');
  assert.equal(await page.evaluate(()=>scrollY),before,profile+' position');
  console.log(profile,theme,'OK');
 }
 // A failed plan read must not leave the retry toast over the class or its warning.
 for(const [width,height] of [[320,212],[568,320],[320,568],[820,1180]]){
  await page.setViewportSize({width,height});await frame();
  await level.press('Enter');await nav.waitFor();await frame();
  const option=host.locator('input[value="enter:paladin"]');
  const card=option.locator('..').locator('.advancement-class-card');
  await card.tap();await frame();
  await nav.getByRole('button',{name:'Условия'}).tap();await frame();
  const attempts=[];
  const pattern=/multiclass-plan\?/;
  await page.route(pattern,async route=>{
   attempts.push(route.request().url());
   if(attempts.length===1){await route.fetch();await route.abort('failed');}
   else await route.continue();
  });
  const forward=nav.getByRole('button',{name:/Далее/});
  await forward.press('Enter');
  const retryMessage=page.getByText(/Нажми «Далее», чтобы повторить/).first();
  await retryMessage.waitFor();await frame();
  const toast=page.locator('#dialog > #toast');
  const box=await toast.boundingBox();
  assert.ok(box.y+box.height<=(await nav.boundingBox()).y,'The retry notice covers the class controls');
  assert.ok(await nav.getByRole('button',{name:'К классу'}).evaluate(hit));
  assert.ok(await forward.evaluate(hit));
  assert.ok(await forward.evaluate(el=>el===document.activeElement));
  await nav.getByRole('button',{name:'К классу'}).tap();await frame();
  assert.ok(await retryMessage.isHidden());
  assert.ok(await option.evaluate(el=>el===document.activeElement&&el.checked));
  assert.ok(await card.locator('strong').evaluate(hit));
  await forward.press('Enter');
  await host.getByRole('heading',{name:'Хиты и умения',exact:true}).waitFor();
  assert.equal(attempts.length,2);
  assert.equal(attempts[0],attempts[1]);
  await page.unroute(pattern);
  await page.keyboard.press('Escape');await host.waitFor({state:'hidden'});await frame();
  assert.equal(view.read().revision,revision);
 }
 // Rotate inside the wizard, then return to a still-unsaved sheet.
 for(const theme of ['polar','atlas','coal'])for(const [width,height] of [[820,1180],[1180,820],[390,844],[844,390]]){
  await resize(width,height);
  await page.evaluate(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.reload();await level.waitFor();await frame();
  assert.equal(await page.getAttribute('body','data-theme'),theme);
  // Keep an active line in one draft and the end in another. The modal
  // takes focus, so the normal resize handler cannot see either editor.
  await page.locator('#hero-jump-goals').press('Enter');
  await page.locator('#sheet-edit').press('Enter');
  const middleField=page.locator('#hero-bio-input-goals');
  const backward=width>height;
  const readStart=theme==='coal';
  await middleField.fill('Ворота маяка и тропа до моста. Ветер поднимает волны. '.repeat(68));
  await middleField.press('Control+Home');
  for(let i=0;i<20;i++)await middleField.press('ArrowDown');
  await middleField.press(backward?'Shift+ArrowLeft':'Shift+ArrowRight');
  await frame();
  const selection=()=>middleField.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  const range=await selection();
  assert.equal(range[2],backward?'backward':'forward');
  assert.ok(await middleField.evaluate(el=>el.scrollTop>0));
  if(readStart)await middleField.evaluate(el=>el.scrollTop=0);
  await page.locator('#hero-jump-backstory').press('Enter');
  const box=page.locator('#hero-bio-input-backstory');
  const value='Вымышленная история героя. '.repeat(55);
  await box.fill(value);await box.press('Control+End');await frame();
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await frame();
  assert.ok(await level.evaluate(hit));
  const trigger=await level.boundingBox();
  await page.touchscreen.tap(trigger.x+trigger.width/2,trigger.y+trigger.height/2);
  await nav.waitFor();await frame();await page.keyboard.press('Tab');await frame();
  await page.keyboard.press('ArrowLeft');await frame();
  const selected=host.locator('input[name="advancement-class"]:checked');
  const id=await selected.inputValue();
  assert.equal(id,await choices.last().inputValue(),'wrap to the last class');
  await resize(height,width);await frame();
  const profile=theme+' '+width+'→'+height;
  const card=await selected.evaluate(el=>{
   const target=el.nextElementSibling.querySelector('strong'),r=target.getBoundingClientRect();
   return [el===document.activeElement,target.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),el.value];
  });
  assert.deepEqual(card,[true,true,id],profile+' selected class after rotation');
  const next=nav.getByRole('button',{name:/Далее/});
  assert.ok(await next.isEnabled()&&await next.evaluate(hit),profile+' next after rotation');
  const rect=await next.boundingBox();
  await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
  await host.getByRole('heading',{name:'Хиты и умения',exact:true}).waitFor();
  await host.getByRole('button',{name:'Назад',exact:true}).press('Enter');
  await nav.waitFor();await frame();
  assert.equal(await selected.inputValue(),id,profile+' class after going back');
  await page.keyboard.press('Escape');await host.waitFor({state:'hidden'});await frame();
  assert.equal(await box.inputValue(),value,profile+' unsaved story');
  assert.ok(await level.evaluate(hit),profile+' return target');
  assert.ok(await level.evaluate(el=>document.activeElement===el),profile+' return focus');
  assert.deepEqual(await selection(),range,profile+' selected text');
  const top=await middleField.evaluate(el=>el.scrollTop);
  if(readStart)assert.equal(top,0,profile+' keep manual scroll');
  else{
   await middleField.press(backward?'ArrowLeft':'ArrowRight');
   await frame();
   const delta=await middleField.evaluate(el=>el.scrollTop)-top;
   assert.ok(Math.abs(delta)<4,profile+' first key shifted text by '+delta);
  }
  // Now leave focus on a section heading instead of inside a modal.
  await page.locator('#hero-jump-backstory').press('Enter');await frame();
  if(readStart)await middleField.evaluate(el=>el.scrollTop=0);
  await resize(width,height);await frame();
  const heading=page.locator('#hero-backstory-heading');
  assert.ok(await heading.evaluate(el=>el===document.activeElement),profile+' heading focus');
  assert.ok(await heading.evaluate(hit),profile+' heading visible');
  await page.locator('#hero-jump-goals').press('Enter');await frame();
  const returned=await middleField.evaluate(el=>el.scrollTop);
  if(readStart)assert.equal(returned,0,profile+' section change must respect reading position');
  else{
   await middleField.press('Shift+ArrowRight');await frame();
   const delta=await middleField.evaluate(el=>el.scrollTop)-returned;
   assert.ok(Math.abs(delta)<4,profile+' section return shifted text by '+delta);
  }
  console.log(profile,'draft OK');
 }
 // Same total level, different class progression. No commit to the sheet.
 const step=title=>host.getByRole('heading',{name:title,exact:true}).waitFor();
 const back=host.getByRole('button',{name:'Назад',exact:true});
 const forward=host.getByRole('button',{name:/^Далее/});
 for(const classId of ['artificer','wizard']){
  await resize(820,1180);
  await level.press('Enter');await nav.waitFor();
  await page.keyboard.press('Tab');
  if(classId==='wizard')await page.keyboard.press('ArrowRight');
  assert.equal(await host.locator('input[name="advancement-class"]:checked').inputValue(),'raise:profile-'+classId);
  for(const title of ['Хиты и умения','Заклинания','Характеристики и черты']){
   await forward.press('Enter');await step(title);
  }
  const choice=host.getByLabel('Что получить');
  if(classId==='artificer'){
   await choice.selectOption('feat');
   const picker=host.getByRole('combobox',{name:'Черта',exact:true});
   const option=await picker.locator('option').evaluateAll(list=>list.find(item=>item.value&&!item.disabled)?.value);
   assert.ok(option);
   await picker.selectOption(option);
   await resize(1180,820);
   assert.equal(await picker.inputValue(),option);
   await back.press('Enter');await step('Заклинания');
   await forward.press('Enter');await step('Характеристики и черты');
   assert.equal(await picker.inputValue(),option);
  }else{
   assert.equal(await choice.count(),0);
   assert.ok(await host.getByText('На этой ступени нет выбора характеристик или черты.',{exact:true}).isVisible());
  }
  await page.keyboard.press('Escape');await host.waitFor({state:'hidden'});
  console.log(classId,'feat progression OK');
 }
 assert.equal(view.read().revision,revision);
 const raises=await loseFirstReply('class-advancement/multiclass-raise');
 await page.reload();await level.waitFor();
 const beforeWrite=view.read();
 await resize(390,844);
 await page.locator('#hero-jump-backstory').press('Enter');
 await page.locator('#sheet-edit').press('Enter');
 const storyField=page.locator('#hero-bio-input-backstory');
 const storyDraft='Запись перед повышением. '.repeat(45).trim();
 await storyField.fill(storyDraft);
 const concurrent=process.env.SKAZ_QA_CONCURRENT_STORY==='1';
 const storyPosition=()=>storyField.evaluate(el=>({
  selection:[el.selectionStart,el.selectionEnd,el.selectionDirection],top:el.scrollTop,
 }));
 if(concurrent){
  await storyField.press('Control+Home');
  for(let i=0;i<13;i++)await storyField.press('ArrowDown');
  await storyField.press('Shift+ArrowRight');
 }else await storyField.press('Control+End');
 await frame();
 const storyBefore=await storyPosition();
 await level.press('Enter');await nav.waitFor();
 for(const title of ['Хиты и умения','Заклинания','Характеристики и черты']){
  await forward.press('Enter');await step(title);
 }
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).click();
 await host.getByRole('button',{name:'Подтвердить повышение'}).click();
 const retry=host.getByRole('button',{name:'Повторить сохранение'});
 await retry.waitFor();await frame();
 assert.equal(raises.length,1);
 assert.equal(raises[0].status,200);
 assert.equal(view.read().revision,revision+1);
 assert.deepEqual(view.read().characterBiography,beforeWrite.characterBiography);
 const remoteStory='Новый текст со второй вкладки';
 if(concurrent){
  const other=await context.newPage();
  other.setDefaultTimeout(6000);
  try{
   await other.goto('http://127.0.0.1:4337/#hero');
   await other.locator('#sheet-edit').click();
   await other.locator('#hero-bio-input-backstory').fill(remoteStory);
   await other.locator('#sheet-save').click();
   await other.locator('#hero-bio-input-backstory').waitFor({state:'detached'});
   assert.equal(view.read().characterBiography.backstory,remoteStory);
  }finally{await other.close();}
  await page.bringToFront();
 }
 const expected=view.read();
 assert.equal(expected.revision,revision+(concurrent?2:1));
 await resize(844,390);await frame();
 assert.ok(await retry.evaluate(hit));
 assert.ok(await retry.evaluate(el=>el===document.activeElement));
 const retryBox=await retry.boundingBox();
 await page.touchscreen.tap(retryBox.x+retryBox.width/2,retryBox.y+retryBox.height/2);
 await host.waitFor({state:'hidden'});await frame();
 assert.equal(raises.length,2);
 assert.deepEqual(raises[1],raises[0]);
 assert.ok(await level.evaluate(hit));
 assert.ok(await level.evaluate(el=>el===document.activeElement));
 assert.equal(await storyField.inputValue(),storyDraft);
 const raised=view.read();
 assert.equal(raised.revision,expected.revision);
 assert.equal(raised.characterSheet.level,10);
 assert.deepEqual(raised.characterBiography,expected.characterBiography);
 const save=page.locator('#sheet-save');
 if(concurrent){
  const storyAfter=await storyPosition();
  assert.deepEqual(storyAfter.selection,storyBefore.selection);
  await storyField.press('ArrowRight');await frame();
  assert.ok(Math.abs((await storyPosition()).top-storyAfter.top)<4,'first key after replay');
  await frame();
  assert.ok(await save.evaluate(hit));
  const box=await save.boundingBox();
  const bar=await page.locator('.hero-toolbar').boundingBox();
  assert.ok(box.y>=bar.y-1&&box.y+box.height<=bar.y+bar.height+1,'save inside pinned toolbar');
  const tapSamePoint=()=>page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
  await tapSamePoint();
  const comparison=page.locator('#hero-compare-backstory');
  await comparison.waitFor();await frame();
  assert.ok(await comparison.evaluate(el=>el===document.activeElement));
  assert.equal(await page.locator('#hero-block-backstory blockquote').innerText(),remoteStory);
  const overwrite=page.locator('#hero-bio-overwrite-backstory');
  assert.equal(await overwrite.isVisible(),false);
  await tapSamePoint();await frame();await frame();
  assert.equal(view.read().revision,raised.revision);
  assert.equal(view.read().characterBiography.backstory,remoteStory);
  assert.equal(await storyField.inputValue(),storyDraft);
  if(!await overwrite.isVisible())await page.locator('#hero-block-backstory summary').tap();
  await overwrite.tap();
 }
 await save.tap();
 await storyField.waitFor({state:'detached'});await frame();
 const written=view.read();
 assert.equal(written.revision,raised.revision+1);
 assert.deepEqual(written.characterSheet,raised.characterSheet);
 assert.equal(written.characterBiography.backstory,storyDraft);
 await page.reload();await level.waitFor();
 await page.locator('#hero-jump-backstory').press('Enter');
 await page.locator('#sheet-edit').press('Enter');
 assert.equal(await storyField.inputValue(),storyDraft);
 console.log('Lost level receipt, exact retry and separate draft save OK',{concurrent});
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
 store.close();
}
}
