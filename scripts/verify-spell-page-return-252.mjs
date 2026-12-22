import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,out,mode]=process.argv.slice(2);
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function check(page,width,font){
 const fixture=createQuickAccessFixture({wizardBook:true});
 const requests=[];
 try{
  await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
  page.on('request',req=>{if(req.method()==='POST')requests.push(new URL(req.url()).pathname)});
  await page.goto(origin+'/#spells');
  const next=page.locator('#personal-spell-next:enabled');
  const results=page.locator('#personal-spell-results');
  const cards=results.locator('[data-personal-spell]');
  await next.press('Enter');
  assert.equal(await cards.count(),1);
  const id=await cards.getAttribute('data-personal-spell');
  await cards.press('Enter');
  await page.locator('#spellbook-status').selectOption('known');
  await page.locator('#spellbook-save').press('Enter');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await settle(page);
  assert.equal(await page.locator('[data-book-scope][aria-pressed=true]').getAttribute('data-book-scope'),'prepared');
  await results.getByText('1–12 из 12',{exact:true}).waitFor();
  await settle(page);
  const inspect=()=>cards.first().evaluate(el=>{
   const name=el.querySelector('strong'),r=name.getBoundingClientRect();
   const active=document.activeElement;
   return {active:active.id||active.tagName,focused:active===el,visible:r.top>=-1&&r.bottom<=innerHeight+1&&name.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),top:r.top};
  });
  const status=await inspect();
  console.log(width,font,JSON.stringify(status));
  if(!status.visible||width===320||width===568)await page.screenshot({path:join(out,width+'-'+font+'.png')});
  if(mode!=='observe')assert.ok(status.visible&&status.focused);
  await page.setViewportSize({width:page.viewportSize().height,height:width});
  await settle(page);
  const turned=await inspect();
  if(!turned.visible||!turned.focused)console.log('turned',width,font,turned);
  if(mode!=='observe')assert.ok(turned.visible&&turned.focused);
  // A reader can leave part of the button visible while scrolling past its title.
  await cards.first().evaluate(el=>window.scrollBy(0,el.querySelector('strong').getBoundingClientRect().bottom+12));
  await settle(page);
  const passed=()=>cards.first().evaluate(el=>el.querySelector('strong').getBoundingClientRect().bottom<0&&el.getBoundingClientRect().bottom>0);
  assert.ok(await passed());
  await page.setViewportSize({...page.viewportSize(),height:width-20});
  await settle(page);
  assert.ok(await passed(),'resize returned to a title the reader left');
  await page.locator('[data-book-scope=known]').press('Enter');
  const changed=results.locator('[data-personal-spell="'+id+'"]');
  if(!await changed.count()&&await next.count())await next.press('Enter');
  await changed.press('Enter');
  assert.equal(await page.locator('#spellbook-status').inputValue(),'known');
  assert.equal(requests.length,1);
 }finally{await page.close();await fixture.stop()}
}
for(const font of [0,24]){
 const browser=await chromium.launch({channel:'msedge',args:font?['--blink-settings=minimumFontSize=24']:[]});
 try{
  for(const [width,height,theme] of [[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']]){
   const page=await browser.newPage({viewport:{width,height},hasTouch:true});
   page.setDefaultTimeout(6000);
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await check(page,width,font);
  }
 }finally{await browser.close()}
}
