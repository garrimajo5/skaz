import test from 'node:test';
import { CATALOG_TOTAL } from './catalog-expectations.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const legacy = read('legacy-2014-cantrip-summaries');
const previous = [
  'eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5',
];
const oldPacks = previous.map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>legacy.entries.find(card => card.id === 'legacy:2014:spell:'+slug);
const errata = 'https://media.wizards.com/2021/dnd/downloads/SCAG-Errata.pdf#page=2';

function lookup(owner,card) {
  return catalogWithSpellSourceLinks(owner.catalog, new URLSearchParams({
    kind:'spell',q:card.name.ru,level:'0',source:card.source.title,includeSpellSourceLinks:'1',
  }));
}

function createOwner(store) {
  const {campaignId,characterId}=store.read().context;
  store.access.apply({action:'bootstrap-owner',userId:'last-cantrip',displayName:'Учебный круг',campaignId,characterId});
  return store.forUser('last-cantrip','last-cantrip-view',{write:true});
}

const mutation = (view,fields)=>({mutationId:randomUUID(),expectedRevision:view.read().revision,...fields});

test('the 11 legacy cards close the indexed cantrip gaps without a duplicate or wrong edition', ()=>{
  const standard = bundledCatalog().bundle;
  assert.equal(standard.entries.length, CATALOG_TOTAL);
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===0);
  const meta = read('dndsu-spell-index-metadata').records;
  const previousNames = new Set(oldPacks.flatMap(pack=>pack.entries).filter(card=>card.spell.level===0).map(card=>fold(card.name.en)));
  const expected = new Set(gap.filter(row=>!previousNames.has(fold(row.en))).map(row=>row.id));
  const reviewed = validateCatalog(legacy);
  assert.equal(reviewed.length,11);
  const found = new Set();
  for (const card of reviewed) {
    const row=gap.find(row=>fold(row.en)===fold(card.name.en));
    const witness=meta.find(item=>item.pageId===row?.id);
    assert.ok(witness,card.id);
    assert.ok(!found.has(row.id),card.id);
    found.add(row.id);
    assert.equal(card.name.ru,row.ru);
    assert.equal(card.ruleset,'5e-2014');
    assert.equal(card.source.usage,'original-summary');
    assert.ok(card.source.version.includes(row.id));
    const {level,school,components,ritual,concentration}=card.spell;
    assert.deepEqual({level,school,components,ritual,concentration},witness.fields);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card,text:card.text+' Личная правка.'}),false);
  }
  assert.deepEqual(found,expected);
  assert.equal(previousNames.size+reviewed.length+standard.entries.filter(card=>card.kind==='spell'&&card.spell.level===0).length,46);
  assert.equal(reviewed.filter(card=>card.source.url===errata).length,4);
  assert.match(bySlug('booming-blade').text,/добровольно переместится хотя бы на 5 фт/);
  assert.match(bySlug('lightning-lure').text,/до 10 фт/);
  assert.match(bySlug('mind-sliver').text,/Штраф спасброска остаётся 1к4/);
  assert.match(bySlug('toll-the-dead').text,/к8 на к12/);
  assert.match(bySlug('encode-thoughts').text,/Оперативник Димиров/);
});

test('source filters retain the locator before install or with a modified canonical ID', ()=>{
  const store=openStore(':memory:');
  try {
    const owner=createOwner(store);
    const card=bySlug('sapping-sting');
    const before=lookup(owner,card);
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    store.catalog.importEntries({schemaVersion:1, entries:[{...card,text:'Редакция личной игры'}]},{apply:true});
    const after=lookup(owner,card);
    assert.equal(after.entries.length,0);
    assert.deepEqual(after.spellSourceLinks,before.spellSourceLinks);
  } finally {store.close();}
});

test('all 46 cantrips are available after installation, and a new cantrip casts without spending slots', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of oldPacks) store.catalog.importEntries(pack,{apply:true});
    const stateBefore=store.read();
    assert.equal(store.catalog.coverage().total,CATALOG_TOTAL+73);
    assert.equal(store.catalog.importEntries(legacy,{apply:true}).added,11);
    assert.equal(store.catalog.importEntries(legacy,{apply:true}).unchanged,11);
    assert.deepEqual(store.read(),stateBefore);
    const owner=createOwner(store);
    assert.equal(owner.catalog.search(new URLSearchParams({kind:'spell',level:'0'})).entries.length,46);
    const {characterId}=stateBefore.context;
    for (const card of legacy.entries) {
      const result=lookup(owner,card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell(mutation(owner,{characterId,catalogId:card.id,status:'known'}));
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,11);
    assert.equal(exported.catalog.entries.length,11);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('toll-the-dead').id);
    const change=mutation(owner,{context:game.context,resource:{kind:'cast',operation:'cast',command},
      delta:1,before:command.before,maximum:command.maximum});
    const cast=owner.changeResource(change);
    assert.equal(cast.revision,game.revision+1);
    assert.deepEqual(cast.state.slots,game.state.slots);
    assert.equal(cast.state.concentration,game.state.concentration);
    assert.equal(owner.changeResource(change).replayed,true);
    assert.equal(owner.read().revision,cast.revision);
  } finally {store.close();}
});
