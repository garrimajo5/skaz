import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {catalogWithMaterialReferences, loadReviewedSupplementalMaterials, spellMaterialReferences} from '../server/spell-material-references.mjs';

const directory = new URL('../catalog/', import.meta.url);
const loadFile = name => JSON.parse(read(new URL(name,directory),'utf8'));
const cards = new Map(readdirSync(directory)
 .filter(name=>/^legacy-2014-.*summaries.*\.json$/.test(name))
 .flatMap(name=>validateCatalog(loadFile(name))).map(card=>[card.id,card]));
const id = slug=>'legacy:2014:spell:'+slug;
const card = slug=>cards.get(id(slug));

test('every installed Tasha and Xanathar material card is bound to the exact source and version',()=>{
 for(const [book,count,low,priced] of [['tce',14,11,12],['xge',23,14,10]]){
   const witnesses=loadFile(book+'-2014-spell-damage.json').entries;
   const targets=Object.keys(witnesses).map(key=>cards.get(key)).filter(entry=>entry.spell.components.includes('M'));
   assert.equal(targets.length,count,book);
   assert.equal(targets.filter(entry=>entry.spell.level<=5).length,low,book);
   const references=spellMaterialReferences(targets);
   assert.deepEqual(references.map(row=>row.catalogId),targets.map(entry=>entry.id),book);
   assert.equal(references.filter(row=>row.materials.price.kind==='stated').length,priced,book);
   for(const {catalogId,source} of references){
     const witness=witnesses[catalogId];
     assert.equal(source.url,witness.cardSourceUrl,catalogId);
     assert.equal(source.evidenceUrl,witness.evidenceUrl,catalogId);
     assert.equal(source.bodySha256,witness.evidenceSha256,catalogId);
   }
 }
});

test('silver and gold are distinguished from the way a material is consumed',()=>{
 const rows=spellMaterialReferences(['booming-blade','green-flame-blade','summon-celestial','summon-construct','ceremony','snare',
   'summon-greater-demon','summon-lesser-demons','create-homunculus','soul-cage','dream-of-the-blue-veil'].map(card));
 const get=slug=>rows.find(row=>row.catalogId===id(slug)).materials;
 assert.match(get('booming-blade').price.text,/1 см/);
 assert.equal(get('green-flame-blade').consumption.kind,'retained');
 assert.match(get('summon-celestial').price.text,/500 зм/);
 assert.equal(get('summon-celestial').consumption.kind,'retained');
 assert.match(get('summon-construct').description,/Затейливая шкатулка/);
 assert.equal(get('ceremony').price.text,'Серебряный порошок стоимостью 25 зм.');
 assert.equal(get('ceremony').consumption.kind,'consumed');
 assert.equal(get('ceremony').note,undefined);
 assert.equal(get('snare').price.kind,'not-stated');
 assert.equal(get('snare').consumption.kind,'consumed');
 for(const slug of ['summon-greater-demon','summon-lesser-demons']){
   assert.equal(get(slug).consumption.kind,'conditional');
   assert.match(get(slug).consumption.text,/круг.*окончании/);
 }
 assert.equal(get('create-homunculus').consumption.kind,'partial');
 assert.match(get('create-homunculus').price.text,/1000 зм/);
 assert.match(get('create-homunculus').consumption.text,/Кинжал сохраняется/);
 assert.equal(get('soul-cage').price.text,'Серебряная клетка стоимостью 100 зм.');
 assert.match(get('dream-of-the-blue-veil').description,/или согласный участник/);
});

test('unpinned records and altered local cards receive no shared material facts',()=>{
 for(const [book,count,slug] of [['tce',14,'booming-blade'],['xge',23,'ceremony']]){
   const file=read(new URL(book+'-2014-spell-material-references.json',directory),'utf8');
   assert.equal(loadReviewedSupplementalMaterials(book,()=>file.replaceAll('\n','\r\n')).entries.length,count);
   assert.equal(loadReviewedSupplementalMaterials(book,()=>file.replace('зм','см')),null);
   const installed=card(slug);
   const personalized={...installed,text:installed.text+' Личная редакция.'};
   const replaced={...installed,source:{...installed.source,version:'local'}};
   assert.deepEqual(spellMaterialReferences([personalized,replaced]),[]);
 }
 const store=openStore(':memory:');
 try{
   store.catalog.importEntries({schemaVersion:1,entries:[card('booming-blade'),card('ceremony')]},{apply:true});
   const before=store.read(),book=store.spellbook();
   const lookup=new URLSearchParams({id:id('ceremony')});
   const plain=catalogWithMaterialReferences(store.catalog,lookup,{lookup:true});
   lookup.set('includeMaterials','1');
   const {materialReferences,...detailed}=catalogWithMaterialReferences(store.catalog,lookup,{lookup:true});
   assert.deepEqual(detailed,plain);
   assert.equal(materialReferences.length,1);
   assert.equal(materialReferences[0].catalogId,id('ceremony'));
   assert.equal(materialReferences[0].materials.consumption.kind,'consumed');
   assert.deepEqual(store.read(),before);
   assert.deepEqual(store.spellbook(),book);
 }finally{store.close();}
});
