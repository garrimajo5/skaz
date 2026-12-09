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
const current=read('legacy-2014-upper-circle-summaries');
const previous=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5','legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries','legacy-2014-second-circle-summaries','legacy-2014-third-circle-summaries','legacy-2014-fourth-circle-summaries','legacy-2014-fifth-circle-summaries','legacy-2014-sixth-circle-summaries','legacy-2014-seventh-circle-summaries'].map(read);
const fold = name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const bySlug = slug=>current.entries.find(card => card.id.endsWith(':spell:'+slug));

test('the 15 entries close circles eight and nine with in-app rules and links', ()=>{
  const supplied = new Set(previous.flatMap(pack=>pack.entries).filter(card=>card.spell.level>=8).map(card=>fold(card.name.en)));
  const gap = read('spell-catalog-gap-2014').missing.filter(row=>row.level>=8&&!supplied.has(fold(row.en)));
  const witnesses = read('dndsu-spell-index-metadata').records;
  const cards = validateCatalog(current);
  const observed = new Set();
  const standardIds = new Set(bundledCatalog().bundle.entries.map(card=>card.id));
  assert.equal(cards.length,15);
  assert.equal(cards.filter(card=>card.spell.level===8).length,8);
  assert.equal(cards.filter(card=>card.spell.level===9).length,7);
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
  assert.match(bySlug('tsunami').text,/6к10.*5к10.*раза за раунд.*проверку Силы/s);
  assert.equal(bySlug('tsunami').spell.range.type,'sight');
  assert.equal(bySlug('telepathy').spell.range.type,'unlimited');
  assert.match(bySlug('reality-break').text,/1–2.*3–5.*6–8.*9–10/s);
  assert.match(bySlug('blade-of-disaster').text,/18–20.*12к12/);
  assert.match(bySlug('mass-polymorph').text,/сохраняет свои хиты.*нельзя заменить/s);
  assert.match(bySlug('ravenous-void').text,/первом входе за ход.*5к10/);
  assert.match(bySlug('ravenous-void').text,/твоего хода, незакреплённые предметы.*Существо.*в начале каждого своего хода/s);
  assert.match(bySlug('tsunami').text,/не может двигаться само, но волна продолжает его нести/);
  assert.match(bySlug('dark-star').text,/оглохшие, пока целиком находятся в сфере/);
  assert.match(bySlug('mass-polymorph').text,/действия цели ограничены возможностями её нового облика/i);
  assert.match(bySlug('time-ravage').text,/скорость ходьбы цели вдвое меньше/);
  assert.match(bySlug('illusory-dragon').text,/нет прямой линии видимости до дракона/);
  assert.match(bySlug('time-ravage').text,/30 дней.*«Желание» или «Высшее восстановление».*9-го круга/s);
});

test('all 524 indexed spells appear, and the final 15 cards work in the protected book and cast flow', ()=>{
  const store=openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    store.catalog.importEntries(read('legacy-2014-greater-steed-forms'),{apply:true});
    for (const pack of previous) store.catalog.importEntries(pack,{apply:true});
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'upper-circle',displayName:'Учебный круг',campaignId,characterId});
    const owner=store.forUser('upper-circle','upper-circle-view',{write:true});
    owner.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,
      sheet:{ruleset:'5e-2014',ancestry:'',className:'Учебный волшебник',subclass:'',level:17,
        counters:[{id:'slot-ninth',name:'Ячейки 9 круга',current:2,max:2}]}});
    const search=card=>catalogWithSpellSourceLinks(owner.catalog,new URLSearchParams({
      kind:'spell',q:card.name.ru,level:String(card.spell.level),source:card.source.title,includeSpellSourceLinks:'1',
    }));
    const before=search(bySlug('abi-dalzims-horrid-wilting'));
    assert.equal(before.spellSourceLinks.items[0]?.source.title,'Elemental Evil Player’s Companion');
    assert.equal(search(bySlug('blade-of-disaster')).spellSourceLinks.items[0]?.source.title,'Tasha’s Cauldron of Everything');
    assert.equal(search(bySlug('telepathy')).spellSourceLinks.items[0]?.source.title,"Player's Handbook");
    assert.equal(before.entries.length,0);
    assert.equal(before.spellSourceLinks.items.length,1);
    assert.equal(store.catalog.importEntries(current,{apply:true}).added,15);
    assert.equal(store.catalog.importEntries(current,{apply:true}).unchanged,15);
    assertPlayableIndexedSpells(owner.catalog,[46,79,88,74,53,62,48,28,24,22]);
    for(const card of current.entries) {
      const result=search(card);
      assert.ok(result.entries.some(entry=>entry.id===card.id&&entry.text===card.text),card.id);
      assert.ok(!result.spellSourceLinks.items.some(link=>link.name.ru===card.name.ru),card.id);
      owner.setSpell({mutationId:randomUUID(),expectedRevision:owner.read().revision,characterId,catalogId:card.id,status:'prepared'});
    }
    const exported=owner.exportActive(15);
    assert.equal(exported.spellbook.length,15);
    const exportIds=new Set(exported.catalog.entries.map(entry=>entry.id));
    for(const card of current.entries) assert.ok(exportIds.has(card.id),card.id);
    const game=owner.read();
    const command=Casting.prepare({...game,spellbook:owner.spellbook().entries},bySlug('blade-of-disaster').id,{kind:'counter',counterId:'slot-ninth',level:9});
    const record={mutationId:randomUUID(),expectedRevision:game.revision,context:game.context,
      resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum};
    assert.equal(owner.changeResource(record).state.concentration,'Клинок разрушения');
    assert.equal(owner.changeResource(record).replayed,true);
    assert.equal(owner.read().characterSheet.counters[0].current,game.characterSheet.counters[0].current-1);
  } finally {store.close();}
});
