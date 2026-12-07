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
const current=read('legacy-2014-first-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id === 'legacy:2014:spell:'+slug);

test('the 12 remaining entries close the indexed first circle and preserve edition data', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===1).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===1&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  assert.equal(cards.length,12);
  for (const card of cards) {
    const row=gap.find(row=>fold(row.en)===fold(card.name.en));
    const witness=witnesses.find(item=>item.pageId===row?.id);
    assert.ok(witness,card.id);
    assert.ok(!observed.has(row.id),card.id);
    observed.add(row.id);
    const {level,school,components,ritual,concentration}=card.spell;
    const expected = card.id === 'legacy:2014:spell:jims-magic-missile'
      ? {...witness.fields,components:['S','V']} : witness.fields;
    assert.deepEqual({level,school,components,ritual,concentration},expected);
    assert.equal(card.ruleset,'5e-2014');
    assert.equal(card.source.url,row.publisher.url);
    assert.equal(card.name.ru,row.ru);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({...card,text:card.text+' Другая версия.'}),false);
  }
  assert.deepEqual(observed,new Set(gap.map(row=>row.id)));
  const ceremony=bySlug('ceremony');
  assert.equal(ceremony.spell.ritual,true);
  assert.equal(ceremony.text.split('\n').filter(line=>line.startsWith('•')).length,6);
  assert.doesNotMatch(ceremony.text,/Вручение/);
  assert.match(bySlug('jims-magic-missile').text,/5к4/);
  assert.match(bySlug('jims-magic-missile').text,/компонент R.*1 зм/);
  assert.match(bySlug('chaos-bolt').text,/1 — кислота.*8 — звук/);
  assert.equal(Casting.castingGroup(bySlug('silvery-barbs').spell),'reaction');
});

test('all 79 first-circle spells appear, and the 12 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'last-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('last-circle','last-circle-view',{write:true});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'1',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('silvery-barbs'));
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,12);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,12);
    assert.equal(owner.catalog.search(new URLSearchParams({kind:'spell',level:'1',limit:'100'})).entries.length,79);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.source.url===card.source.url),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,12);
    assert.equal(exported.catalog.entries.length,12);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('tashas-caustic-brew').id,{kind:'slot',level:1});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Едкое варево Таши');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().state.slots[1],game.state.slots[1]-1);
  } finally {store.close();}
});
