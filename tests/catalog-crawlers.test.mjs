import {CATALOG_TOTAL, MONSTER_TOTAL} from './catalog-expectations.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import {openStore} from '../server/store.mjs';import {validateCatalog} from '../server/catalog.mjs';import {bundledCatalog} from '../server/bundled-catalog.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8')),crawlers=read('srd51-dungeon-crawlers'),oozes=read('srd51-oozes'),entries=[...crawlers.entries,...oozes.entries];
test('ten new cards retain explicit provenance and both source sections resolve without duplicating Giant Spider',()=>{
 assert.equal(validateCatalog({schemaVersion:1,entries}).length,10);const all=validateCatalog(bundledCatalog().bundle),manifest=read('srd51-oozes.coverage');assert.equal(manifest.expectedSubsetCount,4);assert.equal(manifest.completeGameCatalog,false);assert.deepEqual(manifest.entries.map(e=>e.nameEn).sort(),['Black Pudding','Gelatinous Cube','Gray Ooze','Ochre Jelly']);assert.equal(all.filter(e=>e.name.en==='Giant Spider').length,1);
 for(const name of ['srd51-dungeon-crawlers','srd51-oozes']){const index=read(name+'.coverage');assert.equal(index.sourceSha256,'2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');assert.equal(index.ruleset,'5e-2014');for(const row of index.entries){const e=all.find(e=>e.id===row.id);assert.ok(e,row.id);assert.equal(e.name.en,row.nameEn);assert.equal(e.source.url,index.sourceUrl+'#page='+row.pages[0]);assert.equal(e.source.usage,'cc-by-4.0');assert.match(e.source.attribution,/Wizards of the Coast/);assert.match(e.source.changes,/не официальный перевод/);}}
 const byName=Object.fromEntries(entries.map(e=>[e.name.en,e]));assert.match(byName.Ettercap.text,/Большого или меньшего размера/);assert.match(byName.Ettercap.text,/Силы Сл 11/);assert.match(byName['Phase Spider'].text,/бонусным действием/i);assert.match(byName['Phase Spider'].text,/именно ядовитый урон.*0 хитов.*даже после восстановления хитов/);assert.match(byName.Otyugh.text,/Каждые 24 часа/);assert.match(byName.Otyugh.text,/до излечения болезни/);assert.match(byName.Roper.text,/до шести/);assert.match(byName.Roper.text,/четыре атаки усиками/);assert.match(byName.Roper.text,/не наносит урона верёвочнику/);assert.match(byName['Giant Scorpion'].text,/каждая.*только одну цель/);assert.match(byName['Rust Monster'].text,/железосодержащий/);assert.match(byName['Rust Monster'].text,/к броскам урона/);assert.match(byName['Gelatinous Cube'].text,/не может дышать, опутана/);assert.match(byName['Gelatinous Cube'].text,/в начале каждого хода куба/);
 for(const name of ['Black Pudding','Ochre Jelly']){assert.match(byName[name].text,/реакци/i);assert.match(byName[name].text,/Среднего или большего размера/);assert.match(byName[name].text,/хотя бы 10 хитов/);assert.match(byName[name].text,/половину исходных хитов с округлением вниз/);}assert.match(byName['Black Pudding'].text,/металла или дерева/);assert.match(byName['Gray Ooze'].text,/не распространяется на деревянное оружие/);assert.match(byName['Gray Ooze'].text,/нет реакции деления/);
});
test('ten additions upgrade an existing catalog atomically, repeat without duplicates and preserve manual game progress',()=>{
 const s=openStore(':memory:');try{
 const all=bundledCatalog().bundle;
 const newIds=new Set(entries.map(e=>e.id));
 const priorSpell=read('history/2026-11-28/bundled-catalog').entries.find(entry=>entry.id==='srd51:2014:spell:giant-insect');
 const baseline=all.entries.filter(entry=>!newIds.has(entry.id)).map(entry=>entry.id===priorSpell.id?priorSpell:entry);
 s.catalog.importEntries({schemaVersion:1,entries:baseline},{apply:true});
 assert.equal(s.catalog.coverage().total,all.entries.length-10);
 s.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:s.read().revision,characterId:s.read().context.characterId,sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник',subclass:'',level:17,counters:[{id:'counter-level-nine',name:'Ячейки 9 круга',current:0,max:1}]}});
 const before=s.read(),history=s.history(),preview=s.catalog.previewBundled();
 assert.equal(preview.added,10);
 assert.equal(preview.updated,1);
 const installed=s.catalog.installBundled({version:preview.version});
 assert.equal(installed.added,10);
 assert.equal(installed.updated,1);
 assert.equal(s.catalog.coverage().total,CATALOG_TOTAL);
 assert.equal(s.catalog.coverage().structuredMonsters,MONSTER_TOTAL);
 assert.equal(s.catalog.importEntries({schemaVersion:1,entries},{apply:true}).unchanged,10);
 for(const e of entries){const found=s.catalog.lookup(new URLSearchParams({id:e.id}));assert.deepEqual(found.related.map(e=>e.id).sort(),e.links.toSorted());}assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),history);
 }finally{s.close();}
});
