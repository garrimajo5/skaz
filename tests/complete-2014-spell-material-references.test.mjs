import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {catalogWithMaterialReferences, loadReviewedSupplementalMaterials, spellMaterialReferences} from '../server/spell-material-references.mjs';
import {assertPlayableIndexedSpells} from './playable-indexed-spell-coverage-2014.mjs';

const directory = new URL('../catalog/', import.meta.url);
const loadFile = name => JSON.parse(read(new URL(name,directory),'utf8'));
const files=readdirSync(directory);
const packs=files.filter(name=>/^(?:eepc|phb|legacy)-2014-.*summaries.*\.json$/.test(name)).map(loadFile);
const cards=new Map(packs.flatMap(({entries})=>entries).map(card=>[card.id,card]));
const legacy=slug=>'legacy:2014:spell:'+slug;
const witnesses={...loadFile('wildemount-2014-spell-damage.json').entries,
  ...loadFile('supplemental-2014-spell-damage.json').entries};

test('the last 27 material cards are bound to their exact indexed sources and prices',()=>{
 const set=loadReviewedSupplementalMaterials('supplemental');
 assert.equal(set.entries.length,27);
 assert.equal(set.entries.filter(row=>cards.get(row.id).spell.level<=5).length,18);
 assert.equal(set.entries.filter(row=>row.materials.price.kind==='stated').length,13);
 assert.equal(set.entries.filter(row=>row.materials.consumption.kind!=='retained').length,9);
 assert.equal(new Set(set.entries.map(row=>row.source.observationId)).size,27);
 const material=slug=>set.entries.find(row=>row.id===legacy(slug)).materials;
 for(const {id,source} of set.entries){
  const card=cards.get(id), witness=witnesses[id];
  assert.ok(card&&witness,id);
  assert.equal(card.source.url,source.url,id);
  assert.equal(card.source.title,source.title,id);
  assert.equal(witness.observationId,source.observationId,id);
  assert.match(source.bodySha256,/^[a-f0-9]{64}$/,id);
  if(witness.evidenceSha256)assert.equal(witness.evidenceSha256,source.bodySha256,id);
 }
 assert.match(material('create-spelljamming-helm').price.text,/5000 зм/);
 assert.equal(material('create-spelljamming-helm').consumption.kind,'consumed');
 assert.equal(material('fortunes-favor').consumption.kind,'consumed');
 assert.equal(material('gate-seal').price.kind,'not-stated');
 assert.equal(material('gate-seal').consumption.kind,'consumed');
 assert.equal(material('create-magen').consumption.kind,'partial');
 assert.match(material('create-magen').price.text,/500 зм.*1500 зм/);
 assert.match(material('create-magen').consumption.text,/жезл сохраняется/);
 assert.equal(material('jims-glowing-coin').price.kind,'not-stated');
 assert.match(material('jims-glowing-coin').note,/отчисление.*2 зм/);
});

test('each of the 280 material spells in the pinned catalogue receives a reference and every other spell is omitted',()=>{
 const store=openStore(':memory:');
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of packs)store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assertPlayableIndexedSpells(store.catalog,[46,79,88,74,53,62,48,28,24,22]);
  const before=store.read(),book=store.spellbook();
  const found=new Set();
  let throughFive=0;
  for(let offset=0;offset<524;offset+=50){
   const params=new URLSearchParams({kind:'spell',limit:'50',offset:String(offset),includeMaterials:'1'});
   const view=catalogWithMaterialReferences(store.catalog,params);
   const materialSpells=view.entries.filter(card=>card.spell.components.includes('M'));
   throughFive+=materialSpells.filter(card=>card.spell.level<=5).length;
   const expected=materialSpells.map(card=>card.id);
   assert.deepEqual(view.materialReferences.map(row=>row.catalogId),expected);
   for(const row of view.materialReferences)found.add(row.catalogId);
  }
  assert.equal(found.size,280);
  assert.equal(throughFive,207);
  const missile=store.catalog.lookup(new URLSearchParams({id:legacy('jims-magic-missile')})).entry;
  assert.match(missile.text,/отчисление.*1 зм/i);
  assert.deepEqual(spellMaterialReferences([missile]),[]);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
 }finally{store.close();}
});

test('material references remain unavailable for corrupted sets or personalized versions',()=>{
 const text=read(new URL('supplemental-2014-spell-material-references.json',directory),'utf8');
 assert.equal(loadReviewedSupplementalMaterials('supplemental',()=>text.replaceAll('\n','\r\n')).entries.length,27);
 assert.equal(loadReviewedSupplementalMaterials('supplemental',()=>text.replace('5000 зм','500 зм')),null);
 const original=cards.get(legacy('fortunes-favor'));
 assert.deepEqual(spellMaterialReferences([{...original,text:original.text+' Личная редакция.'}]),[]);
});
