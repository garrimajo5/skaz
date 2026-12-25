import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
if(!process.argv[2])throw Error('Usage: node scripts/verify-wallet-retry-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>(await (await fetch(origin+'/api/workspace')).json());
const profiles=[[700,212,false],[320,212,true],[820,1180,true],[390,844,false]];
for(const [width,height,touch] of profiles)await checkRetry(width,height,touch);

async function checkRetry(width,height,touch){
const f=createQuickAccessFixture({coinWalletWrites:true,campaignPeople:true});
try{
 await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const b=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:touch?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
 try{
  const p=await b.newPage({viewport:{width:1180,height:820},hasTouch:true});
  p.setDefaultTimeout(5000);
  const l=sel=>p.locator(sel),frame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const focused=async id=>{
   const info=await p.evaluate(()=>{
    const e=document.activeElement,r=e.getBoundingClientRect();
    return {id:e.id,hit:e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
   });
   assert.deepEqual(info,{id,hit:true});
  };
  const initial=await read();
  await p.goto(origin+'/#play');
  await l('#sync-status[data-status=ready]').waitFor();
  await l('#workspace-wallet').tap();
  await l('#inventory-wallet').waitFor();await frame();await focused('inventory-wallet');
  await l('#workspace-wallet').tap();
  await l('[data-wallet-coin=sp]').tap();
  await l('[data-wallet-kind=spend]').tap();
  const amount=l('#wallet-operation-amount');
  await amount.fill('3');
  const sent=[];
  await p.route('**/api/workspace',async route=>{
   if(route.request().method()==='GET')return route.continue();
   sent.push(route.request().postDataJSON().mutationId);
   if(sent.length>1)return route.continue();
   const response=await route.fetch();
   assert.ok(response.ok());
   await route.abort('failed');
  });
  await amount.press('Enter');
  const retry=l('#wallet-operation-retry');
  await retry.waitFor();await frame();
  const paid=await read();
  assert.equal(paid.revision,initial.revision+1);
  assert.equal(paid.state.gold,initial.state.gold-1);
  assert.deepEqual(paid.state.coins,{cp:0,sp:2,ep:1,pp:0});
  await p.setViewportSize({width,height});await frame();
  if(touch)await retry.tap();
  else{
   await retry.focus();
   await p.keyboard.down('Enter');
  }
  try{
   await l('#wallet-operation-status').getByText('Кошелёк сохранён').waitFor();await frame();
   await focused('wallet-operation-submit');
   // The retry button disappears after success. Holding Enter must not pay again.
   if(!touch)for(let i=0;i<3;i++){await p.keyboard.down('Enter');await frame();}
  }finally{if(!touch)await p.keyboard.up('Enter');}
  const replay=await read();
  assert.equal(sent.length,2);
  assert.ok(sent[0]&&sent[0]===sent[1]);
  assert.equal(replay.revision,paid.revision);
  assert.deepEqual(replay.state.coins,paid.state.coins);
  assert.equal(replay.state.gold,paid.state.gold);
  await focused('wallet-operation-submit');
  await p.keyboard.press('Escape');await frame();
  await focused('workspace-wallet');
  await p.reload();
  await l('#sync-status[data-status=ready]').waitFor();
  assert.match(await l('#workspace-wallet').getAttribute('aria-label'),/123,7 зм.*Изменить остатки/);
  assert.equal((await read()).revision,paid.revision);
  console.log(width,height,touch?'tap':'Enter','single charge, focus, reload OK');
 }finally{await b.close()}
}finally{await f.stop()}
}
