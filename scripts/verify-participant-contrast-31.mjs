import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [playwrightPackage,output]=process.argv.slice(2);
if(!playwrightPackage||!output)throw Error('Usage: node scripts/verify-participant-contrast-31.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR');
mkdirSync(output,{recursive:true});
const require=createRequire(resolve(playwrightPackage));
const {chromium,expect}=require('playwright/test');
const load=path=>import(pathToFileURL(join(process.cwd(),path)).href);
const {openStore}=await load('server/store.mjs');
const {createApp}=await load('server/app.mjs');
const browser=await chromium.launch({channel:'msedge'});
const base='http://127.0.0.1:4337';
const userId='qa-code-'+('a'.repeat(65))+'-finish';
const auditSource=readFileSync(join(process.cwd(),'scripts','browser-theme-audit.js'),'utf8');
const profiles=['polar','coal','atlas'].flatMap(theme=>[
 {theme,forced:false,view:{width:700,height:212}},
 {theme,forced:true,view:{width:320,height:568}},
]);
const results=[];
let failed=false;
const ids=['members-status','member-code','member-new-role','member-add-review','members-confirm','members-back','members-load-retry',
 'account-code-value','account-code-select','account-code-status','session-menu-state','data-settings'];
const tick=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function focus(page,selector){
 const target=page.locator(selector);
 await target.scrollIntoViewIfNeeded();
 await target.focus();
 await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
 await expect(target).toBeFocused();
}
try{
 for(const profile of profiles){
  const store=openStore(':memory:');
  const before=store.read(), writes=[];
  const {campaignId,characterId}=before.context;
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Тестовый владелец',campaignId,characterId});
  const readOnly={authenticate:()=>userId,check:()=>userId,login(){throw Error('Read-only test fixture');},logout(){}};
  const app=createApp(store,{publicOrigin:'https://synthetic.skaz.invalid',sessions:readOnly,individualWrites:true});
  let page;
  const samples=[];
  try{
   await new Promise((ok,fail)=>{app.once('error',fail);app.listen(4337,'127.0.0.1',ok)});
   page=await browser.newPage({viewport:profile.view});
   page.setDefaultTimeout(7500);
   page.on('request',req=>{if(req.method()==='POST')writes.push(req.postDataJSON());});
   if(profile.forced)await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
   await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
   await page.goto(base+'/#play');
   await expect(page.locator('#sync-status')).toHaveAttribute('data-status','ready');
   await page.addScriptTag({content:auditSource});
   const samplesOf=async phase=>{
    await tick(page);
    const audit=await page.evaluate(ids=>{
      const audit=window.auditSkazTheme();
      return {labels:audit.rows.filter(row=>ids.includes(row.id)),fields:audit.fields.filter(row=>ids.includes(row.id)),
       focus:audit.focus,controls:audit.controls.filter(row=>ids.includes(row.id))};
    },ids);
    assert.ok(audit.focus?.visible,JSON.stringify({phase,audit}));
    samples.push({phase,...audit});
   };
   const menu=page.locator('#session-menu-trigger'), close=page.locator('#dialog .dialog-close');
   await menu.press('Enter');await focus(page,'#data-settings');await samplesOf('open-menu');
   await page.keyboard.press('Escape');
   await menu.press('Enter');await page.locator('#account-code').press('Enter');
   await focus(page,'#account-code-select');await page.locator('#account-code-select').press('Enter');
   await samplesOf('participant-code');await close.press('Enter');
   let getCount=0;
   await page.route(base+'/api/members',route=>{
     if(route.request().method()==='POST')return route.fulfill({status:404,json:{error:'Вымышленный код не найден'}});
     if(++getCount===1)return route.fulfill({status:503,json:{error:'Временная ошибка чтения'}});
     return route.continue();
   });
   await menu.press('Enter');await page.locator('#campaign-members').press('Enter');
   await focus(page,'#members-load-retry');await samplesOf('roster-load-retry');
   await page.locator('#members-load-retry').press('Enter');
   const code=page.locator('#member-code');
   await code.fill('unknown-qa-user');
   await focus(page,'#member-code');await samplesOf('roster-fields');
   await page.locator('#member-add-review').press('Enter');await focus(page,'#members-confirm');
   await samplesOf('confirm-access');
   await page.locator('#members-confirm').press('Enter');
   await expect(code).toBeFocused();await expect(code).toHaveAttribute('aria-invalid','true');
   await samplesOf('unknown-code');
   await page.screenshot({path:join(output,profile.theme+(profile.forced?'-forced':'')+'.png')});
   assert.deepEqual(store.read(),before);
   assert.equal(writes.length,1);
   const audit={profile,samples};results.push(audit);
   let textMin=Infinity,focusMin=Infinity,edgeMin=Infinity;
   const failures=[];
   for(const state of samples){
     for(const row of state.labels){if(row.ratio!==undefined)textMin=Math.min(textMin,row.ratio);if(row.pass===false)failures.push({phase:state.phase,type:'text',id:row.id,ratio:row.ratio});}
     for(const row of state.fields){edgeMin=Math.min(edgeMin,Math.max(row.edge,row.fill));if(row.pass===false)failures.push({phase:state.phase,type:'field',id:row.id,ratio:Math.max(row.edge,row.fill)});}
     if(state.focus.ratio!==undefined)focusMin=Math.min(focusMin,state.focus.ratio);
     if(state.focus.pass===false)failures.push({phase:state.phase,type:'focus',id:state.focus.id,ratio:state.focus.ratio});
   }
   failed||=failures.length>0;
   console.log(JSON.stringify({profile,textMin,focusMin,edgeMin,failures}));
  }finally{await page?.close();app.closeAllConnections();if(app.listening)await new Promise(r=>app.close(r));store.close();}
 }
 writeFileSync(join(output,'measurements.json'),JSON.stringify({version:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
assert.equal(failed,false,'A measured state did not meet its contrast target');
