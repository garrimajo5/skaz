import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../client/icons.js',import.meta.url),'utf8');
test('local sprite mounts once per slot, ignores foreign names and keeps symbols decorative',()=>{
 const nodes=[],holders=[];let observe;const document={body:{prepend:x=>holders.push(x)},createElement:()=>({setAttribute(){},innerHTML:''}),querySelectorAll:()=>nodes.filter(n=>!n.ready)};
 const ctx=vm.createContext({document,queueMicrotask:fn=>fn(),MutationObserver:class{constructor(fn){observe=fn;}observe(){}}});vm.runInContext(source,ctx);const api=vm.runInContext('SkazIcons',ctx);
 for(const name of api.names){let writes=0,html='';const node={ready:false,setAttribute(k,v){if(k==='data-icon-ready')this.ready=true;if(k==='aria-hidden')assert.equal(v,'true');},getAttribute:()=>name,set innerHTML(v){html=v;writes++;},get innerHTML(){return html;}};nodes.push(node);observe();observe();assert.equal(writes,1);assert.match(html,/aria-hidden="true" focusable="false"/);assert.ok(holders[0].innerHTML.includes('id="skaz-icon-'+name+'"'));}
 assert.equal(holders.length,1);for(const name of ['__proto__','constructor','<img onerror=alert(1)>','https://foreign/icon'])assert.equal(api.markup(name),'');
 const schoolNames=api.names.filter(n=>n.startsWith('school-'));assert.equal(schoolNames.length,9);assert.ok(!api.markup('school-evocation').includes('#skaz-icon-magic"'));
});
test('all shipped radius declarations use tokens or intentional circles and build includes local sprite',async()=>{
 for (const name of ['style','quick','catalog']) {
  const css = await readFile(new URL('../client/'+name+'.css',import.meta.url),'utf8');
  for (const [, declaration] of css.matchAll(/border-radius:([^;}]+)/g)) {
   const value = declaration.trim();
   assert.match(value,/^(?:(?:var\(--[a-z-]+\)|50%|999px)\s*)+$/,name+': '+value);
  }
 }
 const html=await readFile(new URL('../client/index.html',import.meta.url),'utf8');assert.ok(html.indexOf('src="icons.js"')<html.indexOf('src="art.js"'));assert.doesNotMatch(html,/[♙✧▣≋⚑◇▤⌕↶☾✎]/);
});

test('navigation uses the same distinct local symbols on both rails and keeps people separate from concentration',async()=>{
 const html=await readFile(new URL('../client/index.html',import.meta.url),'utf8');
 const api=vm.runInNewContext(source+'\nSkazIcons');
 const icons={play:'quick',hero:'helmet',spells:'magic',inventory:'bag',map:'map',quests:'flag',
  journal:'journal',campaign:'campaign',library:'library',people:'people'};
 const rails=[...html.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/g)]
  .map(([,content])=>content).filter(content=>content.includes('data-page="play"'));
 assert.equal(rails.length,2);
 // Tab follows DOM order, including Map in games without a Campaign menu.
 const routes=rails.map(rail=>Array.from(rail.matchAll(/data-page="([^"]+)"/g),match=>match[1]));
 assert.deepEqual(routes[1],routes[0],'Shared tabs keep their order after rotation');
 for(const [route,icon] of Object.entries(icons)){
  const attr=route==='people'?'data-campaign-people-shortcut':'data-page="'+route+'"';
  const buttons=rails.flatMap(rail=>[...rail.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
   .map(([button])=>button).filter(button=>button.includes(attr)));
  assert.equal(buttons.length,route==='people'?1:2,route);
  for(const button of buttons)assert.ok(button.includes('data-ui-icon="'+icon+'"'),route);
  assert.ok(api.markup(icon).includes('#skaz-icon-'+icon+'"'),route);
 }
 assert.equal(new Set(Object.values(icons)).size,Object.keys(icons).length);
});
