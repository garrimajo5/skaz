import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Casting from '../client/casting.js';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {catalogWithSpellSourceLinks} from '../server/spell-source-links.mjs';
import {openStore} from '../server/store.mjs';
import {compareNames} from '../scripts/audit-dndsu-names.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const current=read('legacy-2014-fifth-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries','legacy-2014-second-circle-summaries','legacy-2014-third-circle-summaries','legacy-2014-fourth-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id === 'legacy:2014:spell:'+slug);

test('the 16 entries close the indexed fifth circle with internal summon statistics', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level===5).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level===5&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  const standardIds = new Set(bundledCatalog().bundle.entries.map(card=>card.id));
  assert.equal(cards.length,16);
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
  assert.match(bySlug('create-spelljamming-helm').text,/5 000 зм.*100 миллионов миль/s);
  assert.match(bySlug('summon-celestial').text,/мстителя или защитника.*1к10 временных хитов/s);
  assert.match(bySlug('summon-draconic-spirit').text,/14 \+ круг ячейки.*одно сопротивление духа.*дух использует дыхание/s);
  assert.match(bySlug('negative-energy-flood').text,/без спасброска.*временные хиты.*5к12/);
  assert.match(bySlug('infernal-calling').text,/опасностью до 6.*3к6 минут.*Талисман/s);
  assert.match(bySlug('temporal-shunt').text,/совершает бросок атаки или накладывает заклинание/);
  assert.match(bySlug('wall-of-light').text,/длина стены уменьшается на 10 фт/);
});

test('all 402 indexed spells through the fifth circle appear, and the 16 new cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'fifth-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('fifth-circle','fifth-circle-view',{write:true});
    owner.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,
      sheet:{ruleset:'5e-2014',ancestry:'',className:'Учебный волшебник',subclass:'',level:9,
        counters:[{id:'slot-fifth',name:'Ячейки 5 круга',current:2,max:2}]}});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:'5',source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('holy-weapon'));
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,16);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,16);
    const visible = [];
    for (const [level,count] of [[0,46],[1,79],[2,88],[3,74],[4,53],[5,62]]) {
      const page = owner.catalog.search(new URLSearchParams({kind:'spell',level:String(level),limit:'100'}));
      assert.equal(page.entries.length,count,'Circle '+level);
      visible.push(...page.entries);
    }
    const index = read('dndsu-spell-index-metadata').records.filter(row=>row.fields.level<=5);
    const observations = index.map(({pageId,url,en})=>({id:pageId,url,en}));
    const levels = new Map(index.map(row=>[row.pageId,row.fields.level]));
    const urls = new Set(observations.map(row=>row.url));
    const aliases = read('dndsu-name-aliases').filter(alias=>urls.has(alias.url));
    const helm = index.find(row=>row.pageId==='dndsu:spells:4761');
    assert.equal(helm.en,'Creating spelljamming helm');
    aliases.push({url:helm.url,ids:[bySlug('create-spelljamming-helm').id],reason:'Publisher title Create Spelljamming Helm'});
    const mapped = compareNames(observations,visible,aliases);
    const matchedIds = new Set();
    const visibleById = new Map(visible.map(card=>[card.id,card]));
    assert.equal(visibleById.size,402);
    assert.equal(mapped.length,402);
    for(const row of mapped){
      assert.equal(row.candidateIds.length,1,row.id);
      const [id] = row.candidateIds;
      const card = visibleById.get(id);
      assert.equal(card.spell.level,levels.get(row.id),id);
      assert.equal(typeof card.text,'string',id);
      assert.ok(card.text.trim(),id);
      assert.equal(card.ruleset,'5e-2014',id);
      assert.ok(!matchedIds.has(id),id);
      matchedIds.add(id);
    }
    assert.equal(matchedIds.size,402);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,16);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('holy-weapon').id,{kind:'counter',counterId:'slot-fifth',level:5});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Священное оружие');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().characterSheet.counters[0].current,game.characterSheet.counters[0].current-1);
  } finally {store.close();}
});
