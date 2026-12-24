import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const options=process.argv.slice(3);
const replay=options.includes('--note-replay');
const large=options.includes('--large-type'),last=replay||options.includes('--last-slot');
const lateMenu=replay||options.includes('--late-menu');
if((lateMenu&&!last)||!process.argv[2]||options.some(option=>!['--large-type','--last-slot','--late-menu','--note-replay'].includes(option)))throw Error('Usage: node scripts/verify-bound-slot-marks-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--last-slot [--late-menu] | --note-replay]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const flags={classAdvancement:true,multiclassRead:true,multiclassWrites:true};
const store=openStore(':memory:',flags);
const userId='qa-markers-owner';
const publicOrigin='https://fixture.invalid';
const sessions={authenticate:()=>userId,check:()=>userId,login(){throw Error('No login on fixture')},logout(){}};
const server=createApp(store,{...flags,individualWrites:true,publicOrigin,sessions});
const origin='http://127.0.0.1:4337';
const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
const counters=[
 {id:'shared-second',name:'Общие 2',current:last?1:2,max:3},
 {id:'pact-second',name:'Договор 2',current:last?1:2,max:2},
 {id:'other-feature',name:'Аркан',current:1,max:2}
];
const classes=['wizard','warlock'].map(classId=>({classId,level:3}));
const slotBindings=['shared','pact'].map(pool=>({pool,circle:2,counterId:pool+'-second'}));
try{
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {characterId}=store.read().context;
 store.saveCharacterSheet(command({characterId,sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник 3 / Колдун 3',subclass:'',level:6,counters}}));
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Тестовый владелец',campaignId:store.read().context.campaignId,characterId});
 const view=store.forUser(userId,'qa-markers',{write:true});
 const update=fields=>({version:1,characterId,mutationId:randomUUID(),expectedRevision:view.read().revision,...fields});
 view.confirmMulticlass(update({classes,firstClassId:'wizard'}));
 for(const binding of slotBindings)view.bindMulticlassSlot(update(binding));
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
 const browser=await chromium.launch({...engine,args:large?['--blink-settings=minimumFontSize=24']:[]});
 try{
  // Fourth value: exhausted-group filter expected on the rotated Quick Access screen.
  const profiles=[[820,1180,'coal',true],[1180,820,'atlas',false],[390,844,'polar',false]];
  if(last&&!lateMenu)profiles.push([744,1133,'atlas',true],[720,999,'polar',false],[720,1000,'coal',true]);
  if(lateMenu)profiles.push([320,568,'coal',false],[568,320,'atlas',false],[844,390,'polar',false]);
  for(const [width,height,theme,wideAfterRotation] of profiles){
   const page=await browser.newPage({viewport:{width,height},hasTouch:true});
   page.setDefaultTimeout(6000);
   try{
    await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
    let pending;
    const requests=[];
    await page.route(origin+'/api/**',async route=>{
     const request=route.request(),headers=request.headers();
     if(request.method()!=='POST'||headers.origin!==origin)return route.continue();
     const change=request.url()===origin+'/api/resources/change'?request.postDataJSON():null;
     if(replay&&change)requests.push(change);
     const response=await route.fetch({headers:{...headers,origin:publicOrigin},maxRedirects:0});
     if(pending&&change?.resource?.counterId===pending.counterId){
      const gate=pending;
      pending=null;
      gate.saved.resolve(response.status());
      await gate.release.promise;
      if(replay)return route.abort('failed');
     }
     await route.fulfill({response});
    });
    const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
    const check=async(tab,counts)=>{
     await page.goto(origin+'/#'+tab);await ready();
     const root=page.locator(tab==='play'?'#quick-resource-list':'.magic-resources');
     await root.locator('.tracker-mark').first().waitFor({state:'attached'});
     if(tab==='play'&&counts[0]===0){
      const filter=page.locator('#quick-filter-exhausted');
      const shared=root.locator('[data-counter-id="shared-second"]').first();
      assert.ok(await root.locator('[data-counter-id="pact-second"]').first().isVisible());
      assert.deepEqual(page.viewportSize(),{width:height,height:width});
      assert.equal(await filter.isVisible(),wideAfterRotation,'empty group filter after rotation');
      if(wideAfterRotation){
       assert.equal(await shared.isVisible(),false);
       await filter.tap();
       assert.equal(await filter.getAttribute('aria-pressed'),'true');
      }
     }
     const colors=[];
     for(const [i,c] of counters.entries()){
      const marks=root.locator('[data-counter-id="'+c.id+'"] .tracker-mark');
      if(i===2&&tab==='spells'){assert.equal(await marks.count(),0);continue}
      await marks.first().waitFor();
      const states=await marks.evaluateAll(nodes=>nodes.map(el=>{
       const style=getComputedStyle(el);
       return {circle:style.borderRadius==='50%',filled:style.backgroundColor===style.borderTopColor,color:style.borderTopColor};
      }));
      assert.equal(states.length,c.max);
      assert.equal(states.filter(s=>s.filled).length,counts[i],tab+' '+c.id+' visible fill');
      assert.ok(states.every(s=>s.circle===(i<2)&&s.color!=='rgba(0, 0, 0, 0)'));
      if(i<2)colors.push(states[0].color);
     }
     return colors;
    };
    const before=view.read(),full=counters.map(c=>c.current);
    const colors=await check('play',full);
    await page.emulateMedia({forcedColors:'active'});
    await check('spells',full);
    for(const [index,binding] of slotBindings.entries()){
     if(replay&&index===0)continue;
     const from=lateMenu||index?'play':'spells',to=from==='play'?'spells':'play';
     await check(from,full);
     const target=page.locator('[data-counter-id="'+binding.counterId+'"][data-counter-delta="-1"]').first();
     const revision=view.read().revision;
     const spent=full.map((n,i)=>n-Number(i===index));
     if(lateMenu){
      const gate={counterId:binding.counterId,saved:Promise.withResolvers(),release:Promise.withResolvers()};
      pending=gate;
      const note=page.locator('.quick-tools[open] #quick-note');
      const suffix=replay?' '+width:'';
      const draft=page.locator('#quick-note-body');
      const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      const checkNote=async()=>{
       await frame();
       assert.ok(await note.evaluate(el=>document.activeElement===el),'menu focus');
       assert.ok(await note.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
       }),'menu center unobstructed');
       const rect=await note.boundingBox();
       assert.ok(rect.y>=0&&rect.y+rect.height<=page.viewportSize().height,JSON.stringify({rect,width,height,index}));
      };
      let timer;
      try{
       await target.tap();
       const status=await Promise.race([gate.saved.promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('missing slot response')),4000);
       })]);
       assert.equal(status,200);
       const saved=view.read();
       assert.equal(saved.revision,revision+1);
       assert.deepEqual(saved.characterSheet.counters.map(c=>c.current),spent);
       await page.locator('#quick-tools-toggle').tap();
       for(let step=0;step<8&&!await note.evaluate(el=>document.activeElement===el);step++)await page.keyboard.press('Tab');
       await checkNote();
       if(index===1){
        await page.keyboard.press('Enter');
        await draft.waitFor();
        await page.keyboard.insertText('Лс у реки'+suffix);
        await page.keyboard.press('Home');
        await page.keyboard.press('ArrowRight');
       }
       await page.setViewportSize({width:height,height:width});
       if(index===0)await checkNote();
       else await frame();
      }finally{clearTimeout(timer);gate.release.resolve()}
      if(replay)await page.locator('#resource-send:not([aria-disabled])').waitFor({state:'attached'});
      else await ready();
      if(index===1){
       assert.ok(await draft.evaluate(el=>document.activeElement===el),'draft focus');
       await page.keyboard.insertText('е');
       assert.equal(await draft.inputValue(),'Лес у реки'+suffix);
       await page.keyboard.press(replay?'Enter':'Escape');
       await draft.waitFor({state:'hidden'});
      }
      if(replay){
       await ready();
       await checkNote();
       const notice=page.locator('#toast.show[data-position="top"]');
       assert.ok(await notice.isVisible(),'visible confirmation at the top');
       const visible=await note.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const panel=el.closest('.quick-tools-panel').getBoundingClientRect();
        const toast=document.querySelector('#toast.show').getBoundingClientRect();
        return {
         clipped:r.top<panel.top||r.bottom>panel.bottom,
         covered:toast.bottom>r.top&&toast.top<r.bottom&&toast.left<r.right&&toast.right>r.left
        };
       });
       assert.deepEqual(visible,{clipped:false,covered:false},'note return '+width);
       assert.equal(requests.length,3);
       assert.deepEqual(requests[1],requests[0]);
       assert.equal(requests[2].resource.kind,'note');
       assert.equal(requests[2].expectedRevision,revision+1);
       await page.reload();await ready();
       const saved=view.read();
       assert.equal(saved.revision,revision+2);
       assert.deepEqual(saved.state.notes.slice(0,-1),before.state.notes);
       assert.equal(saved.state.notes.at(-1).text,'Лес у реки'+suffix);
       await page.locator('[data-play-recent]').getByText('Лес у реки'+suffix,{exact:true}).waitFor();
      }else{
       await checkNote();
       await page.keyboard.press('Escape');
       assert.ok(await page.locator('#quick-tools-toggle').evaluate(el=>el===document.activeElement));
      }
     }else{
      await target.tap();await ready();
      await page.setViewportSize({width:height,height:width});
     }
     assert.deepEqual(view.read().characterSheet.counters.map(c=>c.current),spent);
     await check(to,spent);
     // A saved note is a newer command, so restore this fixture's slot manually.
     const restore=replay?'.magic-resources [data-counter-id="pact-second"][data-counter-delta="1"]':'#toast.show #undo';
     await page.locator(restore).first().tap();await ready();
     await page.setViewportSize({width,height});
     await check(from,full);
    }
    await page.emulateMedia({forcedColors:'none'});
    assert.deepEqual(await check('spells',full),colors);
    const after=view.read();
    assert.equal(after.revision,before.revision+(replay?3:4));
    assert.deepEqual(after.characterSheet.counters,before.characterSheet.counters);
    console.log(width,height,theme,replay?'replay':last?'last':'regular','OK');
   }finally{await page.close()}
  }
 }finally{await browser.close()}
}finally{
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
