import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:['--blink-settings=minimumFontSize=24']});
try{
 for(const [width,height,theme] of [[390,844,'polar'],[568,320,'coal'],[820,1180,'atlas']]){
  const fixture=createQuickAccessFixture({campaignPeople:true});
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const p=await browser.newPage({viewport:{width,height},hasTouch:true});
  try{
   p.setDefaultTimeout(5000);
   await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   const ready=()=>p.locator('#sync-status[data-state=ready]').waitFor();
   await p.goto(origin+'/#hero');await ready();
   const before=await read();const edit=p.locator('#edit-stats');
   await edit.press('Enter');
   const str=p.locator('#stats-str');
   await str.fill('31');
   await p.locator('#stats-form button[type=submit]').click();
   await p.locator('[data-rule-agree]').first().check();
   await p.locator('[data-rule-note]').first().fill('Дар великана');
   const submit=p.locator('#stats-warning-save');
   await submit.focus();
   if(process.argv[3])await p.screenshot({path:resolve(process.argv[3],'stat-'+width+'.png')});
   const ids=[],url=origin+'/api/character-stats';
   p.on('request',r=>{if(r.url()===url)ids.push(r.postDataJSON().mutationId)});
   await p.route(url,async route=>{const reply=await route.fetch();assert.equal(reply.status(),200);await route.abort('failed')},{times:1});
   await submit.press('Enter');await p.locator('#sync-status[data-state=problem]').waitFor();
   assert.equal((await read()).revision,before.revision+1);
   await p.reload();await p.locator('#sync-retry').waitFor({state:'attached'});
   await p.locator('#session-menu-trigger').click();await p.locator('#sync-retry').click();await ready();
   const after=await read();assert.equal(after.revision,before.revision+1);
   assert.ok(ids[0]);assert.deepEqual(ids,[ids[0],ids[0]]);
   assert.deepEqual(after.state.slots,before.state.slots);assert.equal(after.state.concentration,before.state.concentration);
   assert.equal(after.characterStats.abilities.str,31);
   assert.equal(after.characterStats.ruleAcknowledgements.find(x=>x.key==='ability:str').note,'Дар великана');
   await edit.press('Enter');assert.equal(await str.inputValue(),'31');
   await str.fill('18');await p.locator('#stats-form button[type=submit]').click();
   await p.locator('#dialog').waitFor({state:'hidden'});await ready();
   const corrected=await read();assert.equal(corrected.characterStats.abilities.str,18);
   assert.ok(!corrected.characterStats.ruleAcknowledgements?.some(x=>x.key==='ability:str'));
   assert.equal(corrected.revision,before.revision+2);
   console.log(width,theme,'single save, exact replay, no slot or concentration change, note retained then cleared at 18');
  }finally{await p.close();await fixture.stop()}
 }
}finally{await browser.close()}
