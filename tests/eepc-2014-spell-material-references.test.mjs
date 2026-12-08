import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {catalogWithMaterialReferences, loadReviewedSupplementalMaterials, spellMaterialReferences} from '../server/spell-material-references.mjs';

const directory = new URL('../catalog/', import.meta.url);
const loadFile = name => JSON.parse(read(new URL(name,directory),'utf8'));
const witnesses = loadFile('eepc-2014-spell-damage.json');
const installed = new Map(readdirSync(directory)
  .filter(name=>/^(?:eepc|legacy)-2014-.*summaries.*\.json$/.test(name))
  .flatMap(name=>validateCatalog(loadFile(name))).map(card=>[card.id,card]));
const eepcCards = [...installed.values()].filter(card=>witnesses.entries[card.id]);
const iceKnife = installed.get('eepc:2014:spell:ice-knife');
const meteors = installed.get('eepc:2014:spell:melfs-minute-meteors');

test('Elemental Evil references cover every installed material spell and the exact publisher PDF pages',()=>{
  const materialCards = eepcCards.filter(card=>card.spell.components.includes('M'));
  assert.equal(eepcCards.length,43);
  assert.equal(materialCards.length,17);
  assert.equal(materialCards.filter(card=>card.spell.level<=5).length,15);
  const references=spellMaterialReferences(eepcCards);
  assert.deepEqual(new Set(references.map(row=>row.catalogId)),new Set(materialCards.map(card=>card.id)));
  for(const {catalogId,source,materials} of references){
    const witness=witnesses.entries[catalogId];
    assert.equal(source.url,witnesses.sourceUrl+'#page='+witness.page,catalogId);
    assert.equal(source.sha256,witnesses.sourceSha256,catalogId);
    assert.equal(source.observationId,witness.observationId,catalogId);
    assert.equal(source.pages[0],witness.page,catalogId);
    assert.match(source.bodySha256,/^[a-f0-9]{64}$/,catalogId);
    assert.equal(materials.price.kind,'not-stated',catalogId);
    assert.equal(materials.consumption.kind,'retained',catalogId);
  }
  assert.equal(references.find(row=>row.catalogId===iceKnife.id).materials.description,'Капля воды или кусочек льда.');
  assert.equal(references.find(row=>row.catalogId==='eepc:2014:spell:maelstrom').materials.description,'Воронка из бумаги или листа растения.');
  assert.match(references.find(row=>row.catalogId===meteors.id).materials.description,/селитры, серы и соснового дёгтя/);
});

test('each book is pinned independently and a same-ID personalized spell receives no common reference',()=>{
  const text=read(new URL('eepc-2014-spell-material-references.json',directory),'utf8');
  assert.equal(loadReviewedSupplementalMaterials('eepc',()=>text.replaceAll('\n','\r\n')).entries.length,17);
  assert.equal(loadReviewedSupplementalMaterials('eepc',()=>text.replace('кусочек льда','щепотка соли')),null);
  assert.equal(loadReviewedSupplementalMaterials('phb',()=>text),null);
  assert.equal(loadReviewedSupplementalMaterials('missing',()=>text),null);
  assert.equal(loadReviewedSupplementalMaterials('phb').entries.length,15);
  for(const card of [{...iceKnife,text:iceKnife.text+' Личная редакция.'},{...iceKnife,source:{...iceKnife.source,version:'local'}}])
    assert.deepEqual(spellMaterialReferences([card]),[]);
});

test('opt-in Elemental Evil searches include facts only for the current page and leave game data unchanged',()=>{
  const store=openStore(':memory:');
  try{
    store.catalog.importEntries({schemaVersion:1,entries:[iceKnife,meteors]},{apply:true});
    const snapshot=store.read(),book=store.spellbook();
    const params=new URLSearchParams({kind:'spell',source:'Elemental Evil Player’s Companion',limit:'1'});
    const plain=catalogWithMaterialReferences(store.catalog,params);
    params.set('includeMaterials','1');
    const {materialReferences,...detailed}=catalogWithMaterialReferences(store.catalog,params);
    assert.deepEqual(detailed,plain);
    assert.deepEqual(materialReferences.map(row=>row.catalogId),plain.entries.map(card=>card.id));
    const lookup=new URLSearchParams({id:iceKnife.id,includeMaterials:'1'});
    const card=catalogWithMaterialReferences(store.catalog,lookup,{lookup:true});
    assert.equal(card.materialReferences[0].catalogId,iceKnife.id);
    assert.equal(card.materialReferences[0].materials.description,'Капля воды или кусочек льда.');
    assert.deepEqual(store.read(),snapshot);
    assert.deepEqual(store.spellbook(),book);
  }finally{store.close();}
});
