import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';

const [pkg,out,mode]=process.argv.slice(2);
if(!pkg||!out||(mode&&mode!=='observe'))throw Error('Usage: node scripts/verify-campaign-icons-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[[1512,982],[1180,820],[820,1180],[744,1133],[391,844],[390,844],[360,740],[320,568],[568,320]];
const sections=[
 ['people','Персонажи','people'],['journal','Дневник','volumes'],
 ['actions','История действий','history'],['overview','Обзор','campaign']
];
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const fixture=createQuickAccessFixture({campaignPeople:true});
mkdirSync(out,{recursive:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:font?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
    try{
     const errors=[];
     page.on('pageerror',err=>errors.push(err.message));
     page.setDefaultTimeout(5000);
     await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
     await page.goto(origin+'/#campaign');
     const nav=page.locator('.campaign-sections');
     await nav.waitFor();
     for(const [width,height] of profiles){
      await page.setViewportSize({width,height});await settle(page);
      const geometry=()=>nav.locator('button').evaluateAll(nodes=>nodes.map(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]));
      const initial=await geometry();
      if(!mode){
       for(const [key,name,id] of sections.slice(0,2)){
        const shortcut=page.locator('.campaign-overview').getByRole('button',{name,exact:true});
        assert.equal(await shortcut.locator('svg use').getAttribute('href'),'#skaz-icon-'+id);
        await shortcut.locator('svg').tap();
        await nav.locator('[data-target='+key+'][aria-current=page]').waitFor();
        await nav.getByRole('button',{name:'Обзор',exact:true}).press('Enter');
        await page.locator('.campaign-overview').waitFor();
       }
      }
      for(const [key,name,id] of sections){
       const label=[theme,font,width,key].join(' ');
       const button=nav.getByRole('button',{name,exact:true});
       if(mode||key==='journal'||key==='overview')await button.press('Enter');
       else await button.locator('svg').tap();
       await nav.locator('[data-target='+key+'][aria-current=page]').waitFor();
       await settle(page);
       if(key==='people'&&theme==='polar'&&[1512,390,320].includes(width))await nav.screenshot({path:join(out,width+'-'+font+'.png')});
       if(mode)continue;
       assert.equal(await nav.locator('[aria-current=page]').count(),1);
       if(key==='people')assert.equal(await button.evaluate(el=>{
        const text=document.createRange();
        text.selectNodeContents(el.lastChild);
        return text.getClientRects().length;
       }),1,label+' split label');
       assert.equal(await button.locator('svg use').getAttribute('href'),'#skaz-icon-'+id,label);
       assert.equal(await button.locator('[data-ui-icon]').getAttribute('aria-hidden'),'true',label);
       if(key==='journal'){
        const currentJournal=page.locator('nav [data-page=journal]:visible svg use');
        assert.equal(await currentJournal.getAttribute('href'),'#skaz-icon-journal',label);
        assert.ok(await button.locator('svg').evaluate(svg=>{
         const art=svg.getBBox();
         return art.width>=16&&art.height>=14&&art.x>=1&&art.y>=1&&art.x+art.width<=23&&art.y+art.height<=23;
        }),label+' volumes not drawn inside viewBox');
       }
       const bounds=await button.evaluate(el=>{
        const svg=el.querySelector('svg').getBoundingClientRect(),box=el.getBoundingClientRect();
        const text=document.createRange();
        text.selectNodeContents(el.lastChild);
        const lines=Array.from(text.getClientRects());
        const inside=r=>r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
        const caption=text.getBoundingClientRect();
        const offset=(svg.left+caption.right-box.left-box.right)/2;
        return {offset,gap:caption.left-svg.right,height:box.height,icon:svg.width,inside:inside(svg)&&lines.every(inside),
         overlap:lines.some(r=>r.left<svg.right&&r.right>svg.left&&r.top<svg.bottom&&r.bottom>svg.top),
         overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
       });
       assert.ok(bounds.icon>=16&&bounds.height>=44&&bounds.inside&&!bounds.overlap&&bounds.overflow<=1,label+' '+JSON.stringify(bounds));
       if(width<=390)assert.ok(Math.abs(bounds.offset)<=1&&Math.abs(bounds.gap-6)<=1,label+' '+JSON.stringify(bounds));
       const current=await geometry();
       assert.deepEqual(current.map(r=>r.slice(2)),initial.map(r=>r.slice(2)),label);
       assert.deepEqual(current.map(r=>[r[0]-current[0][0],r[1]-current[0][1]]),
        initial.map(r=>[r[0]-initial[0][0],r[1]-initial[0][1]]),label);
       if(key==='people'){
        const shortcut=page.locator('.sidebar nav [data-campaign-people-shortcut]');
        const active=await shortcut.isVisible()?shortcut:page.locator('nav [data-page=campaign]:visible');
        assert.equal(await active.getAttribute('aria-current'),'page',label);
       }
      }
     }
     assert.deepEqual(errors,[]);
     assert.equal(await revision(),before);
     console.log(theme,font,profiles.length*sections.length);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
}finally{await fixture.stop();}
