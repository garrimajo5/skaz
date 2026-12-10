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
const current=read('legacy-2014-fourth-circle-summaries');
const mountForms=read('legacy-2014-greater-steed-forms');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries','legacy-2014-second-circle-summaries','legacy-2014-third-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id === 'legacy:2014:spell:'+slug);

test('the 14 entries close the indexed fourth circle with internal summon statistics', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===4).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===4&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  const linkedIds = new Set([...bundledCatalog().bundle.entries,...mountForms.entries].map(card=>card.id));
  assert.equal(cards.length,14);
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
    for (const id of card.links) assert.ok(linkedIds.has(id),id);
  }
  assert.deepEqual(observed,new Set(gap.map(row=>row.id)));
  assert.match(bySlug('sickening-radiance').text,/впервые за ход/);
  assert.match(bySlug('find-greater-steed').text,/грифона.*перитона.*драконнеля/s);
  assert.match(bySlug('find-greater-steed').text,/Перитон:.*33 хита.*Драконнель:.*58 хитов/s);
  assert.match(bySlug('summon-aberration').text,/Бехолдер.*Слаад.*Звёздное порождение/s);
  assert.match(bySlug('summon-construct').text,/Глина.*Металл.*Камень/s);
  assert.match(bySlug('summon-elemental').text,/50 \+ 10.*Воздух сопротивляется/s);
  assert.match(bySlug('spirit-of-death').text,/Бонусным действием.*преследования/s);
});

test('all 53 fourth-circle spells appear, and the 14 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    store.catalog.importEntries(mountForms,{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'fourth-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('fourth-circle','fourth-circle-view',{write:true});
    owner.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,
      sheet:{ruleset:'5e-2014',ancestry:'',className:'Учебный волшебник',subclass:'',level:7,
        counters:[{id:'slot-fourth',name:'Ячейки 4 круга',current:2,max:2}]}});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'4',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('sickening-radiance'));
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,14);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,14);
    assert.equal(owner.catalog.search(new URLSearchParams({kind:'spell',level:'4',limit:'100'})).entries.length,53);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,14);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('sickening-radiance').id,{kind:'counter',counterId:'slot-fourth',level:4});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Болезненное сияние');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().characterSheet.counters[0].current,game.characterSheet.counters[0].current-1);
  } finally {store.close();}
});

test('reviewed spell import installs only missing canonical links and keeps existing editions', () => {
  const store = openStore(':memory:');
  try {
    const steed = bySlug('find-greater-steed');
    const griffon = 'srd51:2014:monster:griffon';
    const stock = bundledCatalog().bundle.entries;
    const existing = stock.find(entry => entry.id === griffon);
    const unrelated = stock.find(entry => entry.name.en === 'Zombie').id;
    const get = id => store.catalog.lookup(new URLSearchParams({id})).entry;
    store.catalog.importEntries({schemaVersion:1,entries:[existing]},{apply:true});
    const options = {withBundledLinks:true};
    assert.throws(() => store.catalog.importEntries(current,{apply:true}),{status:422});
    assert.equal(store.catalog.coverage().total,1);
    const changed = {...current,entries:[{...steed,text:steed.text+' Другая версия.'}]};
    assert.throws(() => store.catalog.importEntries(changed,{...options,apply:true}),{status:422});
    const links = [
      ...steed.links.filter(id => id !== griffon), ...bySlug('gate-seal').links,
      'srd51:2014:mechanic:prone','srd51:2014:spell:conjure-animals',
      'srd51:2014:mechanic:dash','srd51:2014:mechanic:disengage','srd51:2014:mechanic:dodge',
      'srd51:2014:mechanic:opportunity-attacks','srd51:2014:mechanic:reactions',
      'srd51:2014:mechanic:bonus-action-spell','srd51:2014:spell:counterspell',
      'srd51:2014:spell:shield','srd51:2014:spell:magic-missile',
      'srd51:2014:monster:camel','srd51:2014:monster:elk','srd51:2014:monster:mastiff',
      'srd51:2014:monster:pony','srd51:2014:monster:warhorse','srd51:2014:mechanic:concentration',
      'srd51:2014:spell:teleportation-circle','srd51:2014:mechanic:incapacitated',
      'srd51:2014:spell:sleet-storm',
      'srd51:2014:monster:brown-bear','srd51:2014:monster:ape','srd51:2014:monster:wolf',
      'srd51:2014:monster:dretch','srd51:2014:monster:quasit','srd51:2014:monster:vrock',
      'srd51:2014:mechanic:poisoned','srd51:2014:mechanic:frightened','srd51:2014:mechanic:invisible','srd51:2014:mechanic:stunned','srd51:2014:mechanic:exhaustion',
    ];
    const preview = store.catalog.importEntries(current,options);
    assert.deepEqual(new Set(preview.bundledLinks),new Set(links));
    assert.equal(preview.bundledLinks.length,links.length);
    assert.equal(preview.added,current.entries.length+links.length);
    assert.equal(store.catalog.coverage().total,1);
    const first = store.catalog.importEntries(current,{...options,apply:true});
    assert.equal(first.added,preview.added);
    assert.deepEqual(first.bundledLinks,preview.bundledLinks);
    assert.deepEqual(get(griffon),existing);
    for(const id of links) assert.equal(get(id).id,id);
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'linked-owner',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('linked-owner','linked-view',{write:true});
    const detail=owner.catalog.lookup(new URLSearchParams({id:steed.id}));
    assert.deepEqual(new Set(detail.related.map(card=>card.id)),new Set(steed.links));
    assert.throws(() => get(unrelated),{status:404});
    const again = store.catalog.importEntries(current,{...options,apply:true});
    assert.equal(again.added,0);
    assert.equal(again.unchanged,current.entries.length);
    assert.deepEqual(again.bundledLinks,[]);
  } finally {store.close();}
});

test('reviewed spell import rejects an installed link hidden from the protected reader', () => {
  const store = openStore(':memory:');
  try {
    const griffon = bundledCatalog().bundle.entries.find(entry => entry.id === 'srd51:2014:monster:griffon');
    const changed = {...griffon, text:'Ранее изменённая карточка'};
    store.catalog.importEntries({schemaVersion:1,entries:[changed]},{apply:true});
    for (const apply of [false,true]) {
      assert.throws(() => store.catalog.importEntries(current,{apply,withBundledLinks:true}),{status:409});
    }
    assert.equal(store.catalog.coverage().total,1);
    assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:changed.id})).entry,changed);
  } finally {store.close();}
});
