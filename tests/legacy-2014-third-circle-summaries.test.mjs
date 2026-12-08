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
const current=read('legacy-2014-third-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries','legacy-2014-second-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id === 'legacy:2014:spell:'+slug);

test('the 18 entries close the indexed third circle with internal summon statistics', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===3).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===3&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  assert.equal(cards.length,18);
  for (const card of cards) {
    const row=gap.find(row=>fold(row.en)===fold(card.name.en));
    const witness=witnesses.find(item=>item.pageId===row?.id);
    assert.ok(witness,card.id);
    assert.ok(!observed.has(row.id),card.id);
    observed.add(row.id);
    const {level,school,components,ritual,concentration}=card.spell;
    assert.deepEqual({level,school,components,ritual,concentration},witness.fields);
    assert.equal(card.ruleset,'5e-2014');
    assert.equal(card.source.url,row.publisher.url);
    assert.equal(card.name.ru,row.ru);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card,text:card.text+' Другая версия.'}),false);
    const expectedLinks=card.id==='legacy:2014:spell:summon-lesser-demons'
      ? ['srd51:2014:mechanic:concentration','srd51:2014:monster:dretch','srd51:2014:monster:quasit'] : [];
    assert.deepEqual(card.links,expectedLinks,card.id);
  }
  assert.deepEqual(observed,new Set(gap.map(row=>row.id)));
  assert.match(bySlug('summon-fey').text,/12 \+ круг ячейки.*30 \+ 10/s);
  assert.match(bySlug('summon-fey').text,/Сердитый.*Довольный.*Игривый/s);
  assert.match(bySlug('summon-shadowspawn').text,/35 \+ 15.*Ярость.*Уныние.*Страх/s);
  assert.match(bySlug('summon-undead').text,/30 у призрачной и гнилой, 20 у скелетной/);
  assert.match(bySlug('summon-undead').text,/отравляет.*Когти.*парализует/s);
  assert.match(bySlug('tiny-servant').text,/КД 15, 10 хитов.*1к4 \+ 3 дробящего/s);
  assert.match(bySlug('spirit-shroud').text,/два полных круга ячейки выше 3-го/);
});

test('all 74 third-circle spells appear, and the 18 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const gameBefore = store.read();
    store.update({expectedRevision:gameBefore.revision, mutationId:randomUUID(), label:'Учебные ячейки',
      state:{...gameBefore.state, slots:{...gameBefore.state.slots,3:2}, concentration:null}});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'third-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('third-circle','third-circle-view',{write:true});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'3',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('spirit-shroud'));
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,18);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,18);
    assert.equal(owner.catalog.search(new URLSearchParams({kind:'spell',level:'3',limit:'100'})).entries.length,74);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,18);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('spirit-shroud').id,{kind:'slot',level:3});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Покров духа');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().state.slots[3],game.state.slots[3]-1);
  } finally {store.close();}
});
