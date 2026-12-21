import {openStore} from '../server/store.mjs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createAdvancementFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-fighter-roll-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const source=createAdvancementFieldFixture('fighter');
const file=source.exportActive(15);source.close();
const store=openStore(':memory:',{classAdvancement:true,coinWalletWrites:true,multiclassRead:true,multiclassWrites:true,featWrites:true});
store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file});
const userId='qa-level-owner';
store.access.apply({action:'bootstrap-owner',userId,displayName:'Тест',campaignId:store.read().context.campaignId,characterId:store.read().context.characterId});
const view=store.forUser(userId,'qa-class-footer',{write:true});
const sessions={authenticate:()=>userId,check:()=>userId,login:()=>{throw Error('no login')},logout:()=>{}};
const server=createApp(store,{classAdvancement:true,individualWrites:true,publicOrigin:'https://fixture.invalid',sessions});
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=sel=>page.locator(sel);
 await page.route(origin+'/api/**',async route=>{
  const request=route.request(),headers=request.headers();
  if(request.method()!=='POST'||headers.origin!==origin)return route.continue();
  const response=await route.fetch({headers:{...headers,origin:'https://fixture.invalid'},maxRedirects:0});
  await route.fulfill({response});
 });
 await page.goto(origin+'/#hero');await ready(page);
 const host=l('#class-advancement-host');
 await l('#advance-class').tap();await host.waitFor();await host.locator('option[value=fighter]').first().waitFor({state:'attached'});await frame(page);
 const before=view.read();
 assert.equal(before.characterSheet.level,4);
 console.log('stages',await host.locator('.advancement-steps li').allTextContents());
 await host.getByRole('button',{name:'Продолжить с этим классом'}).tap();
 await host.locator('select:has(option[value="roll"])').waitFor();
 const roll=host.locator('[name=hpRoll]'),preview=host.getByRole('button',{name:'Проверить повышение'});
 await host.locator('select:has(option[value="roll"])').selectOption('roll');
 await roll.fill('5');
 for(const [width,height] of [[1180,820],[700,212],[390,288],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  assert.equal(await roll.inputValue(),'5');
  assert.ok(await roll.evaluate(hit),width+' focus');
  if(height>300){
   // Simulate reduced visible space. This is not a real keyboard.
   await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:Math.floor(innerHeight*.55)});
    visualViewport.dispatchEvent(new Event('resize'));
   });
   await frame(page);
   assert.ok(await roll.evaluate(hit),width+' reduced focus');
   assert.ok(await roll.evaluate(n=>n.getBoundingClientRect().bottom<=visualViewport.height+1),width+' keyboard edge');
   await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
   await frame(page);
  }
 }
 await host.getByText('Проверил: Дополнительная атака',{exact:true}).tap();
 await preview.tap();await host.getByText('К изменениям',{exact:true}).waitFor();assert.match(await host.innerText(),/30 → 37/);
 assert.equal(view.read().revision,before.revision);
 const back=host.getByRole('button',{name:'К изменениям'}),confirm=host.getByRole('button',{name:'Подтвердить повышение'});
 await back.tap();await roll.fill('6');await frame(page);
 assert.equal(await confirm.isVisible(),false);
 assert.doesNotMatch(await host.innerText(),/30 → 37/);
 await preview.tap();await confirm.waitFor();
 assert.match(await host.innerText(),/30 → 38/);
 assert.equal(view.read().revision,before.revision);
 await confirm.tap();await l('dialog[open]').waitFor({state:'hidden'});await ready(page);
 await page.reload();await ready(page);
 assert.match(await l('#workspace-health strong').innerText(),/12\s*\/\s*38/);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,5);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,38);
 console.log(mode||'normal','fighter 4 → 5, preview 37 → 38, one revision, HP 12/38');
}finally{await browser.close();if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}store.close()}
