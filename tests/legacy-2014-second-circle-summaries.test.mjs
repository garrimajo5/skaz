import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const current=read('legacy-2014-second-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id === 'legacy:2014:spell:'+slug);
const errata='https://media.wizards.com/2020/dnd/downloads/XGtE-Errata.pdf#page=1';

test('the 21 entries close the indexed second circle with verified edition corrections', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===2).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===2&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const named = read('d07-fizban-spell-playtest-boundary-2014').spells.find(row=>row.observationId==='dndsu:spells:3816');
  const correctedMetadata = {
    'dndsu:spells:1922':{components:['S','V']},
    'dndsu:spells:2447':{school:'conjuration'},
    'dndsu:spells:3816':named.indexFields,
  };
  const cards = validateCatalog(current);
  const observed = new Set();
  const standardIds = new Set(bundledCatalog().bundle.entries.map(card=>card.id));
  assert.equal(cards.length,21);
  for (const card of cards) {
    const row=gap.find(row=>fold(row.en)===fold(card.name.en));
    const witness=witnesses.find(item=>item.pageId===row?.id);
    assert.ok(witness,card.id);
    assert.ok(!observed.has(row.id),card.id);
    observed.add(row.id);
    const {level,school,components,ritual,concentration}=card.spell;
    assert.deepEqual({level,school,components,ritual,concentration},{...witness.fields,...correctedMetadata[row.id]});
    assert.equal(card.ruleset,'5e-2014');
    assert.equal(card.source.url,row.id==='dndsu:spells:468'?errata:row.publisher.url);
    assert.equal(card.name.ru,row.ru);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card,text:card.text+' Другая версия.'}),false);
    for(const id of card.links) assert.ok(standardIds.has(id),id);
  }
  assert.deepEqual(observed,new Set(gap.map(row=>row.id)));
  assert.match(bySlug('healing-spirit').text,/минимум два раза/);
  assert.match(bySlug('healing-spirit').text,/число применений сохраняется/);
  assert.match(bySlug('summon-beast').text,/20 для воздуха и 30 для земли или воды/);
  assert.match(bySlug('summon-beast').text,/половине круга ячейки, округлённой вниз/);
  assert.match(bySlug('gift-of-gab').text,/компонент R.*2 зм/);
  assert.match(bySlug('gift-of-gab').text,/5 фт от тебя/);
  assert.match(bySlug('flock-of-familiars').text,/уже призвал фамильяра «Поиском фамильяра» или похожим заклинанием/);
  assert.match(bySlug('nathairs-mischief').text,/расстояние до 10 фт/);
});

test('all 88 second-circle spells appear, and the 21 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    assert.throws(()=>store.catalog.importEntries(current,{apply:true}),{status:422});
    assert.equal(store.catalog.coverage().total,0);
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'second-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('second-circle','second-circle-view',{write:true});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'2',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('healing-spirit'));
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,21);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,21);
    assert.equal(owner.catalog.search(new URLSearchParams({kind:'spell',level:'2',limit:'100'})).entries.length,88);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,21);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('healing-spirit').id,{kind:'slot',level:2});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Исцеляющий дух');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().state.slots[2],game.state.slots[2]-1);
  } finally {store.close();}
});
