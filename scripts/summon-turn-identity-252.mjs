import assert from 'node:assert/strict';
import {join} from 'node:path';

// Both editors put the field name in the first text node of its label.
export async function assertLabelClearance(field){
 const gap=await field.evaluate(input=>{
  const label=input.labels[0],range=document.createRange();
  range.selectNodeContents(label.firstChild);
  const css=getComputedStyle(input);
  const width=parseFloat(css.outlineWidth);
  const outline=parseFloat(css.outlineOffset)+width;
  return input===document.activeElement&&input.matches(':focus-visible')&&
   width>0&&css.outlineStyle!=='none'&&css.outlineStyle!=='hidden'&&outline>0?
   input.getBoundingClientRect().top-range.getBoundingClientRect().bottom-outline:null;
 });
 assert.ok(gap!==null&&gap>=2,'space between label and focus outline: '+gap);
}

// Run while both summons share a name. The label alone cannot identify the actor.
async function checkActorNavigation(page,manager,tap,frame,verify){
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 const original=page.viewportSize();
 const story=page.locator('#hero-bio-input-backstory');
 const cursor=()=>story.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]);
 const allies=page.locator('#hero-allies-heading');
 let draft;
 const resize=async(width,height)=>{await page.setViewportSize({width,height});await frame(page)};
 const hit=el=>{
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 };
 for(const [w,h] of [[1512,982],[1180,820],[820,1180],[390,844],[320,568]]){
  await resize(w,h);
  for(const [route,icon] of [['hero','helmet'],['spells','magic'],['people','people']]){
   const people=route==='people';
   let target=nav.locator(people?'[data-campaign-people-shortcut]':'[data-page='+route+']');
   if(people&&(w<1320||h<900)){
    await tap(nav.locator('[data-page=campaign]'));
    target=page.locator('.campaign-sections button[data-target=people]');
   }
   await target.waitFor();
   assert.ok(await target.locator('[data-ui-icon='+icon+'] svg').isVisible(),route);
   await tap(target);
   const back=people?page.getByRole('button',{name:'Вернуться в игру',exact:true}):nav.locator('[data-page=play]');
   const destination=page.locator(people?'.campaign-sections button[data-target=people][aria-current=page]':'body[data-page='+route+']');
   await destination.waitFor();
   if(route==='hero'){
    // A summon is active, but the unsaved biography belongs to the hero.
    await tap(page.locator('#hero-jump-backstory'));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'hero-backstory-heading');
    if(!draft){
     await page.locator('#sheet-edit').press('Enter');
     await story.fill('Встретили двух сов у маяка.\n'.repeat(12));
     await story.press('Control+Home');
     for(let i=0;i<5;i++)await story.press('ArrowDown');
     await story.press('Shift+End');
     draft=await cursor();
     assert.ok(draft[2]>draft[1]);
    }else assert.deepEqual(await cursor(),draft);
    await tap(page.locator('#hero-jump-allies'));
   }
   await back.waitFor();
   await resize(h,w);
   await destination.waitFor();
   if(route==='hero'){
    assert.ok(await allies.evaluate(hit),'allies visible after rotation '+h);
    assert.ok(await allies.evaluate(n=>n===document.activeElement),'allies focused after rotation '+h);
    assert.deepEqual(await cursor(),draft);
   }
   await tap(back);
   await page.locator('body[data-page=play]').waitFor();
   await verify();
   assert.ok(await manager.evaluate(hit),'switcher reachable on return from '+route+' at '+h);
   await resize(w,h);
   await verify();
  }
 }
 await resize(original.width,original.height);
 console.log('15 rotated returns via sheet, magic and people with biography selection OK');
}

// Uses a fresh browser context from verify-summon-list-252.mjs.
// A tap that opened the empty roster must not hit a cycling arrow once
// the first creature exists. Use the same screen coordinates, not a locator.
async function rosterTargets(page,manager,frame,previous,sizes=[[1000,720],[1180,820],[1512,982]]){
 const viewport=page.viewportSize(),targets=[];
 for(const [width,height] of sizes){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await frame(page);
  const box=await manager.boundingBox();
  assert.ok(box&&box.width>=44&&box.height>=44);
  targets.push(box);
  if(!previous)continue;
  const before=previous[targets.length-1];
  assert.deepEqual(box,before,'roster moved at '+width);
  await page.touchscreen.tap(before.x+before.width/2,before.y+before.height/2);
  await page.locator('#play-summon-dialog').waitFor();
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await manager.evaluate(el=>document.activeElement===el));
 }
 await page.setViewportSize(viewport);await frame(page);
 return targets;
}

// Representative phone and tablet viewports. Rotation changes the roster parent.
export async function checkRoster({page,l,manager,tap,add,id},frame){
 const sizes=[[412,915],[820,1180],[1180,820]];
 await tap(l('#play-battle-toggle'));
 const before=await rosterTargets(page,manager,frame,null,sizes);
 const first=await add(1,'Страж');
 assert.ok(first);
 await rosterTargets(page,manager,frame,before,sizes);
 assert.equal(await id(),first);
 await tap(l('#play-remove-active-summon'));
 await tap(l('#play-confirm-remove-summon'));
 assert.equal(await id(),null);
 await rosterTargets(page,manager,frame,before,sizes);
 console.log('Polar: roster targets, rotation, removal and focus OK');
 await page.close();
}

// Compare document positions even when a short landscape window scrolls
// to the arrows. The roster and its turn balances stay unchanged.
async function checkCompactTurnPositions(page,l,id,tap,frame,first,second){
 const viewport=page.viewportSize();
 const positions=()=>page.evaluate(()=>{
  if(document.querySelector('.play-actor-measure'))throw Error('actor measurement remained in the sheet');
  return ['attack','action','bonus','reaction'].map(kind=>{
   const rect=document.querySelector('#play-turn-'+kind).getBoundingClientRect();
   return [Math.round(rect.left+scrollX),Math.round(rect.top+scrollY)];
  });
 });
 for(const [width,height] of [[320,568],[568,320],[744,1133],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  const expected=await positions();
  for(const target of [null,first,second]){
   await tap(l('#play-actor-next'));
   assert.equal(await id(),target);
   assert.deepEqual(await positions(),expected,'turn buttons moved at '+width);
  }
  await tap(l('#play-actor-next'));
  assert.equal(await id(),null);
  await page.setViewportSize({width:1180,height:820});await frame(page);
  assert.equal(await l('.play-screen').evaluate(el=>el.style.getPropertyValue('--play-actor-floor')),'');
  await tap(l('#play-actor-prev'));
  assert.equal(await id(),second);
 }
 await page.setViewportSize(viewport);await frame(page);
}

export async function checkTurnIdentity({page,l,manager,list,id,tap,add},dir,frame){
 const kinds=['attack','action','bonus','reaction'];
 const counts=async expected=>{
  for(const [index,kind] of kinds.entries()){
   const button=l('#play-turn-'+kind);
   assert.equal(await button.locator('[data-turn-remaining]').innerText(),String(expected[index]),kind);
   assert.equal(await button.getAttribute('data-spent'),String(expected[index]===0),kind+' icon');
  }
 };
 const editor=async(kind,label)=>{
  await tap(l('#play-turn-'+kind));
  assert.equal(await l('#play-turn-actor').innerText(),label+' · ручной счётчик');
  assert.equal(await l('#play-turn-form input[aria-describedby=play-turn-actor]').count(),2);
 };
 const set=async (remaining,maximum,label)=>{
  for(const [index,kind] of kinds.entries()){
   await editor(kind,label);
   await l('#play-turn-form [name=remaining]').fill(String(remaining[index]));
   await l('#play-turn-form [name=maximum]').fill(String(maximum[index]));
   await tap(l('#play-turn-form button[type=submit]'));
  }
  await counts(remaining);
 };
 const reload=async()=>{await page.reload();await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const pick=async n=>{await tap(manager);await tap(list.nth(n))};
 const base=[1,1,1,1],hero=[3,0,2,1],heroMax=[2,2,0,1];
 const secondTurn=[0,5,0,2],secondMax=[4,0,3,9999];
 await tap(l('#play-battle-toggle'));
 await set(hero,heroMax,'Герой · Мирен Таль');
 const targets=await rosterTargets(page,manager,frame);
 const first=await add(1,'Страж');
 await rosterTargets(page,manager,frame,targets);
 assert.equal(await id(),first);
 const firstTurn=[4,0,2,1];
 await set(firstTurn,[9,9,9,9],'Призыв Страж');
 const second=await add(2,'Страж',9999,9999);
 assert.equal(await l('.play-hp-current').innerText(),'9999');
 assert.ok(first&&second&&first!==second,'two distinct summon IDs');
 await checkCompactTurnPositions(page,l,id,tap,frame,first,second);
 await editor('reaction','Призыв №2 · Страж');
 await page.screenshot({path:join(dir,'second.png')});
 await page.keyboard.press('Escape');await frame(page);
 await set(secondTurn,secondMax,'Призыв №2 · Страж');
 await reload();assert.equal(await id(),second);await counts(secondTurn);
 await tap(l('#play-actor-prev'));assert.equal(await id(),first);
 const verifyFirst=async()=>{
  assert.equal(await id(),first);
  await counts(firstTurn);
  assert.equal(await l('.play-hp-current').innerText(),'1');
  assert.equal(await l('#play-round-label').innerText(),'1');
 };
 await checkActorNavigation(page,manager,tap,frame,verifyFirst);
 await reload();await verifyFirst();
 await tap(l('#play-remove-active-summon'));await tap(l('#play-confirm-remove-summon'));
 await counts(hero);
 await pick(1);assert.equal(await id(),second);await counts(secondTurn);
 const third=await add(2,'Страж');
 assert.ok(third&&third!==first&&third!==second);
 await counts(base);
 await reload();
 await tap(l('#play-next-round'));await counts(base);
 await pick(0);await counts(heroMax);
 await pick(1);assert.equal(await id(),second);await counts(secondMax);
 await reload();assert.equal(await id(),second);await counts(secondMax);
 console.log('four counters after deletion, replacement, reload, next round OK');
 await editor('reaction','Призыв №1 · Страж');
 const remaining=l('#play-turn-form [name=remaining]');
 const maximum=l('#play-turn-form [name=maximum]');
 for(const [width,height] of [[820,580],[320,240],[390,288],[700,212],[1180,360]]){
  await page.setViewportSize({width,height});await frame(page);
  await tap(remaining);
  await assertLabelClearance(remaining);
  await page.keyboard.press('Tab');await frame(page);
  await assertLabelClearance(maximum);
 }
 await page.keyboard.press('Escape');await frame(page);
 for(const [width,height] of [[320,568],[390,844],[700,320],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  const reaction=l('#play-turn-reaction');
  await reaction.scrollIntoViewIfNeeded();
  const [client,scroll,over,bottom,hit]=await reaction.evaluate(el=>{
   const r=el.getBoundingClientRect(),value=el.querySelector('strong').getBoundingClientRect();
   return [el.clientWidth,el.scrollWidth,Math.round(value.right-r.right),Math.round(r.bottom),el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
  });
  assert.ok(client>=scroll&&over<=0&&bottom<=height&&hit,'reaction fits at '+width);
  await page.screenshot({path:join(dir,'turn-'+width+'.png')});
 }
 await page.close();
}
