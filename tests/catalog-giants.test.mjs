import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {openStore} from '../server/store.mjs';import {bundledCatalog} from '../server/bundled-catalog.mjs';import {validateCatalog} from '../server/catalog.mjs';
const read=n=>JSON.parse(readFileSync(new URL('../catalog/'+n+'.json',import.meta.url),'utf8')),pack=read('srd51-giants'),kin=read('srd51-giant-kin'),index=read('srd51-giant-inventory'),manifest=read('srd51-giants.coverage');
test('six Giants and two giant kin retain source statistics and independently counted ten-type coverage',()=>{const all=validateCatalog(bundledCatalog().bundle),expected=[[14,200,{walk:40},[27,10,22,12,16,16],'9',5000],[18,162,{walk:30},[25,9,23,10,14,13],'9',5000],[15,138,{walk:40},[23,9,21,9,10,12],'8',3900],[13,105,{walk:40},[21,8,19,5,9,6],'5',1800],[17,126,{walk:40},[23,15,20,10,12,9],'7',2900],[16,230,{walk:50,swim:50},[29,14,20,16,18,18],'13',10000],[12,85,{walk:40},[21,8,17,6,10,8],'4',1100],[16,110,{walk:30,fly:30},[19,11,16,14,12,15],'7',2900]];assert.equal(index.sections[0].expectedCount,10);assert.equal(validateCatalog(pack).length,6);assert.equal(validateCatalog(kin).length,2);for(const [i,e]of [...pack.entries,...kin.entries].entries()){const x=e.monster;assert.deepEqual([x.armorClass,x.hitPoints,x.speed,Object.values(x.abilities),x.challenge,x.xp],expected[i]);assert.equal(x.size,i<6?'huge':'large');assert.equal(x.type,'giant');assert.equal(e.ruleset,'5e-2014');assert.equal(e.source.usage,'cc-by-4.0');const row=index.sections[0].entries.find(row=>row.id===e.id);assert.equal(e.source.url,index.sourceUrl+'#page='+row.page);for(const id of e.links)assert.ok(all.some(c=>c.id===id),id);}for(const name of ['Ogre','Troll'])assert.equal(all.filter(e=>e.name.en===name).length,1);});
test('giant weapons, elemental protections, stone reaction and storm point strike keep their distinct conditions',()=>{const [c,f,i,h,s,t]=pack.entries;assert.match(c.text,/21 \(3d8 \+ 8\) колющего/);assert.match(c.text,/Сл спасбросков.*не указана/);assert.equal(manifest.innateSpellcastingChecks[0].saveDC,null);assert.equal(manifest.innateSpellcastingChecks[1].saveDC,17);assert.match(f.text,/Иммунитет к огненному урону/);assert.match(i.text,/Иммунитет к холодному урону/);assert.match(i.text,/Уязвимость к огню.*не предоставлена/);assert.match(s.text,/досягаемость 15 футов/);assert.match(s.text,/Силы Сл 17/);assert.match(s.text,/Ловкости Сл 10/);assert.match(s.text,/не получить от него дробящий урон/);for(const p of ['перезарядка 5–6','видимую точку в пределах 500 футов','в пределах 10 футов от этой точки','54 (12d8)','половина при успехе','не часть мультиатаки'])assert.ok(t.text.includes(p),p);assert.match(t.text,/Сопротивление холодному урону; иммунитет к электрическому и звуковому/);});
test('Ettin condition advantage and Oni shape, smaller glaive and regeneration are not generic monster immunities',()=>{const [e,o]=kin.entries;assert.match(e.text,/Это преимущество, не иммунитет/);assert.match(e.text,/одна голова спит, другая бодрствует/);assert.match(e.text,/одна боевым топором и одна моргенштерном/);for(const p of ['хотя бы 1 хит','не поднимает из 0 хитов','Коготь только в форме они','15 (2d10 + 4)','9 (1d10 + 4)','Из снаряжения превращается только глефа','игровые параметры во всех формах одинаковы','Невидимость не ограничена только собой'])assert.ok(o.text.includes(p),p);});
test('eight giants and the dependent equipment install without changing the existing game',()=>{
  const store=openStore(':memory:');
  try{
    const giants=[...pack.entries,...kin.entries];
    const weapon=read('srd51-giant-slayer').entries[0];
    const additions=[...giants,weapon];
    const ids=new Set(additions.map(entry=>entry.id));
    const previous=bundledCatalog().bundle.entries.filter(entry=>!ids.has(entry.id));
    store.catalog.importEntries({schemaVersion:1,entries:previous},{apply:true});
    assert.equal(store.catalog.coverage().scopes.srd51CreatureTypes.giant.installed,2);
    assert.throws(()=>store.catalog.lookup(new URLSearchParams({id:weapon.id})),{status:404});
    const before=store.read(),history=store.history();
    const old=['Ogre','Troll'].map(name=>store.catalog.search(new URLSearchParams({q:name})).entries.find(e=>e.name.en===name));
    const update=store.catalog.previewBundled();
    assert.equal(update.added,9);
    assert.equal(update.updated,0);
    store.catalog.installBundled({version:update.version});
    assert.deepEqual(store.catalog.coverage().scopes.srd51CreatureTypes.giant,
      {expected:10,prepared:10,installed:10,sourceUrl:index.sourceUrl});
    assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:weapon.id})).entry.links,weapon.links);
    assert.equal(store.catalog.importEntries({schemaVersion:1,entries:additions},{apply:true}).unchanged,9);
    for(const entry of old)assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:entry.id})).entry,entry);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
  }finally{store.close();}
});
