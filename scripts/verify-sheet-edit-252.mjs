import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
async function checkNumberErrors(browser,width,height,theme){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(5000);
 const start=store.read().revision,writes=[];
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto('http://127.0.0.1:4337/#hero');
  await p.locator('#sheet-edit').tap();
  await p.evaluate(()=>document.fonts.ready);
  const draft=p.locator('#hero-bio-input-backstory');
  await draft.fill('Северный мост');
  const fields=p.locator('[data-sheet-number]');
  assert.equal(await fields.count(),9);
  let covered=false;
  for(const field of await fields.all()){
   const key=await field.getAttribute('data-sheet-number'),old=await field.inputValue();
   await field.fill('');
   await p.locator('#hero-jump-backstory').press('Enter');
   await p.locator('#sheet-save').tap();
   const toast=p.locator('#toast.show[data-number-error="'+key+'"]');
   await toast.waitFor();
   if(width===320&&height===568){
    // A keyboard may pan after focusing the rejected field, without a layout resize.
    for(const [height,offset,event] of [[288,24,'resize'],[288,48,'scroll'],[null,null,'resize']]){
     await resizeVisibleArea(p,height,offset,event);
     const state=await field.evaluate(el=>{
      const v=visualViewport,box=el.getBoundingClientRect();
      const notice=document.querySelector('#toast'),r=notice.getBoundingClientRect();
      return {focus:document.activeElement===el,visible:r.top>=v.offsetTop&&r.bottom<=box.top+1&&
       box.bottom<=v.offsetTop+v.height+1&&el===document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)&&
       notice.contains(document.elementFromPoint(r.left+8,r.top+r.height/2)),
       top:r.top,pan:v.offsetTop};
     });
     if(key==='str'&&offset===48&&process.env.SKAZ_QA_CAPTURE){
      await p.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,'panned-strength-error.png'),clip:{x:0,y:48,width,height:288}});
     }
     assert.ok(state.focus&&state.visible&&state.top<=state.pan+3,key+' '+JSON.stringify(state));
    }
   }
   const hit=await field.evaluate(async el=>{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const box=el.getBoundingClientRect();
    const notice=document.querySelector('#toast'),n=notice.getBoundingClientRect();
    const cancel=document.querySelector('#sheet-cancel').getBoundingClientRect();
    const x=(Math.max(n.left,cancel.left)+Math.min(n.right,cancel.right))/2;
    const y=(Math.max(n.top,cancel.top)+Math.min(n.bottom,cancel.bottom))/2;
    const overlap=x>cancel.left&&x<cancel.right&&y>cancel.top&&y<cancel.bottom;
    return {focus:el===document.activeElement,
     input:el===document.elementFromPoint(box.x+box.width/2,box.y+box.height/2),
     message:n.bottom<=box.top+1&&notice.contains(document.elementFromPoint(n.left+8,n.y+n.height/2)),
     point:overlap?[x,y]:null};
   });
   if(width===320&&height===212&&key==='str'&&process.env.SKAZ_QA_CAPTURE){
    await p.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,'short-strength-error.png')});
   }
   assert.ok(hit.focus&&hit.input&&hit.message,JSON.stringify({width,height,key,hit}));
   if(hit.point){
    // A tap on an error must not activate Cancel underneath it.
    if(!covered&&width===320&&height===212){
     const cdp=await p.context().newCDPSession(p);
     const [x,y]=hit.point;
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
     try{
      await toast.waitFor({state:'hidden',timeout:1500});
      // Lift only after the original five-second notice lifetime.
      await p.waitForTimeout(5100);
     }finally{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await cdp.detach();
     }
    }else await p.touchscreen.tap(...hit.point);
    await toast.waitFor({state:'hidden'});
    assert.equal(await draft.inputValue(),'Северный мост');
    await field.tap();
    covered=true;
   }
   assert.ok(await field.evaluate(el=>document.activeElement===el));
   await p.keyboard.type(old);
   await toast.waitFor({state:'hidden'});
   assert.equal(await field.inputValue(),old);
  }
  if(width===320&&height===212)assert.ok(covered,'Exercise overlapping cancel');
  // A second invalid save must still work after many dismissals.
  const strength=p.locator('[data-sheet-number=str]');
  const original=await strength.inputValue();
  const error=p.locator('#toast.show[data-number-error]');
  await strength.fill('0');
  await p.locator('#sheet-save').press('Enter');
  await error.waitFor();
  await p.keyboard.press('Tab');
  await error.waitFor({state:'hidden'});
  await p.locator('#sheet-save').press('Enter');
  await error.waitFor();
  await error.click();
  await error.waitFor({state:'hidden'});
  assert.equal(await draft.inputValue(),'Северный мост');
  await strength.fill(original);
  await p.locator('#sheet-cancel').tap();
  await p.locator('#sheet-edit').waitFor();
  assert.deepEqual(writes,[]);
  assert.equal(store.read().revision,start);
  console.log(width,height,theme,'9 local errors, correction and cancel OK');
 }finally{await p.close()}
}

// Hold a real response until the next draft is already under the caret.
async function checkTrimmedReply(page,store,width,writes){
 const endpoint='http://127.0.0.1:4337/api/character-biography';
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const story=page.locator('#hero-bio-input-backstory');
 const nav=id=>page.locator('.sidebar nav [data-page="'+id+'"]:visible,.bottomnav [data-page="'+id+'"]:visible').first().tap();
 const marker='Маяк '+width;
 await edit.tap();
 await story.fill(marker+' ');
 const start=store.read().revision,offset=writes.length;
 let release;
 const gate=new Promise(done=>{release=done});
 await page.route(endpoint,async route=>{
  const response=await route.fetch();
  await gate;
  await route.fulfill({response});
 },{times:1});
 try{
  const done=page.waitForResponse(endpoint);
  await Promise.all([page.waitForRequest(endpoint),save.tap()]);
  await story.fill(marker);
  const away=width===320||width===1180;
  if(away)await nav('spells');
  release();
  await done;
  await page.waitForFunction(()=>sheetEdit?.pending===false);
  if(away)await nav('hero');
  await save.waitFor();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await story.inputValue(),marker);
  assert.equal(store.read().characterBiography.backstory,marker);
  assert.equal(await save.getAttribute('aria-description'),null);
  assert.equal(await page.locator('#toast.show[data-biography-status=unsent],#hero-block-backstory [role=status]').count(),0);
  assert.equal(store.read().revision,start+1);
  assert.deepEqual(writes.slice(offset),[endpoint]);
  await page.locator('#sheet-cancel').tap();
  console.log(width,'trimmed text, no false draft OK');
 }finally{release()}
}

async function assertSheetFocus(field,context){
 const hidden=await field.evaluate(input=>{
  const viewport=window.visualViewport;
  const missed=document.activeElement===input?[]:['focus'];
  for(const node of [input,document.querySelector('#sheet-save'),document.querySelector('#sheet-cancel')]){
   const rect=node.getBoundingClientRect();
   const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
   if(rect.top<viewport.offsetTop-1||rect.bottom>viewport.offsetTop+viewport.height+1||!node.contains(hit))
    missed.push(node.id||node.dataset.sheetNumber);
  }
  if(input.getBoundingClientRect().top<document.querySelector('.hero-toolbar').getBoundingClientRect().bottom-1)missed.push('behind toolbar');
  return missed;
 });
 assert.deepEqual(hidden,[],context);
}

const sheetEndpoint='http://127.0.0.1:4337/api/character-biography';

// Repeat the original mutation even if the player has already started another edit.
async function retrySheet(page,store,revision,{delivered,reload}){
 const attempts=[];
 let receipt;
 const status=value=>page.locator('#sync-status[data-status="'+value+'"]').waitFor();
 const interrupt=async route=>{
  attempts.push(route.request().postData());
  if(attempts.length>1)return route.continue();
  if(delivered)receipt=(await route.fetch()).status();
  await route.abort('failed');
 };
 const goals=page.locator('#hero-bio-input-goals');
 const number=page.locator('[data-sheet-number=initiative]');
 const later='Найти второй маяк';
 await page.route(sheetEndpoint,interrupt);
 try{
  await Promise.all([page.waitForEvent('requestfailed',r=>r.url()===sheetEndpoint),page.locator('#sheet-save').tap()]);
  await status('pending');
  assert.equal(receipt,delivered?200:undefined);
  assert.equal(store.read().revision,revision+Number(delivered));
  if(reload){
   await page.reload();
   await status('pending');
  }else{
   await goals.fill(later);
   await number.fill('-1');
  }
  assert.equal(attempts.length,1);
  await page.locator('#session-menu-trigger').tap();
  const [response]=await Promise.all([page.waitForResponse(sheetEndpoint),page.locator('#sync-retry').tap()]);
  assert.equal(response.status(),200);
  await status('ready');
  assert.ok(JSON.parse(attempts[0]).mutationId);
  assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  await page.keyboard.press('Escape');
  if(!reload){
   assert.equal(await goals.inputValue(),later);
   assert.equal(await number.inputValue(),'-1');
   assert.equal(store.read().revision,revision+1);
   const [second]=await Promise.all([page.waitForResponse(sheetEndpoint),page.locator('#sheet-save').tap()]);
   assert.equal(second.status(),200);
   assert.notEqual(JSON.parse(attempts[2]).mutationId,JSON.parse(attempts[0]).mutationId);
   return later;
  }
 }finally{await page.unroute(sheetEndpoint,interrupt)}
}

async function assertVisibleJump(page,id){
 const button=page.locator('#hero-jump-'+id);
 assert.ok(await button.evaluate(el=>{
  const r=el.getBoundingClientRect(),rail=el.parentElement.getBoundingClientRect();
  return r.left>=rail.left-1&&r.right<=rail.right+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }),'visible section for '+id);
}

async function assertVisibleLimit(hint){
 assert.ok(await hint.evaluate(el=>{
  const r=el.getBoundingClientRect(),v=window.visualViewport;
  return r.height>0&&r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1
   &&el.contains(document.elementFromPoint(r.left+4,r.bottom-2));
 }),'text limit above keyboard and navigation');
}

async function checkTextLimit(page,store,writes){
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const story=page.locator('#hero-bio-input-backstory');
 const goals=page.locator('#hero-bio-input-goals');
 const number=page.locator('[data-sheet-number=initiative]');
 const revision=store.read().revision;
 await edit.tap();
 const next=(await number.inputValue())==='14'?'15':'14';
 await number.fill(next);
 const goal='Вернуть меч '+page.viewportSize().width;
 await goals.fill(goal);
 await page.locator('#hero-jump-backstory').tap();
 await story.focus();
 await page.keyboard.press('Control+A');
 const limitText='Начало\n\n'+'я'.repeat(3990)+'🔥';
 assert.equal(limitText.length,4000);
 await page.keyboard.insertText(limitText+'Конец');
 assert.equal(await story.inputValue(),limitText+'Конец');
 assert.equal(await story.getAttribute('aria-invalid'),'true');
 const hint=page.locator('#hero-bio-input-backstory-error');
 assert.match(await hint.textContent(),/4005 из 4000/);
 // A route change remounts both textareas from the in-memory draft.
 await goals.fill(goal+'а'.repeat(4000));
 const nav=id=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page='+id+']:visible').first();
 await nav('inventory').click();
 await nav('hero').click();
 await story.waitFor();
 assert.equal(await story.inputValue(),limitText+'Конец');
 assert.equal(await goals.inputValue(),goal+'а'.repeat(4000));
 assert.equal(await page.locator('textarea[aria-invalid=true]').count(),2);
 await page.locator('#hero-jump-stats').tap();
 await save.tap();
 await frame(page);
 await assertSheetFocus(goals,'first overlong block');
 await assertVisibleJump(page,'goals');
 assert.equal(writes.length,0);
 await goals.fill(goal);
 await save.tap();
 await frame(page);
 assert.equal(writes.length,0);
 assert.equal(store.read().revision,revision);
 await assertSheetFocus(story,'overlong backstory');
 await assertVisibleJump(page,'backstory');
 await assertVisibleLimit(hint);
 assert.equal(await goals.inputValue(),goal);
 assert.equal(await number.inputValue(),next);
 await page.keyboard.press('Control+End');
 for(let i=0;i<5;i++)await page.keyboard.press('Shift+ArrowLeft');
 const checkSelection=async()=>{
  assert.deepEqual(await story.evaluate(el=>[el.selectionStart,el.selectionEnd]),[4000,4005]);
  await assertVisibleLimit(hint);
 };
 await checkSelection();
 // The short cases already represent the area above the keyboard.
 if(page.viewportSize().height>=568)await checkPannedKeyboard(page,story,checkSelection);
 await page.keyboard.press('Backspace');
 assert.equal(await story.inputValue(),limitText);
 assert.equal(await story.getAttribute('aria-invalid'),null);
 assert.equal(await hint.textContent(),'');
 await save.tap();
 await edit.waitFor();
 assert.equal(store.read().revision,revision+1);
 assert.equal(writes.length,1);
 await page.reload();
 await edit.tap();
 assert.equal(await story.inputValue(),limitText);
 assert.equal(await goals.inputValue(),goal);
 assert.equal(await number.inputValue(),next);
 await story.fill(limitText+'!');
 await page.locator('#sheet-cancel').tap();
 await edit.waitFor();
 assert.equal(writes.length,1);
 assert.equal(store.read().characterBiography.backstory,limitText);
 console.log(page.viewportSize(),'text limit, correction, one save, reload, cancel OK');
}
async function checkTabOrder(page,store,writes){
 const {width,height}=page.viewportSize();
 const revision=store.read().revision;
 const edit=page.locator('#sheet-edit');
 await edit.press('Enter');
 const fields=page.locator('[data-sheet-number], .hero-biography textarea');
 const ids=await fields.evaluateAll(nodes=>nodes.map(el=>el.id));
 assert.equal(new Set(ids).size,17);
 const values=new Map();
 // Start from the common toolbar. Don't refocus fields with locator.press or fill.
 const active=()=>page.evaluate(()=>document.activeElement.id);
 assert.equal(await active(),'sheet-save');
 for(const key of ['Tab','Shift+Tab']){
  const forward=key==='Tab',order=forward?ids:ids.slice().reverse();
  let index=0;
  for(let steps=0;steps<60&&index<order.length;steps++){
   if(forward||steps)await page.keyboard.press(key);
   await frame(page);
   const id=await active();
   if(!ids.includes(id))continue;
   assert.equal(id,order[index++],width+' '+key);
   const input=page.locator('#'+id);
   if(forward){
    const value=id.startsWith('hero-bio-input-')
     ?Array.from({length:18},(_,i)=>'Мост '+width+' '+index+' '+i).join('\n')
     :await input.inputValue()==='14'?'15':'14';
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(value);
    values.set(id,value);
   }
   assert.equal(await input.inputValue(),values.get(id));
   await page.keyboard.press(forward?'Control+End':'Control+Home');
   await frame(page);
   const visible=await input.evaluate((el,end)=>{
    const box=el.getBoundingClientRect(),style=getComputedStyle(el);
    const y=el.tagName==='INPUT'?box.top+box.height/2:
     box.top+el.clientTop-el.scrollTop+(end
      ?el.scrollHeight-parseFloat(style.paddingBottom)-parseFloat(style.lineHeight)/2
      :parseFloat(style.paddingTop)+parseFloat(style.lineHeight)/2);
    return document.activeElement===el&&document.elementFromPoint(box.left+15,y)===el;
   },forward);
   assert.ok(visible,[width,height,key,id].join(' '));
  }
  assert.equal(index,17);
 }
 assert.deepEqual(writes,[]);
 for(let i=0;i<20&&await active()!=='sheet-save';i++)await page.keyboard.press('Shift+Tab');
 assert.equal(await active(),'sheet-save');
 await page.keyboard.press('Enter');
 await edit.waitFor();
 assert.deepEqual(writes,[sheetEndpoint]);
 assert.equal(store.read().revision,revision+1);
 await page.reload();
 await edit.press('Enter');
 for(const [id,value] of values)assert.equal(await page.locator('#'+id).inputValue(),value);
 console.log(width,height,'17 fields, Tab and Shift+Tab, one save and reload OK');
}

async function checkAllBlocks(page,store,writes,retry){
 const {width,height}=page.viewportSize();
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const field=id=>page.locator('#hero-bio-input-'+id);
 const revision=store.read().revision,offset=writes.length;
 const capture=async state=>{
  if(toolbar&&width===1861&&!large&&process.env.SKAZ_QA_CAPTURE){
   await frame(page);
   await page.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,'sheet-'+state+'.png')});
  }
 };
 if(toolbar){
  await page.locator('#advance-class').waitFor();
  await capture('view');
 }
 const controls=()=>page.locator('[data-sheet-action],[data-biography-action]').evaluateAll(nodes=>
  nodes.map(node=>node.getAttribute('aria-label')));
 assert.deepEqual(await controls(),['Редактировать']);
 await edit.tap();
 assert.deepEqual(await controls(),['Сохранить','Отменить']);
 await capture('editing');
 const ids=await page.locator('[data-hero-section]').evaluateAll(nodes=>
  nodes.map(node=>node.dataset.heroSection).filter(id=>id!=='stats'));
 assert.equal(new Set(ids).size,8);
 assert.equal(await page.locator('.hero-biography textarea').count(),8);
 const number=page.locator('[data-sheet-number=initiative]');
 const next=(await number.inputValue())==='14'?'15':'14';
 await number.fill(next);
 // Use a full sheet for both receipt outcomes. Keep short values for --all-blocks.
 const text=id=>{
  if(toolbar)return 'Северный остров · запись '+(ids.indexOf(id)+1);
  const value='Северный остров '+width+' '+id+'\nПутеводный огонь';
  return retry?(value+'\n\n').padEnd(3998,'я')+'🔥':value;
 };
 for(const [i,id] of ids.entries()){
  const jump=page.locator('#hero-jump-'+id);
  if(i%2)await jump.tap();else await jump.press('Enter');
  await frame(page);
  await assertSheetFocus(page.locator('#hero-'+id+'-heading'),id+' jump');
  if(toolbar){
   // A tap alone can scroll an obscured control into view.
   for(const action of ['advance-class','sheet-save','sheet-cancel']){
    const button=page.locator('#'+action);
    assert.ok(await button.isEnabled(),id+' disabled '+action);
    assert.ok(await button.evaluate(el=>{
     const b=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),id+' '+action);
   }
   if(id==='backstory')await capture('story');
  }
  await page.keyboard.press('Tab');
  const input=field(id);
  assert.ok(await input.evaluate(el=>document.activeElement===el),id+' keyboard');
  if(i===0)await resizeVisibleArea(page,Math.floor(height*.6),48);
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(text(id));
  await frame(page);
  await assertSheetFocus(input,id+' field');
  // Return to the original orientation before editing the last block.
  if(i===3||i===6){
   const size=page.viewportSize();
   await page.setViewportSize({width:size.height,height:size.width});
   await resizeVisibleArea(page,Math.floor(size.width*.6),48);
   await frame(page);
   await assertSheetFocus(input,id+' turn');
  }
  assert.equal(await input.inputValue(),text(id));
  assert.equal(writes.length,offset);
 }
 await resizeVisibleArea(page,null,null);
 let later;
 if(retry)later=await retrySheet(page,store,revision,retry);
 else await save.tap();
 await edit.waitFor();
 const savedText=id=>later&&id==='goals'?later:text(id);
 const savedRevision=revision+(later?2:1);
 assert.equal(store.read().revision,savedRevision);
 await page.reload();
 await edit.tap();
 assert.equal(await number.inputValue(),later?'-1':next);
 for(const id of ids){
  assert.equal(await field(id).inputValue(),savedText(id));
  await field(id).fill('Не сохранять '+id);
 }
 await number.fill('0');
 await page.locator('#sheet-cancel').tap();
 await edit.waitFor();
 assert.deepEqual(await controls(),['Редактировать']);
 await edit.tap();
 assert.equal(await number.inputValue(),later?'-1':next);
 for(const id of ids)assert.equal(await field(id).inputValue(),savedText(id));
 await page.locator('#sheet-cancel').tap();
 await edit.waitFor();
 assert.equal(store.read().revision,savedRevision);
 assert.deepEqual(writes.slice(offset),Array(later?3:retry?2:1).fill(sheetEndpoint));
 console.log(width,height,'eight blocks and initiative, two rotations, revisions OK',retry??'');
}

async function checkPannedKeyboard(page,field,checkSelection){
 const initial=page.viewportSize();
 const draft=await field.inputValue();
 async function check(offset,event){
  const height=offset===null?null:Math.floor(page.viewportSize().height*.56);
  await resizeVisibleArea(page,height,offset,event);
  await frame(page);
  await assertSheetFocus(field,JSON.stringify({size:page.viewportSize(),offset,event}));
  assert.equal(await field.inputValue(),draft,'draft after '+event+' '+offset);
  if(checkSelection)await checkSelection();
 }
 if(!checkSelection)await field.tap();
 await check(0,'resize');
 await check(44,'scroll');
 await page.setViewportSize({width:initial.height,height:initial.width});
 await check(44,'resize');
 await check(0,'scroll');
 await page.setViewportSize(initial);
 await check(null,'resize');
}

async function checkAwayReceipt(page,store,width,writes){
 const endpoint='http://127.0.0.1:4337/api/character-biography';
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const number=page.locator('[data-sheet-number=initiative]');
 const story=page.locator('#hero-bio-input-backstory');
 const nav=id=>page.locator('.sidebar nav [data-page="'+id+'"]:visible,.bottomnav [data-page="'+id+'"]:visible').first().tap();
 const notice=page.locator('#toast.show[data-biography-status=unsent]');
 const initial=store.read().revision,offset=writes.length;
 await edit.tap();
 const old=await number.inputValue(),next=old==='13'?'12':'13';
 const mark=()=>save.getAttribute('aria-description');
 assert.equal(await mark(),null);
 await story.focus();
 await story.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const box=await save.boundingBox();
 await story.fill('Башня '+width);
 assert.ok(await mark());
 assert.deepEqual(await save.boundingBox(),box);
 let release;
 const gate=new Promise(done=>{release=done});
 await page.route(endpoint,async route=>{
  const response=await route.fetch();
  await gate;
  await route.fulfill({response});
 },{times:1});
 try{
  const done=page.waitForResponse(endpoint);
  await Promise.all([page.waitForRequest(endpoint),save.tap()]);
  await number.fill(next);
  await nav('spells');
  await page.waitForURL('**/#spells');
  release();
  await done;
  await page.waitForFunction(()=>sheetEdit?.pending===false);
  // Only an older passive success can be superseded. Preserve active actions.
  if(width===820)await page.evaluate(()=>toast('Изменения сохранены',undefined,{biographyStatus:'saved'}));
  if(width===1180)await page.evaluate(()=>toast('Предыдущее действие',()=>{}));
  assert.equal(await notice.count(),0);
  await nav('hero');
  if(width===1180){
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.equal(await page.locator('#toast.show #undo').count(),1);
   assert.equal(await notice.count(),0);
  }else await notice.waitFor();
  assert.ok(await mark());
  assert.equal(await number.inputValue(),next);
  assert.equal(store.read().revision,initial+1);
  const hits=width===1180?[]:await notice.evaluate(async el=>{
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   if(el.classList.contains('biography-draft-mark'))return [];
   const a=el.getBoundingClientRect();
   return [...document.querySelectorAll('.play-heading,.play-hero-band,.hero-toolbar button,.sheet-numbers label')].filter(e=>{
    const b=e.getBoundingClientRect();
    return b.width&&b.height&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
   }).map(e=>e.id||e.className);
  });
  assert.deepEqual(hits,[]);
  await checkPannedKeyboard(page,number);
  await number.fill(old);
  assert.equal(await mark(),null);
  assert.equal(await notice.count(),0);
  await number.fill(next);
  assert.ok(await mark());
  await save.tap();
  await edit.waitFor();
  await page.reload();
  await edit.tap();
  assert.equal(await number.inputValue(),next);
  assert.equal(await mark(),null);
  await page.locator('#sheet-cancel').tap();
  assert.deepEqual(writes.slice(offset),[endpoint,endpoint]);
  assert.equal(store.read().revision,initial+2);
  console.log(width,'Magic return, draft indicator, explicit save and reload OK');
 }finally{release()}
}

async function checkSiblingUndo(page,store,width,writes){
 const endpoint='http://127.0.0.1:4337/api/character-biography';
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const number=page.locator('[data-sheet-number=initiative]');
 const story=page.locator('#hero-bio-input-backstory');
 const start=store.read().revision,offset=writes.length;
 for(const target of ['number','story','toolbar']){
  await edit.tap();
  const marker='Маяк '+width+' '+target;
  await story.fill(marker);
  const old=await number.inputValue();
  const value=old==='13'?'12':'13';
  let release;
  const gate=new Promise(done=>{release=done});
  await page.route(endpoint,async route=>{
   const response=await route.fetch();
   await gate;
   await route.fulfill({response});
  },{times:1});
  try{
   const done=page.waitForResponse(endpoint);
   await Promise.all([page.waitForRequest(endpoint),save.tap()]);
   const text=target==='story';
   const last=text?story:number;
   await last.focus();
   await page.keyboard.press('Control+A');
   await page.keyboard.type(text?'Port':value);
   await (target==='toolbar'?page.locator('#hero-jump-goals'):text?number:story).focus();
   release();
   await done;
   await page.locator('#sheet-save:not([aria-disabled=true])').waitFor();
   await last.focus();
   await page.keyboard.press('Control+z');
   assert.equal(await number.inputValue(),old,target);
   assert.equal(await story.inputValue(),marker,target);
   await page.keyboard.press('Control+y');
   assert.equal(await number.inputValue(),text?old:value);
   assert.equal(await story.inputValue(),text?'Port':marker);
   assert.equal(store.read().characterBiography.backstory,marker);
   await save.tap();
   await edit.waitFor();
   await page.reload();
   await edit.tap();
   assert.equal(await number.inputValue(),text?old:value);
   assert.equal(await story.inputValue(),text?'Port':marker);
   await page.locator('#sheet-cancel').tap();
  }finally{release()}
 }
 assert.deepEqual(writes.slice(offset),Array(6).fill(endpoint));
 assert.equal(store.read().revision,start+6);
 // The next render must not keep native input history across an authority
 // or workspace change. Only simulate the client state, never issue a write.
 await edit.tap();
 await story.fill('Только в первом черновике');
 const guards=await page.evaluate(()=>{
  const {can,contextKey}=SkazStorage;
  const fields=()=>Array.from(document.querySelectorAll('#main input[data-sheet-number], #main textarea[id^=hero-bio-input-]'));
  try{
   const first=fields();
   SkazStorage.can=key=>key!=='character'&&can(key);
   render();
   const revoked=first.every(e=>!e.isConnected)&&document.querySelector('#sheet-save')?.disabled;
   SkazStorage.can=can;
   render();
   const second=fields();
   SkazStorage.contextKey=()=>contextKey()+'-other';
   render();
   return [first.length>8,revoked,second.length>8,second.every(e=>!e.isConnected),fields().length];
  }finally{Object.assign(SkazStorage,{can,contextKey})}
 });
 assert.deepEqual(guards,[true,true,true,true,0]);
 assert.equal(writes.length,offset+6);
 console.log(width,'sibling undo, redo, toolbar, reload, permission and scope guards OK');
}

async function checkDelayedSave(page,store,width,writes){
 const endpoint='http://127.0.0.1:4337/api/character-biography';
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const initiative=page.locator('[data-sheet-number=initiative]');
 const story=page.locator('#hero-bio-input-backstory');
 const start=store.read().revision;
 const snapshot=field=>field.evaluate(async el=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const b=el.getBoundingClientRect();
  return {focus:document.activeElement===el,top:b.top,value:el.value,
   hit:el===document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)};
 });
 for(const partial of [false,true]){
  await edit.tap();
  const original=await initiative.inputValue();
  const sent='Маяк '+width+' '+partial;
  await story.fill(sent);
  if(partial)await initiative.fill('1');
  let release;
  const gate=new Promise(done=>{release=done});
  await page.route(endpoint,async route=>{
   const response=await route.fetch();
   await gate;
   await route.fulfill({response});
  },{times:1});
  try{
   const done=page.waitForResponse(endpoint);
   await Promise.all([page.waitForRequest(endpoint),save.tap()]);
   await initiative.focus();
   await page.keyboard.press('Control+A');
   await page.keyboard.type(partial?'-':'13');
   if(!partial)await page.keyboard.press('Shift+ArrowLeft');
   const viewport=page.viewportSize();
   if(width===320)await page.setViewportSize({width,height:212});
   const before=await snapshot(initiative);
   assert.ok(before.focus&&before.hit);
   release();
   await done;
   await page.locator('#sheet-save:not([aria-disabled=true])').waitFor();
   const after=await snapshot(initiative);
   assert.ok(after.focus&&after.hit&&Math.abs(after.top-before.top)<=1,JSON.stringify({width,before,after}));
   assert.equal(store.read().characterBiography.backstory,sent);
   const clear=await initiative.evaluate(el=>{
    const notice=document.querySelector('#toast.show[data-biography-status=unsent]');
    if(!notice)return false;
    const a=el.closest('label').getBoundingClientRect(),b=notice.getBoundingClientRect();
    return a.top>=b.bottom||a.bottom<=b.top||a.left>=b.right||a.right<=b.left;
   });
   assert.ok(clear,'Draft receipt covers the number or its label');
   // A number input has no selectionStart. Verify the actual next keystroke.
   await page.keyboard.type('2');
   assert.equal(await initiative.inputValue(),partial?'-2':'12');
   await page.setViewportSize(viewport);
   if(partial)await save.tap();
   else await page.locator('#sheet-cancel').tap();
   await edit.waitFor();
   await page.reload();
   await edit.tap();
   assert.equal(await initiative.inputValue(),partial?'-2':original);
   assert.equal(await story.inputValue(),sent);
   await page.locator('#sheet-cancel').tap();
  }finally{release()}
 }
 assert.deepEqual(writes,[endpoint,endpoint,endpoint]);
 assert.equal(store.read().revision,start+3);
 console.log(width,'delayed save, selection, partial negative number and cancel OK');
}

async function checkSectionTurn(page,store,writes){
 const {width,height}=page.viewportSize();
 const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
 const story=page.locator('#hero-bio-input-backstory'),goals=page.locator('#hero-bio-input-goals');
 const start=store.read().revision;
 const biography=('Дорога к северным огням.\n').repeat(24)+'Маяк '+width;
 const goal='Вернуться к маяку '+width;
 await edit.tap();
 await page.locator('#hero-jump-backstory').tap();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Control+A');
 await page.keyboard.insertText(biography);
 await page.keyboard.press('Control+End');
 await resizeVisibleArea(page,Math.floor(height*.6),36);
 await frame(page);
 await assertSheetFocus(story,'story with keyboard '+width);
 await page.setViewportSize({width:height,height:width});
 await resizeVisibleArea(page,Math.max(180,Math.floor(width*.56)),40);
 await frame(page);
 await assertSheetFocus(story,'rotated story '+width);
 await page.keyboard.press('Shift+Home');
 const range=await story.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
 assert.ok(range[0]<range[1]&&range[1]===biography.length);
 await page.locator('#hero-jump-goals').tap();
 await frame(page);
 const heading=page.locator('#hero-goals-heading');
 await assertSheetFocus(heading,'goals before keyboard closes '+width);
 await resizeVisibleArea(page,null,null);
 await frame(page);
 await assertSheetFocus(heading,'goals after keyboard closes '+width);
 await page.keyboard.press('Tab');
 await resizeVisibleArea(page,Math.max(180,Math.floor(width*.56)),40);
 await page.keyboard.press('Control+A');
 await page.keyboard.insertText(goal);
 await frame(page);
 await assertSheetFocus(goals,'goals with keyboard '+width);
 await page.setViewportSize({width,height});
 await resizeVisibleArea(page,null,null);
 await frame(page);
 await assertSheetFocus(goals,'return to goals '+width);
 assert.equal(await story.inputValue(),biography);
 assert.equal(await goals.inputValue(),goal);
 await page.locator('#hero-jump-backstory').press('Enter');
 await page.keyboard.press('Tab');
 await frame(page);
 await assertSheetFocus(story,'return to selection '+width);
 assert.deepEqual(await story.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),range);
 // Chromium may leave the bottom padding outside the textarea viewport.
 assert.ok(await story.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<=
  parseFloat(getComputedStyle(el).paddingBottom)+1),'selected last line hidden '+width);
 const corrected=biography.slice(0,range[0])+'Башня';
 await page.keyboard.insertText('Башня');
 assert.equal(await story.inputValue(),corrected);
 assert.equal(writes.length,0);
 await save.tap();
 await edit.waitFor();
 assert.equal(store.read().revision,start+1);
 assert.deepEqual(writes,['http://127.0.0.1:4337/api/character-biography']);
 await page.reload();
 await edit.tap();
 assert.equal(await story.inputValue(),corrected);
 assert.equal(await goals.inputValue(),goal);
 console.log(width,height,'backstory to goals, keyboard, one save and reload OK');
}

const sectionTurn=process.argv[3]==='--section-turn';
const away=process.argv[3]==='--away';
const delayed=away||process.argv[3]==='--delayed';
const retryBlocks=process.argv[3]==='--retry-blocks';
const textLimit=process.argv[3]==='--text-limit';
// Drive Chromium's editor rather than synthesizing DOM input events.
// This covers IME composition, not the physical Android keyboard.
async function checkComposition(page,store,writes){
 const before=store.read(),{width,height}=page.viewportSize();
 const edit=page.locator('#sheet-edit'),goals=page.locator('#hero-bio-input-goals');
 const number=page.locator('[data-sheet-number=initiative]');
 const cdp=await page.context().newCDPSession(page);
 const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const prefix='Найти ',suffix=' до ночи';
 const selectWord=async()=>{
  await goals.fill(prefix+'мост'+suffix);
  await goals.evaluate((el,start)=>el.setSelectionRange(start,start+4),prefix.length);
  await compose('ма');
  await compose('мая');
  assert.equal(await goals.inputValue(),prefix+'мая'+suffix);
 };
 try{
  await edit.tap();
  const next=await number.inputValue()==='14'?'12':'14';
  await number.fill(next);
  await selectWord();
  await compose('');
  assert.equal(await goals.inputValue(),prefix+suffix);
  await page.locator('#sheet-cancel').tap();
  await edit.waitFor();
  assert.deepEqual(store.read(),before);
  await edit.tap();
  await number.fill(next);
  await selectWord();
  await page.setViewportSize({width:height,height:width});
  await frame(page);
  assert.ok(await goals.evaluate(el=>el===document.activeElement));
  const word='маяк '+width;
  await cdp.send('Input.insertText',{text:word});
  const result=prefix+word+suffix;
  assert.equal(await goals.inputValue(),result);
  assert.deepEqual(await goals.evaluate(el=>[el.selectionStart,el.selectionEnd]),Array(2).fill((prefix+word).length));
  await page.keyboard.press('Control+z');
  assert.equal(await goals.inputValue(),prefix+'мост'+suffix);
  await page.keyboard.press('Control+y');
  assert.equal(await goals.inputValue(),result);
  assert.equal(writes.length,0);
  await page.locator('#sheet-save').tap();
  await edit.waitFor();
  assert.equal(store.read().revision,before.revision+1);
  await page.reload();
  await edit.tap();
  assert.equal(await goals.inputValue(),result);
  assert.equal(await number.inputValue(),next);
  assert.equal(writes.length,1);
  // Deliver an earlier save while a replacement candidate is still active.
  const endpoint='http://127.0.0.1:4337/api/character-biography';
  const save=page.locator('#sheet-save');
  const sent=prefix+'мост'+suffix;
  for(const field of [goals,number]){
   const numeric=field===number;
   if(numeric){
    await edit.tap();
    await number.fill('13');
   }else await goals.fill(sent);
   const writesBefore=writes.length;
   const gate=Promise.withResolvers();
   await page.route(endpoint,async route=>{
    const response=await route.fetch();
    await gate.promise;
    await route.fulfill({response});
   },{times:1});
   try{
    await Promise.all([page.waitForRequest(endpoint),save.tap()]);
    await field.tap();
    if(numeric)await page.keyboard.press('Control+a');
    else await goals.evaluate((el,start)=>el.setSelectionRange(start,start+4),prefix.length);
    await compose(numeric?'13':'мост');
    const done=page.waitForResponse(endpoint);
    gate.resolve();
    await done;
    await page.locator('#sheet-edit, #sheet-save:not([aria-disabled=true])').first().waitFor();
    await frame(page);
    if(width===320&&process.env.SKAZ_QA_CAPTURE){
     await page.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,numeric?'sheet-ime-number.png':'sheet-ime.png')});
    }
    assert.ok(await save.isVisible(),'An identical candidate must not close the editor');
    assert.equal(store.read().characterBiography.goals,numeric?prefix+'башню'+suffix:sent);
    assert.equal(store.read().characterStats.initiative,numeric?13:Number(next));
    assert.equal(await field.inputValue(),numeric?'13':sent);
    assert.equal(await save.getAttribute('aria-description'),null);
    assert.equal(await page.locator('#toast.show[data-biography-status=unsent]').count(),0);
    assert.ok(await field.evaluate(el=>el===document.activeElement));
    await cdp.send('Input.insertText',{text:numeric?'-2':'башню'});
    assert.equal(await field.inputValue(),numeric?'-2':prefix+'башню'+suffix);
    assert.equal(await save.getAttribute('aria-description'),'Есть несохранённые изменения');
    assert.equal(writes.length,writesBefore+1);
    await save.tap();
    await edit.waitFor();
    assert.equal(store.read().characterBiography.goals,prefix+'башню'+suffix);
    assert.equal(store.read().characterStats.initiative,numeric?-2:Number(next));
    assert.equal(writes.length,writesBefore+2);
    assert.equal(store.read().revision,before.revision+writes.length);
   }finally{gate.resolve()}
  }
  console.log(width,height,'IME cancel, rotate, undo, redo, reload and delayed text and number receipts OK');
 }finally{await cdp.detach()}
}
const ime=process.argv[3]==='--ime';
const tabOrder=process.argv[3]==='--tab-order';
const toolbar=ime||tabOrder||sectionTurn||process.argv[3]==='--sheet-toolbar';
const allBlocks=toolbar||textLimit||retryBlocks||process.argv[3]==='--all-blocks';
const large=process.argv[(delayed||allBlocks)?4:3]==='--large-type';
const sizes=tabOrder?[[520,300,'coal'],[320,568,'polar'],[820,1180,'atlas'],[1180,820,'polar'],[1512,982,'coal']]
 :ime||sectionTurn?[[320,568,'coal'],[390,844,'polar'],[800,1280,'atlas'],[1280,800,'coal']]
 :toolbar?[[1861,889,'coal'],[1280,800,'polar'],[800,1280,'atlas']]
 :[...(textLimit?[[320,212,'polar'],[568,320,'coal']]:[]),[320,568,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[1512,982,'polar']];
const store=createFieldFixture({classAdvancement:toolbar});
const server=createApp(store,{classAdvancement:toolbar});
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:large?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 if(large&&!delayed&&!allBlocks){
  for(const [width,height,theme] of [[320,212,'polar'],[375,260,'atlas'],[568,320,'coal'],[420,420,'atlas'],[320,568,'polar']]){
   await checkNumberErrors(browser,width,height,theme);
  }
 }else for(const [width,height,theme] of sizes){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  const field=id=>page.locator('#hero-bio-input-'+id);
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  if(delayed||allBlocks){
   if(ime)await checkComposition(page,store,writes);
   else if(tabOrder)await checkTabOrder(page,store,writes);
   else if(sectionTurn)await checkSectionTurn(page,store,writes);
   else if(textLimit)await checkTextLimit(page,store,writes);
   else if(allBlocks){
    // Exercise both delivery outcomes with and without a reload.
    const retry=retryBlocks?{delivered:width===320||width===1512,reload:width===820||width===1512}:null;
    await checkAllBlocks(page,store,writes,retry);
   }
   else if(away){
    await checkTrimmedReply(page,store,width,writes);
    await checkAwayReceipt(page,store,width,writes);
   }
   else{
    await checkDelayedSave(page,store,width,writes);
    await checkSiblingUndo(page,store,width,writes);
   }
   assert.deepEqual(errors,[]);
   await page.close();
   continue;
  }
  const start=store.read();
  await edit.tap();
  assert.equal(await page.locator('.hero-biography textarea').count(),8);
  assert.equal(await page.locator('[data-sheet-number]').count(),9);
  await field('alignment').fill('Нейтральное');
  await field('goals').fill('Мост '+width);
  await field('backstory').fill('Север\nГавань');
  const str=page.locator('[data-sheet-number=str]');
  const next=Number(await str.inputValue())===15?16:15;
  await str.fill('');
  await page.locator('#hero-jump-backstory').press('Enter');
  await save.tap();
  await page.locator('#toast').filter({hasText:'Сила'}).waitFor();
  assert.doesNotMatch(await page.locator('#toast').innerText(),/9007199254740991/);
  assert.equal(writes.length,0);
  assert.equal(store.read().revision,start.revision);
  assert.equal(await field('goals').inputValue(),'Мост '+width);
  assert.ok(await str.evaluate(el=>el===document.activeElement),'Type the correction without refocusing');
  await page.keyboard.type(String(next));
  await save.tap();
  await edit.waitFor();
  assert.equal(store.read().revision,start.revision+1);
  assert.equal(store.read().characterStats.abilities.str,next);
  assert.equal(store.read().characterBiography.goals,'Мост '+width);
  assert.equal(store.read().characterBiography.backstory,'Север\nГавань');
  await page.reload();
  await edit.press('Enter');
  assert.equal(await field('goals').inputValue(),'Мост '+width);
  await field('goals').fill('Сбросить');
  await str.fill('1');
  await page.locator('#sheet-cancel').press('Enter');
  await edit.waitFor();
  assert.equal(writes.length,1);
  assert.equal(store.read().revision,start.revision+1);
  assert.equal(await page.locator('#hero-block-goals p').innerText(),'Мост '+width);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,height,theme,'one save, reload, cancel OK');
 }
}finally{
 await browser.close();server.closeAllConnections();server.close();store.close();
}
