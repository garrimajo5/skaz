import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';
import {assertPlayableIndexedSpells} from './playable-indexed-spell-coverage-2014.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const current=read('legacy-2014-seventh-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries','legacy-2014-second-circle-summaries','legacy-2014-third-circle-summaries','legacy-2014-fourth-circle-summaries','legacy-2014-fifth-circle-summaries','legacy-2014-sixth-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id.endsWith(':spell:'+slug));

test('the 8 entries close the indexed seventh circle with internal magen statistics', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===7).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===7&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  const standardIds = new Set(bundledCatalog().bundle.entries.map(card=>card.id));
  assert.equal(cards.length,8);
  for (const card of cards) {
    const row=gap.find(row=>row.publisher.url===card.source.url);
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
    for (const id of card.links) assert.ok(standardIds.has(id),id);
  }
  assert.deepEqual(observed,new Set(gap.map(row=>row.id)));
  const magen = bySlug('create-magen');
  assert.match(magen.text,/Демос.*51 хит.*Гальван.*68 хитов.*Гипнос.*34 хита/s);
  assert.match(magen.text,/максимум хитов уменьшается.*снижение не меньше 1/);
  assert.deepEqual(magen.links, ['srd51:2014:spell:wish', 'srd51:2014:spell:suggestion']);
  assert.match(bySlug('crown-of-stars').text,/выше 7-го добавляет две звезды/);
  assert.equal(bySlug('crown-of-stars').spell.concentration,false);
  assert.equal(bySlug('dream-of-the-blue-veil').spell.concentration,false);
  assert.match(bySlug('tether-essence').text,/не больше 30 фт.*с помехой/);
  assert.equal(bySlug('temple-of-the-gods').links.length,3);
  assert.match(bySlug('temple-of-the-gods').text,/открывать и закрывать.*Эфирный план/s);
  assert.match(bySlug('whirlwind').text,/незакреплённые предметы.*первом за ход.*само входит.*смерч появляется либо перемещается/s);
  assert.match(bySlug('whirlwind').text,/10к6 дробящего.*спасается Силой.*3к6 × 10 фт/s);
});

test('all 478 indexed spells through the seventh circle appear, and the 8 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    store.catalog.importEntries(read('legacy-2014-greater-steed-forms'),{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'seventh-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('seventh-circle','seventh-circle-view',{write:true});
    owner.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,
      sheet:{ruleset:'5e-2014',ancestry:'',className:'Учебный волшебник',subclass:'',level:13,
        counters:[{id:'slot-seventh',name:'Ячейки 7 круга',current:2,max:2}]}});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'7',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('whirlwind'));
    assert.equal(before.spellSourceLinks.items[0]?.source.title,'Elemental Evil Player’s Companion');
    assert.equal(search(bySlug('crown-of-stars')).spellSourceLinks.items[0]?.source.title,'Xanathar’s Guide to Everything');
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,8);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,8);
    assertPlayableIndexedSpells(owner.catalog,[46,79,88,74,53,62,48,28]);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,8);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('whirlwind').id,{kind:'counter',counterId:'slot-seventh',level:7});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Смерч');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().characterSheet.counters[0].current,game.characterSheet.counters[0].current-1);
  } finally {store.close();}
});
