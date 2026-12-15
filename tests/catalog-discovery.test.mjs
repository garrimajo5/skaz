import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, readdirSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {reviewedSupplementalReferences} from '../server/bundled-catalog.mjs';

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  return store;
}

const parameters = fields => new URLSearchParams(fields);
const search = (store, fields) => store.catalog.search(parameters(fields));

test('spell filters combine the published class or subclass list with casting time, components and source', t => {
  const store = fixture(t);
  const title = 'System Reference Document 5.1';
  const base = {kind: 'spell', q: 'fireball', level: '3', spellClass: 'wizard', castingGroup: 'action', component: 'V,S,M', source: title};
  assert.deepEqual(search(store, base).entries.map(row => row.name.en), ['Fireball']);
  assert.equal(search(store, {...base, spellClass: 'cleric'}).total, 0);
  assert.equal(search(store, {...base, castingGroup: 'reaction'}).total, 0);
  assert.equal(search(store, {...base, source: 'Another book'}).total, 0);
  const expanded = search(store, {kind: 'spell', q: 'fireball', level: '3', spellClass: 'warlock', spellSubclass: 'warlock-fiend'});
  assert.deepEqual(expanded.entries.map(row => row.name.en), ['Fireball']);
  assert.equal(search(store, {kind: 'spell', q: 'fireball', level: '3', spellClass: 'warlock'}).total, 0);
  assert.throws(() => search(store, {...base, spellSubclass: 'cleric-life'}), {status: 400});
  assert.throws(() => search(store, {...base, component: 'S,S'}), {status: 400});
  assert.throws(() => search(store, {kind:'item', castingGroup:'reaction'}), {status: 400});
});

test('class filters accept reviewed predecessors and reject a differently named or edited card with the same ID', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url))).entries;
  const counterspell = prior.find(row => row.id === 'srd51:2014:spell:counterspell');
  const fireball = prior.find(row => row.id === 'srd51:2014:spell:fireball');
  const unreviewed = {...fireball, name:{ru:'Вымышленная вспышка',en:'Synthetic Flash'}, text:'Личное описание.', links:[]};
  store.catalog.importEntries({schemaVersion:1, entries:[counterspell,unreviewed]},{apply:true});
  assert.equal(search(store,{kind:'spell',q:'synthetic flash'}).total,1);
  assert.equal(search(store,{kind:'spell',q:'synthetic flash',spellClass:'wizard'}).total,0);
  assert.equal(search(store,{kind:'spell',q:'synthetic flash',spellSubclass:'warlock-fiend'}).total,0);
  assert.equal(search(store,{kind:'spell',q:'counterspell',spellClass:'wizard'}).entries[0]?.id,counterspell.id);
});

test('legacy PHB class filters find verified cards without adding spells to the character', t => {
  const store = fixture(t);
  const title = "Player's Handbook";
  const packs = ['phb-2014-low-circle-summaries', 'phb-2014-spell-summaries-2-5', 'legacy-2014-upper-circle-summaries'];
  const entries = packs.flatMap(name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json', import.meta.url), 'utf8')).entries);
  const cases = [
    {spellId:'phb:2014:spell:tsunami', name:'Tsunami', level:'8', spellClass:'druid', otherClass:'wizard'},
    {spellId:'phb:2014:spell:power-word-heal', name:'Power Word Heal', level:'9', spellClass:'bard', otherClass:'cleric'},
    {spellId:"phb:2014:spell:blade-ward", name:"Blade Ward", level:"0", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:friends", name:"Friends", level:"0", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:chromatic-orb", name:"Chromatic Orb", level:"1", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:ray-of-sickness", name:"Ray of Sickness", level:"1", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:witch-bolt", name:"Witch Bolt", level:"1", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:cloud-of-daggers", name:"Cloud of Daggers", level:"2", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:crown-of-madness", name:"Crown of Madness", level:"2", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:phantasmal-force", name:"Phantasmal Force", level:"2", spellClass:'wizard', otherClass:'paladin'},
    {spellId:"phb:2014:spell:feign-death", name:"Feign Death", level:"3", spellClass:'wizard', otherClass:'paladin'},
  ];
  const phbCards = cases.map(({spellId}) => entries.find(row => row.id === spellId));
  assert.equal(search(store, {kind:'spell', source:title, spellClass:'druid'}).total, 0);
  assert.equal(store.catalog.importEntries({schemaVersion:1, entries:phbCards}, {apply:true}).added, cases.length);
  const before = store.read();
  const spellbook = store.spellbook();

  for (const {spellId, name, level, spellClass, otherClass} of cases) {
    const filters = {kind:'spell', q:name, level, source:title, spellClass};
    assert.deepEqual(search(store, filters).entries.map(row => row.id), [spellId]);
    assert.equal(search(store, {...filters, spellClass:otherClass}).total, 0);
    assert.equal(search(store, {...filters, level:'7'}).total, 0);
    assert.equal(search(store, {...filters, source:'System Reference Document 5.1'}).total, 0);
  }

  assert.equal(search(store, {kind:'spell', q:'Gust of Wind', spellClass:'druid'}).entries[0]?.id, 'srd51:2014:spell:gust-of-wind');
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.spellbook(), spellbook);
});

test('a same-ID personal or changed PHB card does not get a verified class match', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {entries} = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-upper-circle-summaries.json', import.meta.url), 'utf8'));
  const tsunami = entries.find(row => row.id === 'phb:2014:spell:tsunami');
  const changedTsunami = {...tsunami, text:'Вымышленная версия с другими правилами.'};
  const powerWord = entries.find(row => row.id === 'phb:2014:spell:power-word-heal');
  const personalPowerWord = {...powerWord, source:{...powerWord.source, usage:'personal'}};
  store.catalog.importEntries({schemaVersion:1, entries:[changedTsunami,personalPowerWord]}, {apply:true});

  for (const {card, spellClass} of [{card:changedTsunami,spellClass:'druid'},{card:personalPowerWord,spellClass:'bard'}]) {
    const filters = {kind:'spell', q:card.name.en};
    assert.deepEqual(search(store, filters).entries.map(row => row.id), [card.id]);
    assert.equal(search(store, {...filters, spellClass}).total, 0);
  }
});

test('reviewed PHB class lists cover 67 base memberships and preserve all 42 unfiltered cards', t => {
  const store = fixture(t);
  const title = "Player's Handbook";
  const readPack = name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json', import.meta.url), 'utf8'));
  const {classes} = readPack('phb-2014-class-spells');
  const packs = ['phb-2014-low-circle-summaries', 'phb-2014-spell-summaries-2-5',
    'legacy-2014-sixth-circle-summaries', 'legacy-2014-upper-circle-summaries'];
  const phbCards = packs.flatMap(name => readPack(name).entries).filter(card => card.id.startsWith('phb:'));
  assert.equal(phbCards.length,42);
  assert.equal(store.catalog.importEntries({schemaVersion:1, entries:phbCards}, {apply:true}).added,42);
  const before = store.read();
  const book = store.spellbook();
  const cardsById = new Map(phbCards.map(card => [card.id,card]));
  const totals = {bard:8, cleric:1, druid:5, paladin:14, ranger:9, sorcerer:9, warlock:10, wizard:11};
  const base = {kind:'spell', source:title, sort:'level'};
  const confirmed = new Set();

  assert.deepEqual(Object.keys(classes).sort(),Object.keys(totals));
  for (const [spellClass, expectedTotal] of Object.entries(totals)) {
    const evidence = classes[spellClass];
    const expectedIds = evidence.map(({spellId}) => spellId);
    assert.equal(new Set(expectedIds).size,expectedTotal,spellClass);
    const filters = {...base, spellClass};
    const all = search(store, filters);
    assert.equal(all.total,expectedTotal,spellClass);
    assert.deepEqual(all.entries.map(card => card.id).sort(),expectedIds.sort(),spellClass);
    assert.deepEqual(search(store, {...filters,limit:'3',offset:'3'}).entries,all.entries.slice(3,6),spellClass);

    for (const {spellId,classListUrl,legacyCardUrl} of evidence) {
      confirmed.add(spellId);
      assert.equal(cardsById.get(spellId)?.source.url,legacyCardUrl,spellId);
      const url = new URL(classListUrl);
      assert.equal(url.origin,'https://www.dndbeyond.com');
      if (spellId === 'phb:2014:spell:telepathy') {
        assert.equal(spellClass,'wizard');
        assert.equal(classListUrl,'https://www.dndbeyond.com/spells?filter-class=8&filter-search=Telepathy&filter-level=8');
      } else {
        assert.match(url.pathname,new RegExp('^/spells/class/[1-8]-'+spellClass+'$'));
      }
    }
  }

  assert.equal(confirmed.size,42);
  assert.ok(phbCards.filter(card => card.spell.level<=5).every(card => confirmed.has(card.id)));
  assert.equal(search(store,base).total,42);
  assert.equal(search(store, {...base, q:'Telepathy'}).entries[0]?.id,'phb:2014:spell:telepathy');
  assert.deepEqual(search(store, {...base, q:'Телепатия',spellClass:'wizard',level:'8'}).entries.map(card => card.id), ['phb:2014:spell:telepathy']);
  assert.equal(search(store, {...base, q:'Telepathy',spellClass:'paladin'}).total,0);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('class filters preserve 118 EEPC memberships and add four separately sourced PotA corrections', t => {
  const store = fixture(t);
  const title = 'Elemental Evil Player’s Companion';
  const readPack = name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json', import.meta.url), 'utf8'));
  const {classes, sourceUrl, sourceSha256} = readPack('eepc-2014-class-spells');
  const corrections = readPack('pota-2014-class-spells');
  const audit = readPack('eepc-pota-fifth-printing-comparison-2014');
  const errata = audit.publisherSources.potaErrata;
  assert.equal(corrections.sourceUrl,errata.url);
  assert.equal(corrections.sourceSha256,errata.sha256);
  assert.equal(corrections.sourceVersion,errata.version);
  assert.equal(corrections.targetPrinting,'5th');
  assert.equal(corrections.sourcePdfPage,2);
  assert.equal(corrections.ruleset,'5e-2014');
  assert.deepEqual(Object.entries(corrections.classes).flatMap(([classId, rows]) =>
    rows.map(({spellId, level, printedPage, observationId}) => [classId,spellId,level,printedPage,observationId])),
  [
    ['sorcerer','eepc:2014:spell:absorb-elements',1,231,'dndsu:spells:401'],
    ['sorcerer','eepc:2014:spell:tidal-wave',3,231,'dndsu:spells:403'],
    ['sorcerer','eepc:2014:spell:whirlwind',7,231,'dndsu:spells:408'],
    ['wizard','eepc:2014:spell:warding-wind',2,232,'dndsu:spells:381'],
  ]);
  for (const [classId, rows] of Object.entries(corrections.classes)) {
    for (const {spellId, level, printedPage, observationId} of rows) {
      const expected = audit.classListChecks.find(row=>row.observationId===observationId);
      assert.equal(classId,expected.class);
      assert.equal(level,expected.level);
      assert.equal(printedPage,expected.potaPrintedPage);
      assert.ok(expected.digitalLocator.cardUrl.endsWith('-'+spellId.split(':').at(-1)));
      assert.deepEqual(expected.presentInEepcClassList,{ee2015:false,ee2016:false});
    }
  }
  const publisher = readPack('eepc-spell-inventory-2014').publisherSources.find(row => row.id==='ee2016');
  assert.equal(sourceUrl,publisher.url);
  assert.equal(sourceSha256,publisher.sha256);
  const packs = ['eepc-2014-spell-summaries', 'eepc-2014-low-circle-summaries', 'eepc-2014-spell-summaries-2-5',
    'legacy-2014-sixth-circle-summaries', 'legacy-2014-seventh-circle-summaries', 'legacy-2014-upper-circle-summaries'];
  const cards = packs.flatMap(name => readPack(name).entries).filter(card => card.id.startsWith('eepc:'));
  assert.equal(cards.length,43);
  assert.ok(cards.every(card=>card.source.title===title));
  assert.equal(store.catalog.importEntries({schemaVersion:1, entries:cards}, {apply:true}).added,43);
  const before = store.read();
  const book = store.spellbook();
  const byId = new Map(cards.map(card=>[card.id,card]));
  const totals = {bard:5, druid:32, ranger:3, sorcerer:31, warlock:10, wizard:37};
  const base = {kind:'spell', source:title, sort:'level'};
  const confirmed = new Set();

  assert.deepEqual(Object.keys(classes).sort(),Object.keys(totals));
  for (const [spellClass, expectedTotal] of Object.entries(totals)) {
    const evidence = classes[spellClass];
    const baselineIds = evidence.map(row=>row.spellId);
    const additions = corrections.classes[spellClass] ?? [];
    const expectedIds = [...baselineIds,...additions.map(row=>row.spellId)];
    assert.equal(new Set(baselineIds).size,expectedTotal,spellClass);
    for (const {spellId,level} of additions) {
      assert.equal(baselineIds.includes(spellId),false);
      const card = byId.get(spellId);
      assert.equal(card.spell.level,level);
      const nameAndLevel = {kind:'spell',spellClass,q:card.name.en,level:String(level)};
      for (const filters of [nameAndLevel,{...nameAndLevel,source:title}]) {
        const [result] = search(store,filters).entries;
        assert.equal(result.id,spellId);
        assert.equal(result.text,card.text);
        assert.deepEqual(result.source,card.source);
      }
    }
    const filters = {...base, spellClass};
    const all = search(store,filters);
    assert.equal(all.total,expectedTotal+additions.length,spellClass);
    assert.deepEqual(all.entries.map(card=>card.id).sort(),expectedIds.sort(),spellClass);
    assert.deepEqual(search(store,{...filters,limit:'7',offset:'7'}).entries,all.entries.slice(7,14),spellClass);
    for(const {spellId,level,sourcePage} of evidence){
      confirmed.add(spellId);
      assert.equal(byId.get(spellId)?.spell.level,level,spellId);
      assert.ok([12,13,14].includes(sourcePage),spellId);
    }
  }

  assert.equal(confirmed.size,43);
  assert.equal(search(store,base).total,43);
  assert.equal(search(store,{...base,spellClass:'cleric'}).total,0);
  assert.equal(search(store,{...base,spellClass:'paladin'}).total,0);
  assert.deepEqual(search(store,{...base,spellClass:'bard',q:'Skywrite',level:'2',ritual:'true'}).entries.map(card=>card.id),['eepc:2014:spell:skywrite']);
  assert.deepEqual(search(store,{...base,spellClass:'ranger',q:'Absorb Elements',level:'1'}).entries.map(card=>card.id),['eepc:2014:spell:absorb-elements']);
  assert.deepEqual(search(store,{...base,spellClass:'sorcerer',q:'Absorb Elements',level:'1'}).entries.map(card=>card.id),['eepc:2014:spell:absorb-elements']);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('PotA class corrections apply only to reviewed versions of the existing cards', t => {
  const store = fixture(t);
  const readPack = name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json', import.meta.url), 'utf8'));
  const spell = (pack,slug) => readPack(pack).entries.find(card=>card.id==='eepc:2014:spell:'+slug);
  const absorb = spell('eepc-2014-spell-summaries','absorb-elements');
  const wind = spell('eepc-2014-spell-summaries-2-5','warding-wind');
  const edited = {...absorb,text:absorb.text+' Личная игровая заметка.'};
  const personal = {...wind,source:{...wind.source,usage:'personal'}};
  store.catalog.importEntries({schemaVersion:1,entries:[edited,personal]},{apply:true});
  for (const [card,spellClass] of [[edited,'sorcerer'],[personal,'wizard']]) {
    const query = {kind:'spell',q:card.name.en,level:String(card.spell.level)};
    assert.ok(search(store,query).entries.some(row=>row.id===card.id));
    assert.equal(search(store,{...query,spellClass}).total,0);
  }
});

test('reviewed Xanathar lists cover 117 base memberships for 52 spell cards', t => {
  const store = fixture(t);
  const title = 'Xanathar’s Guide to Everything';
  const readPack = name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json', import.meta.url), 'utf8'));
  const {classes} = readPack('xge-2014-class-spells');
  const packs = ['cantrip-summaries', 'first-circle-summaries', 'second-circle-summaries',
    'third-circle-summaries', 'fourth-circle-summaries', 'fifth-circle-summaries',
    'sixth-circle-summaries', 'seventh-circle-summaries', 'upper-circle-summaries'];
  const cards = packs.flatMap(pack => readPack('legacy-2014-'+pack).entries)
    .filter(card => card.source.title === title);
  assert.equal(cards.length,52);
  const installed=store.catalog.importEntries({schemaVersion:1, entries:cards}, {apply:true,withBundledLinks:true});
 assert.deepEqual(new Set(installed.bundledLinks),new Set(['legacy:2014:monster:dragonnel','legacy:2014:monster:peryton']));
 assert.equal(installed.added-installed.bundledLinks.length,52);
  const before = store.read();
  const book = store.spellbook();
  const byId = new Map(cards.map(card => [card.id,card]));
  const totals = {bard:7, cleric:7, druid:8, paladin:3, ranger:6, sorcerer:21, warlock:26, wizard:39};
  const base = {kind:'spell', source:title, sort:'level'};
  const covered = new Set();
  let lowMemberships = 0;

  assert.deepEqual(Object.keys(classes).sort(),Object.keys(totals));
  for (const [spellClass, expectedTotal] of Object.entries(totals)) {
    const rows = classes[spellClass];
    const expectedIds = rows.map(row => row.spellId);
    assert.equal(new Set(expectedIds).size,expectedTotal,spellClass);
    const filter = {...base, spellClass};
    const all = search(store,filter);
    assert.equal(all.total,expectedTotal,spellClass);
    assert.deepEqual(all.entries.map(card => card.id).sort(),expectedIds.sort(),spellClass);
    assert.deepEqual(search(store,{...filter,limit:'7',offset:'7'}).entries,all.entries.slice(7,14),spellClass);
    for (const {spellId,classListUrl,legacyCardUrl,reviewedSourceUrl} of rows) {
      const card = byId.get(spellId);
      assert.equal(card?.source.url,reviewedSourceUrl ?? legacyCardUrl,spellId);
      covered.add(spellId);
      if (card.spell.level <= 5) lowMemberships++;
      const url = new URL(classListUrl);
      assert.equal(url.origin,'https://www.dndbeyond.com');
      if (url.pathname === '/spells') {
        assert.equal(spellClass,'wizard');
        assert.equal(url.searchParams.get('filter-class'),'8');
        assert.equal(url.searchParams.get('filter-search'),card.name.en);
        assert.equal(url.searchParams.get('filter-level'),String(card.spell.level));
      } else {
        assert.match(url.pathname,new RegExp('^/spells/class/[1-8]-'+spellClass+'$'));
      }
    }
  }

  assert.equal(covered.size,52);
  assert.equal(lowMemberships,87);
  assert.equal(search(store,base).total,52);
  const healingSpirit = {...base,q:'Исцеляющий дух',level:'2'};
  for (const spellClass of ['druid','ranger']) {
    assert.deepEqual(search(store,{...healingSpirit,spellClass}).entries.map(card => card.id), ['legacy:2014:spell:healing-spirit']);
  }
  assert.equal(search(store,{...healingSpirit,spellClass:'wizard'}).total,0);
  const psychicScream = {...base,q:'Psychic Scream',level:'9',spellClass:'wizard'};
  assert.deepEqual(search(store,psychicScream).entries.map(card => card.id), ['legacy:2014:spell:psychic-scream']);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('edited and personal Xanathar spell cards stay visible without getting a reviewed class', t => {
  const store = fixture(t);
  const {entries:second} = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-second-circle-summaries.json', import.meta.url),'utf8'));
  const {entries:upper} = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-upper-circle-summaries.json', import.meta.url),'utf8'));
  const healingSpirit = second.find(card => card.id === 'legacy:2014:spell:healing-spirit');
  const psychicScream = upper.find(card => card.id === 'legacy:2014:spell:psychic-scream');
  const edited = {...healingSpirit,text:'Вымышленная версия с другими правилами.'};
  const personal = {...psychicScream,source:{...psychicScream.source,usage:'personal'}};
  assert.equal(store.catalog.importEntries({schemaVersion:1, entries:[edited,personal]}, {apply:true}).added,2);
  for (const {card,spellClass} of [{card:edited,spellClass:'druid'},{card:personal,spellClass:'wizard'}]) {
    const filters = {kind:'spell',q:card.name.en};
    assert.deepEqual(search(store,filters).entries.map(row => row.id),[card.id]);
    assert.equal(search(store,{...filters,spellClass}).total,0);
  }
});

function installAdditionalSpellCards(store, ids) {
  const directory = new URL('../catalog/', import.meta.url);
  const packs = readdirSync(directory).filter(name => /^(legacy|phb|eepc)-2014-.*summaries.*\.json$/.test(name));
  const distinct = new Map(packs.flatMap(name => JSON.parse(readFileSync(new URL(name,directory),'utf8')).entries)
    .filter(card => ids.has(card.id)).map(card => [card.id,card]));
  const installed=store.catalog.importEntries({schemaVersion:1, entries:[...distinct.values()]},{apply:true,withBundledLinks:true});
 assert.equal(installed.added-installed.bundledLinks.length,distinct.size);
}

test('Artificer finds the 100 checked base spells through level five across their existing sources', t => {
  const store = fixture(t);
  const pack = new URL('../catalog/artificer-2014-class-spells.json',import.meta.url);
  const {classes:{artificer}} = JSON.parse(readFileSync(pack,'utf8'));
  const ids = new Set(artificer.map(row => row.spellId));
  installAdditionalSpellCards(store,ids);
  assert.equal(ids.size,100);
  assert.equal(new Set(artificer.map(row => row.observationId)).size,100);

  const filters = {kind:'spell',spellClass:'artificer',sort:'level',limit:'100'};
  const before = store.read();
  const book = store.spellbook();
  const all = search(store,filters);
  assert.equal(all.total,100);
  assert.deepEqual(all.entries.map(card => card.id).sort(),[...ids].sort());
  assert.deepEqual(search(store,{...filters,limit:'20',offset:'80'}).entries,all.entries.slice(80));

  const counts = [23,18,24,16,11,8];
  for (const [level,count] of counts.entries()) {
    const expected = artificer.filter(row => row.level===level).map(({spellId})=>spellId).sort();
    const found = search(store,{...filters,level:String(level)});
    assert.equal(found.total,count);
    assert.deepEqual(found.entries.map(card=>card.id).sort(),expected);
  }
  for (const card of all.entries) {
    const evidence = artificer.find(row => row.spellId===card.id);
    assert.equal(card.source.url,evidence.reviewedSourceUrl);
    const url = new URL(evidence.evidenceUrl);
    assert.equal(url.origin,'https://www.dndbeyond.com');
    assert.equal(url.pathname,'/spells');
    assert.equal(url.searchParams.get('filter-class'),'252717');
    assert.equal(url.searchParams.get('filter-level'),String(card.spell.level));
  }
  assert.equal(search(store,{...filters,level:'6'}).total,0);
  assert.deepEqual(search(store,{...filters,q:'Починка',level:'0'}).entries.map(card=>card.id), ['srd51:2014:spell:mending']);
  assert.deepEqual(search(store,{...filters,q:'Absorb Elements',level:'1'}).entries.map(card=>card.id), ['eepc:2014:spell:absorb-elements']);
  assert.deepEqual(search(store,{...filters,q:'Summon Construct',level:'4'}).entries.map(card=>card.id), ['legacy:2014:spell:summon-construct']);
  assert.ok(search(store,{kind:'spell',q:'Gaseous Form'}).total>0);
  assert.equal(search(store,{...filters,q:'Gaseous Form'}).total,0);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('Tasha base class filters keep the 21 cards distinct from optional and subclass access', t => {
  const store = fixture(t);
  const pack = new URL('../catalog/tce-2014-class-spells.json',import.meta.url);
  const {classes} = JSON.parse(readFileSync(pack,'utf8'));
  const ids = new Set(Object.values(classes).flat().map(row=>row.spellId));
  installAdditionalSpellCards(store,ids);
  const title = 'Tasha’s Cauldron of Everything';
  const base = {kind:'spell',source:title,sort:'level'};
  const all = search(store,base);
  const byId = new Map(all.entries.map(card=>[card.id,card]));
  assert.equal(ids.size,21);
  assert.equal(all.total,21);
  const totals = {bard:2,cleric:2,druid:3,paladin:2,ranger:3,sorcerer:11,warlock:15,wizard:19};
  assert.deepEqual(Object.keys(classes).sort(),Object.keys(totals));
  for (const [spellClass,count] of Object.entries(totals)) {
    const rows = classes[spellClass];
    const expected = rows.map(row=>row.spellId).sort();
    assert.equal(new Set(expected).size,count,spellClass);
    const filtered = search(store,{...base,spellClass});
    assert.equal(filtered.total,count,spellClass);
    assert.deepEqual(filtered.entries.map(card=>card.id).sort(),expected,spellClass);
    for (const row of rows) {
      assert.equal(byId.get(row.spellId)?.source.url,row.reviewedSourceUrl ?? row.legacyCardUrl);
      const url = new URL(row.evidenceUrl);
      assert.equal(url.origin,'https://www.dndbeyond.com');
      if (url.pathname==='/spells') {
        assert.equal(url.searchParams.get('filter-search'),byId.get(row.spellId).name.en);
      } else {
        assert.equal(url.pathname,'/posts/924-spell-spotlight-new-summoning-spells-from-tashas');
      }
    }
  }
  assert.equal(search(store,{...base,spellClass:'artificer'}).total,7);
  const elemental = {...base,q:'Summon Elemental',level:'4'};
  assert.deepEqual(search(store,{...elemental,spellClass:'druid'}).entries.map(card=>card.id), ['legacy:2014:spell:summon-elemental']);
  assert.equal(search(store,{...elemental,spellClass:'warlock'}).total,0);
  const edited = {...byId.get('legacy:2014:spell:summon-construct'),text:'Другая вымышленная версия.'};
  const personal = {...byId.get('legacy:2014:spell:booming-blade')};
  personal.source = {...personal.source,usage:'personal'};
  const customStore = fixture(t);
  assert.equal(customStore.catalog.importEntries({schemaVersion:1,entries:[edited,personal]},{apply:true}).added,2);
  for (const card of [edited,personal]) {
    assert.equal(search(customStore,{kind:'spell',q:card.name.en}).total,1);
    assert.equal(search(customStore,{kind:'spell',q:card.name.en,spellClass:'artificer'}).total,0);
    assert.equal(search(customStore,{kind:'spell',q:card.name.en,spellClass:'wizard'}).total,0);
  }
});

test('published Fizban, Strixhaven and Spelljammer cards match the verified class lists', t => {
  const store = fixture(t);
  const registry = new URL('../catalog/fizban-strixhaven-spelljammer-2014-class-spells.json',import.meta.url);
  const {classes} = JSON.parse(readFileSync(registry,'utf8'));
  const allRows = Object.values(classes).flat();
  const ids = new Set(allRows.map(row=>row.spellId));
  assert.equal(allRows.length,40);
  assert.equal(ids.size,14);
  installAdditionalSpellCards(store,ids);
  const cases = [
    {source:'Fizban’s Treasury of Dragons',total:7,links:20,artificer:1},
    {source:'Strixhaven: A Curriculum of Chaos',total:5,links:15,artificer:2},
    {source:'Spelljammer: Adventures in Space',total:2,links:5,artificer:2},
  ];
  const before = store.read();
  const book = store.spellbook();
  for (const {source,total,links,artificer} of cases) {
    const filters = {kind:'spell',source,sort:'level'};
    const all = search(store,filters);
    assert.equal(all.total,total);
    assert.equal(allRows.filter(row=>row.sourceTitle===source).length,links);
    const cards = new Map(all.entries.map(card=>[card.id,card]));
    for (const [spellClass, rows] of Object.entries(classes)) {
      const expected = rows.filter(row=>row.sourceTitle===source);
      for(const row of expected) {
        const card=cards.get(row.spellId);
        assert.equal(card?.source.url,row.legacyCardUrl);
        const url=new URL(row.evidenceUrl);
        assert.equal(url.origin,'https://www.dndbeyond.com');
        assert.equal(url.pathname,'/spells');
        assert.equal(url.searchParams.get('filter-search'),card.name.en);
        assert.equal(url.searchParams.get('filter-level'),String(card.spell.level));
      }
      const result = search(store,{...filters,spellClass});
      assert.deepEqual(result.entries.map(card=>card.id).sort(),expected.map(row=>row.spellId).sort());
    }
    assert.equal(search(store,{...filters,spellClass:'artificer'}).total,artificer);
  }
  const silveryBarbs={kind:'spell',q:'Silvery Barbs',source:'Strixhaven: A Curriculum of Chaos',level:'1',castingGroup:'reaction'};
  assert.deepEqual(search(store,{...silveryBarbs,spellClass:'bard'}).entries.map(card=>card.id), ['legacy:2014:spell:silvery-barbs']);
  assert.equal(search(store,{...silveryBarbs,spellClass:'cleric'}).total,0);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('explicit Tasha class variants add only the 65 verified optional relationships', t => {
  const store = fixture(t);
  const registry = new URL('../catalog/tce-2014-optional-spell-lists.json',import.meta.url);
  const {classes} = JSON.parse(readFileSync(registry,'utf8'));
  const allRows = classes.flatMap(group => group.rows);
  const ids = new Set(allRows.map(row=>row.spellId));
  assert.equal(ids.size,54);
  assert.equal(allRows.length,65);
  installAdditionalSpellCards(store,ids);
  const base = {kind:'spell',sort:'level-desc',limit:'20'};
  const before = store.read();
  const book = store.spellbook();
  const counts = {bard:13,cleric:6,druid:13,paladin:3,ranger:11,sorcerer:10,warlock:5,wizard:4};

  function readAll(spellClass) {
    const filters = {...base,spellClass};
    const first = search(store,filters);
    const entries = [...first.entries];
    for(let offset=first.entries.length;offset<first.total;offset+=20) {
      entries.push(...search(store,{...filters,offset:String(offset)}).entries);
    }
    assert.equal(new Set(entries.map(card=>card.id)).size,first.total);
    assert.deepEqual(entries.map(card=>card.spell.level),entries.map(card=>card.spell.level).sort((a,b)=>b-a));
    return entries;
  }

  assert.deepEqual(classes.map(group=>group.classId),Object.keys(counts));
  assert.deepEqual(store.catalog.coverage().filters.spellClassVariants,classes.map(({classId})=>({id:classId+'-tce',classId,source:'tce'})));
  for(const {classId,sourceUrl,rows} of classes) {
    assert.equal(new URL(sourceUrl).origin,'https://dnd.su');
    const standard = new Set(readAll(classId).map(card=>card.id));
    const withOptions = readAll(classId+'-tce');
    const extras = withOptions.filter(card=>!standard.has(card.id));
    const expanded = new Set(withOptions.map(card=>card.id));
    assert.ok([...standard].every(id=>expanded.has(id)),classId);
    assert.equal(extras.length,counts[classId],classId);
    assert.deepEqual(extras.map(card=>card.id).sort(),rows.map(row=>row.spellId).sort(),classId);
    const details = new Map(extras.map(card=>[card.id,card]));
    for(const row of rows) {
      assert.equal(details.get(row.spellId).spell.level,row.level);
      assert.equal(details.get(row.spellId).source.url,row.reviewedSourceUrl);
    }
  }

  const augury = {kind:'spell',q:'Гадание',level:'2',ritual:'true',source:'System Reference Document 5.1'};
  assert.equal(search(store,{...augury,spellClass:'wizard'}).total,0);
  assert.deepEqual(search(store,{...augury,spellClass:'wizard-tce'}).entries.map(card=>card.id), ['srd51:2014:spell:augury']);
  assert.throws(()=>search(store,{kind:'spell',spellClass:'artificer-tce'}),{status:400});
  assert.throws(()=>search(store,{kind:'item',spellClass:'wizard-tce'}),{status:400});
  assert.throws(()=>search(store,{kind:'spell',spellClass:'warlock-tce',spellSubclass:'warlock-fiend'}),{status:400});
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('the optional class filter stays scoped to reviewed cards', t => {
  const original = fixture(t);
  const augury = search(original,{kind:'spell',q:'Augury'}).entries[0];
  const enhance = search(original,{kind:'spell',q:'Enhance Ability'}).entries[0];
  const edited = {...augury,text:'Иная вымышленная версия.'};
  const {url,title,version} = enhance.source;
  const personal = {...enhance,text:'Личное вымышленное правило.',links:[],
    source:{url,title,version,usage:'personal',terms:'Вымышленная проверка.'}};
  const store = openStore(':memory:');
  t.after(()=>store.close());
  assert.equal(store.catalog.importEntries({schemaVersion:1,entries:[edited,personal]},{apply:true}).added,2);
  assert.equal(search(store,{kind:'spell'}).total,2);
  assert.equal(search(store,{kind:'spell',spellClass:'wizard-tce'}).total,0);
});

test('Wildemount search keeps the two marked traditions and their shared spells distinct', t => {
  const store = fixture(t);
  const registry = new URL('../catalog/wildemount-2014-subclass-spells.json',import.meta.url);
  const {cards,subclasses} = JSON.parse(readFileSync(registry,'utf8'));
  const ids = new Set(cards.map(row=>row.spellId));
  assert.equal(ids.size,15);
  installAdditionalSpellCards(store,ids);
  const base={kind:'spell',source:'Explorer’s Guide to Wildemount',sort:'level'};
  const before=store.read();
  const book=store.spellbook();
  const all=search(store,base);
  assert.equal(all.total,15);
  const byId=new Map(all.entries.map(card=>[card.id,card]));
  assert.deepEqual([...byId.keys()].sort(),[...ids].sort());
  assert.equal(search(store,{...base,spellClass:'wizard'}).total,0);
  assert.equal(search(store,{...base,spellClass:'wizard-tce'}).total,0);
  for(const row of cards){
    const card=byId.get(row.spellId);
    assert.equal(card.source.url,row.legacyCardUrl);
    assert.equal(card.spell.level,row.level);
  }

  const counts={'wizard-chronurgy':9,'wizard-graviturgy':11};
  const overlaps=new Map();
  for(const {id,classId,spellTables} of subclasses){
    const expected=spellTables.flatMap(table=>table.rows.flatMap(row=>row.spellIds)).sort();
    const filter={...base,spellClass:classId,spellSubclass:id};
    const result=search(store,filter);
    assert.equal(result.total,counts[id]);
    assert.deepEqual(result.entries.map(card=>card.id).sort(),expected);
    assert.deepEqual(search(store,{...filter,limit:'3',offset:'3'}).entries,result.entries.slice(3,6));
    for(const card of result.entries){
      overlaps.set(card.id,(overlaps.get(card.id)??0)+1);
    }
  }
  assert.equal(overlaps.size,15);
  assert.deepEqual([...overlaps].filter(([,n])=>n===2).map(([id])=>id).sort(),cards.filter(row=>row.traditions.length===2).map(row=>row.spellId).sort());

  for(const {q,level,allowed,excluded,id} of [
    {q:'Gift of Alacrity',level:'1',allowed:'wizard-chronurgy',excluded:'wizard-graviturgy',id:'legacy:2014:spell:gift-of-alacrity'},
    {q:'Magnify Gravity',level:'1',allowed:'wizard-graviturgy',excluded:'wizard-chronurgy',id:'legacy:2014:spell:magnify-gravity'},
  ]){
    assert.deepEqual(search(store,{...base,q,level,spellSubclass:allowed}).entries.map(card=>card.id),[id]);
    assert.equal(search(store,{...base,q,level,spellSubclass:excluded}).total,0);
  }
  assert.throws(()=>search(store,{...base,spellClass:'wizard-tce',spellSubclass:'wizard-chronurgy'}),{status:400});
  assert.throws(()=>search(store,{...base,spellClass:'cleric',spellSubclass:'wizard-graviturgy'}),{status:400});
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('five additional official sources filter by verified base class and keep the Dimir card searchable', t => {
  const store = fixture(t);
  const registry = new URL('../catalog/additional-2014-class-spells.json',import.meta.url);
  const {classes,backgroundOnly} = JSON.parse(readFileSync(registry,'utf8'));
  const allRows = Object.values(classes).flat();
  const ids = new Set(allRows.map(row=>row.spellId));
  assert.equal(allRows.length,41);
  assert.equal(ids.size,17);
  for(const row of backgroundOnly)ids.add(row.spellId);
  installAdditionalSpellCards(store,ids);
  const cases = [
    {source:'Acquisitions Incorporated',total:7,links:17},
    {source:'Icewind Dale: Rime of the Frostmaiden',total:2,links:2},
    {source:'Lost Laboratory of Kwalish',total:3,links:5},
    {source:'Planescape: Adventures in the Multiverse',total:2,links:6},
    {source:'The Book of Many Things',total:3,links:11},
  ];
  const before=store.read();
  const book=store.spellbook();
  for(const {source,total,links} of cases) {
    const filters = {kind:'spell',source,sort:'level'};
    const all=search(store,filters);
    assert.equal(all.total,total);
    assert.equal(allRows.filter(row=>row.sourceTitle===source).length,links);
    const byId=new Map(all.entries.map(card=>[card.id,card]));
    for(const [spellClass,rows] of Object.entries(classes)) {
      const expected=rows.filter(row=>row.sourceTitle===source);
      for(const row of expected){
        const card=byId.get(row.spellId);
        assert.equal(card?.source.url,row.legacyCardUrl);
        const url=new URL(row.evidenceUrl);
        assert.equal(url.origin,'https://www.dndbeyond.com');
        assert.equal(url.pathname,'/spells');
        assert.equal(url.searchParams.get('filter-search'),card.name.en);
        assert.equal(url.searchParams.get('filter-level'),String(card.spell.level));
      }
      const result=search(store,{...filters,spellClass});
      assert.deepEqual(result.entries.map(card=>card.id).sort(),expected.map(row=>row.spellId).sort());
    }
  }

  const frost = {kind:'spell',q:'Frost Fingers',source:'Icewind Dale: Rime of the Frostmaiden',level:'1'};
  assert.deepEqual(search(store,{...frost,spellClass:'wizard'}).entries.map(card=>card.id), ['legacy:2014:spell:frost-fingers']);
  assert.equal(search(store,{...frost,spellClass:'sorcerer'}).total,0);
  const dimir={kind:'spell',q:'Encode Thoughts',source:'Guildmasters’ Guide to Ravnica',level:'0'};
  assert.deepEqual(search(store,dimir).entries.map(card=>card.id), ['legacy:2014:spell:encode-thoughts']);
  assert.equal(search(store,{...dimir,spellClass:'wizard'}).total,0);
  assert.equal(search(store,{...dimir,spellClass:'wizard-tce'}).total,0);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.spellbook(),book);
});

test('published supplemental spell cards have a checked class, tradition or background scope', t => {
  const store=fixture(t);
  const catalog=new URL('../catalog/',import.meta.url);
  const packs=readdirSync(catalog).filter(name=>/^(legacy|phb|eepc)-2014-.*summaries.*\.json$/.test(name));
  const supplements = new Set(packs.flatMap(name=>JSON.parse(readFileSync(new URL(name,catalog),'utf8')).entries)
    .filter(card=>card.source.usage==='original-summary').map(card=>card.id));
  assert.equal(supplements.size,205);
  installAdditionalSpellCards(store,supplements);

  const found=new Set();
  for(const spellClass of ['artificer','bard','cleric','druid','paladin','ranger','sorcerer','warlock','wizard']) {
    const filters={kind:'spell',spellClass,sort:'level',limit:'100'};
    let offset=0;
    for(;;) {
      const result=search(store,{...filters,offset:String(offset)});
      for(const row of result.entries) if(supplements.has(row.id))found.add(row.id);
      offset+=result.entries.length;
      if(offset>=result.total) break;
      assert.ok(result.entries.length>0,spellClass);
    }
  }
  assert.equal(found.size,189);
  for(const spellSubclass of ['wizard-chronurgy','wizard-graviturgy']) {
    const result=search(store,{kind:'spell',spellSubclass,limit:'100'});
    for(const row of result.entries) found.add(row.id);
  }
  assert.equal(found.size,204);
  const {backgroundOnly}=JSON.parse(readFileSync(new URL('additional-2014-class-spells.json',catalog),'utf8'));
  assert.deepEqual([...supplements].filter(id=>!found.has(id)),backgroundOnly.map(row=>row.spellId));
});

test('sorting covers every matched row before pagination and compares fractional challenge numerically', t => {
  const store = fixture(t);
  const movement = {kind: 'monster', movement: 'fly', challengeMin: '0', challengeMax: '2', sort: 'challenge', limit: '100'};
  const all = search(store, movement);
  assert.ok(all.total > 20);
  assert.ok(all.entries.every(row => row.monster.speed.fly > 0));
  const challenge = row => { const [whole, divisor = 1] = row.monster.challenge.split('/').map(Number);return whole / divisor; };
  const rating = all.entries.map(challenge);
  assert.deepEqual(rating, [...rating].sort((a,b) => a-b));
  assert.deepEqual(search(store, {...movement, limit: '20', offset: '20'}).entries, all.entries.slice(20,40));
  assert.ok(challenge(search(store, {...movement, sort:'challenge-desc', limit:'1'}).entries[0]) >= rating.at(-1));
  assert.notEqual(search(store, {...movement, movement:'swim'}).total, all.total);
  assert.throws(() => search(store, {...movement, sort:'rarity'}), {status:400});

  const spells = {kind:'spell', spellClass:'wizard', sort:'level-desc', limit:'37'};
  const first = search(store, spells), second = search(store, {...spells, offset:'37'});
  assert.ok(first.total > 74);
  const firstAndSecond = [...first.entries,...second.entries];
  assert.deepEqual(firstAndSecond.map(row=>row.spell.level), firstAndSecond.map(row=>row.spell.level).sort((a,b)=>b-a));
  assert.equal(new Set(firstAndSecond.map(row=>row.id)).size, firstAndSecond.length);
});

test('complete sorted categories keep every card and the same order at different page boundaries', t => {
  const store = fixture(t);
  const title = 'System Reference Document 5.1';
  const schoolsByRussianName = [
    'evocation','conjuration','illusion','necromancy','abjuration',
    'enchantment','transmutation','divination',
  ];
  const rarities = ['common','uncommon','rare','very-rare','legendary'];
  const rank = (order, value) => order.includes(value) ? order.indexOf(value) : undefined;
  const numberOf = challenge => {
    if (challenge === undefined) return undefined;
    const [numerator, denominator = 1] = challenge.split('/').map(Number);
    return numerator / denominator;
  };
  const names = row => row.name.ru;
  const variants = {
    spell: {name:names, level:row=>row.spell?.level, school:row=>rank(schoolsByRussianName,row.spell?.school)},
    monster: {name:names, challenge:row=>numberOf(row.monster?.challenge)},
    item: {name:names, rarity:row=>rank(rarities,row.item?.rarity), 'item-type':row=>row.item?.type},
  };

  function collect(fields, pageSize) {
    const rows = [];
    let total;
    do {
      const page = search(store, {...fields, limit:String(pageSize), offset:String(rows.length)});
      total ??= page.total;
      assert.equal(page.total, total);
      assert.equal(page.entries.length, Math.min(pageSize, total - rows.length));
      rows.push(...page.entries);
    } while (rows.length < total);
    return rows;
  }

  for (const [kind, fields] of Object.entries(variants)) {
    const filter = {kind, source:title};
    const originalIds = collect(filter, 100).map(row=>row.id).sort();
    assert.ok(originalIds.length > 40, kind);
    for (const [key, value] of Object.entries(fields)) {
      for (const suffix of ['', '-desc']) {
        const sort = key + suffix;
        const use = {...filter, sort};
        const pages = collect(use, 20);
        const ids = pages.map(row=>row.id);
        const label = kind + ' ' + sort;
        assert.deepEqual(ids, collect(use, 37).map(row=>row.id), label);
        assert.deepEqual([...ids].sort(), originalIds, label);
        assert.equal(new Set(ids).size, ids.length, label);

        const values = pages.map(value);
        const present = values.filter(item=>item !== undefined);
        assert.deepEqual(values.slice(0, present.length), present, label + ' undefined values last');
        const compare = (a,b) => typeof a === 'number' ? a-b : a.localeCompare(b,'ru');
        const ordered = [...present].sort(suffix ? (a,b)=>compare(b,a) : compare);
        assert.deepEqual(present, ordered, label);
      }
    }
    t.diagnostic(kind + ' · ' + originalIds.length + ' records');
  }
});

test('item facets preserve rarity and attunement and source choices are scoped before listing', t => {
  const store = fixture(t);
  const options = {kind:'item', itemType:'ring', attunement:'true', sort:'rarity-desc', source:'System Reference Document 5.1'};
  const all = search(store, options);
  assert.ok(all.total > 10);
  assert.ok(all.entries.every(row => row.item.type === 'ring' && row.item.attunement));
  assert.equal(all.entries[0].item.rarity, 'legendary');
  const names = search(store, {...options, rarity:'rare', sort:'name-desc'}).entries.map(row=>row.name.ru);
  assert.ok(names.length > 1);
  assert.deepEqual(names, [...names].sort((a,b)=>b.localeCompare(a,'ru')));

  const first = store.read().context;
  store.access.apply({action:'bootstrap-owner',userId:'synthetic-catalog-filters',displayName:'Тестовый игрок',
    campaignId:first.campaignId,characterId:first.characterId});
  const sample = all.entries[0], privateItem = {...sample,id:'personal:fixture-source-filter',
    source:{...sample.source,title:'Private fixture source'},links:[]};
  store.catalog.importEntries({schemaVersion:1,entries:[privateItem]},{apply:true});
  assert.ok(store.catalog.coverage().filters.sources.item.includes(privateItem.source.title));
  const reader = store.forUser('synthetic-catalog-filters','catalog-filter-scope');
  assert.ok(!reader.catalog.coverage().filters.sources.item.includes(privateItem.source.title));
  assert.equal(reader.catalog.search(parameters({kind:'item',source:privateItem.source.title})).total,0);
});

test('habitat filters apply before sorting and pagination across creature types', t => {
  const store = fixture(t);
  const options = {kind: 'monster', habitat: 'arctic', sort: 'challenge-desc', source: 'System Reference Document 5.1'};
  const all = search(store, options);
  assert.deepEqual(all.entries.map(entry => entry.name.en), [
    'Ancient White Dragon', 'Adult White Dragon', 'Remorhaz', 'Roc', 'Frost Giant', 'Mammoth',
    'Young White Dragon', 'Werebear', 'Troll', 'Veteran', 'Manticore', 'Winter Wolf', 'Polar Bear',
    'Berserker', 'Griffon', 'Druid', 'Bandit Captain', 'Ogre', 'Saber-Toothed Tiger', 'Brown Bear',
    'Ice Mephit', 'Orc', 'Scout', 'Giant Owl', 'Kobold', 'Blood Hawk', 'Tribal Warrior', 'Bandit', 'Commoner', 'Owl',
  ]);
  assert.deepEqual(search(store, {...options, limit: '1', offset: '1'}).entries, all.entries.slice(1,2));
  assert.deepEqual(search(store, {...options, monsterType: 'giant', challengeMin: '5'}).entries.map(entry => entry.name.en),
    ['Frost Giant', 'Troll']);
  assert.deepEqual(search(store, {...options, monsterType: 'beast'}).entries.map(entry => entry.name.en),
    ['Mammoth','Polar Bear','Saber-Toothed Tiger','Brown Bear','Giant Owl','Blood Hawk','Owl']);
  assert.deepEqual(search(store, {...options, monsterType:'giant', habitat:'urban'}).entries.map(entry => entry.name.en), ['Oni']);
  const swimming = {...options, habitat: 'underwater', movement: 'swim'};
  assert.deepEqual(search(store, swimming).entries.map(entry => entry.name.en), [
    'Kraken', 'Dragon Turtle', 'Storm Giant', 'Water Elemental', 'Giant Shark', 'Killer Whale',
    'Giant Constrictor Snake', 'Merrow', 'Sea Hag', 'Hunter Shark', 'Plesiosaurus', 'Giant Octopus',
    'Swarm of Quippers', 'Giant Sea Horse', 'Reef Shark', 'Sahuagin', 'Constrictor Snake', 'Merfolk', 'Octopus', 'Quipper',
  ]);
  assert.deepEqual(search(store, {...swimming, monsterType: 'fey'}).entries.map(entry => entry.name.en), ['Sea Hag']);
  const fey = {...options, monsterType: 'fey'};
  assert.deepEqual(search(store, {...fey, habitat: 'swamp'}).entries.map(entry => entry.name.en), ['Green Hag']);
  assert.deepEqual(search(store, {...fey, habitat: 'forest'}).entries.map(entry => entry.name.en).sort(),
    ['Blink Dog', 'Dryad', 'Green Hag', 'Satyr', 'Sprite']);
  const plants = {...options, monsterType: 'plant'};
  assert.deepEqual(search(store, {...plants, habitat: 'forest'}).entries.map(entry => entry.name.en).sort(),
    ['Awakened Shrub', 'Awakened Tree', 'Shambling Mound', 'Treant']);
  assert.deepEqual(search(store, {...plants, habitat: 'underdark'}).entries.map(entry => entry.name.en),
    ['Violet Fungus', 'Shrieker']);
  assert.deepEqual(search(store, {...plants, habitat: 'swamp', movement: 'swim'}).entries.map(entry => entry.name.en),
    ['Shambling Mound']);
  assert.ok(search(store, {kind: 'monster', q: 'wolf'}).entries.some(entry => entry.id === 'srd51:2014:monster:wolf'));
  assert.equal(store.catalog.coverage().filters.monsterHabitats.length, 11);
  for (const filters of [{kind:'item', habitat:'arctic'}, {kind:'monster', habitat:'unknown'}, {kind:'monster', habitat:''}]) {
    assert.throws(() => search(store, filters), {status: 400});
  }
  assert.throws(() => store.catalog.search(new URLSearchParams('kind=monster&habitat=forest&habitat=forest')), {status: 400});
});

test('Underdark includes all four reviewed SRD oozes and combines with movement and challenge', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'ooze', habitat:'underdark', sort:'challenge-desc'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  const all = names({});
  assert.equal(all[0], 'Black Pudding');
  assert.equal(all.at(-1), 'Gray Ooze');
  assert.deepEqual([...all].sort(), ['Black Pudding', 'Gelatinous Cube', 'Gray Ooze', 'Ochre Jelly']);
  assert.deepEqual(names({limit:'2',offset:'2'}), all.slice(2));
  assert.deepEqual(names({movement:'climb',challengeMin:'2'}), ['Black Pudding', 'Ochre Jelly']);
  assert.deepEqual(names({habitat:'forest'}), []);
  const [pudding] = search(store, {...fields, q:'Black Pudding'}).entries;
  const isolated = openStore(':memory:');
  t.after(() => isolated.close());
  const conditions = JSON.parse(readFileSync(new URL('../catalog/srd51-conditions.json', import.meta.url), 'utf8'));
  isolated.catalog.importEntries({schemaVersion:1, entries:[...conditions.entries,{...pudding,text:'Личный вариант.'}]}, {apply:true});
  assert.equal(search(isolated, {kind:'monster', monsterType:'ooze', q:'Black Pudding'}).total, 1);
  assert.equal(search(isolated, fields).total, 0);
});

test('celestial habitat filters use verified publisher labels without assigning locations to angels', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'celestial', sort:'challenge-desc'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  assert.deepEqual(names({}).sort(), ['Couatl', 'Deva', 'Pegasus', 'Planetar', 'Solar', 'Unicorn']);
  assert.deepEqual(names({habitat:'forest'}), ['Unicorn', 'Couatl', 'Pegasus']);
  assert.deepEqual(names({habitat:'forest',movement:'fly'}), ['Couatl', 'Pegasus']);
  assert.deepEqual(names({habitat:'forest',limit:'1',offset:'1'}), ['Couatl']);
  assert.deepEqual(names({habitat:'urban'}), ['Couatl']);
  assert.deepEqual(names({q:'Deva'}), ['Deva']);
  assert.deepEqual(names({q:'Deva',habitat:'forest'}), []);
  for (const habitat of store.catalog.coverage().filters.monsterHabitats) {
    assert.ok(names({habitat}).every(name => ['Couatl','Pegasus','Unicorn'].includes(name)), habitat);
  }
});

test('constructs expose the single verified habitat and retain ordinary search for untagged cards', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'construct'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  assert.equal(names({}).length, 9);
  assert.deepEqual(names({habitat:'urban'}), ['Shield Guardian']);
  assert.deepEqual(names({habitat:'urban',challengeMin:'7',challengeMax:'7'}), ['Shield Guardian']);
  assert.deepEqual(names({habitat:'urban',challengeMin:'8'}), []);
  assert.deepEqual(names({q:'Flying Sword'}), ['Flying Sword']);
  assert.deepEqual(names({q:'Flying Sword',habitat:'urban'}), []);
  for (const habitat of store.catalog.coverage().filters.monsterHabitats) {
    if (habitat !== 'urban') assert.deepEqual(names({habitat}), [], habitat);
  }
});

test('the five verified aberrations filter by Underdark and combine with movement and pages', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'aberration', habitat:'underdark',sort:'challenge-desc'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  assert.deepEqual(names({}), ['Aboleth','Cloaker','Otyugh','Chuul','Gibbering Mouther']);
  assert.deepEqual(names({limit:'2',offset:'2'}), ['Otyugh','Chuul']);
  assert.deepEqual(names({movement:'swim'}), ['Aboleth','Chuul','Gibbering Mouther']);
  assert.deepEqual(names({movement:'fly'}), ['Cloaker']);
  assert.deepEqual(names({habitat:'underwater', movement:'swim'}), []);
});

test('undead habitat filters use verified publisher locations, including a zero walking speed', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'undead', sort:'challenge-desc'};
  const matches = filters => search(store, {...fields,...filters});
  const names = filters => matches(filters).entries.map(row => row.name.en);
  assert.equal(matches({}).total, 18);
  assert.deepEqual(names({habitat:'desert'}).sort(), ['Mummy','Mummy Lord','Wight']);
  assert.deepEqual(names({habitat:'underdark',movement:'fly'}), ['Wraith','Ghost','Specter']);
  assert.deepEqual(matches({habitat:'forest'}).entries.map(row => row.id), ['srd51:2014:monster:will-o-wisp']);
  assert.deepEqual(names({habitat:'desert',limit:'1',offset:'0'}), ['Mummy Lord']);
  assert.deepEqual(names({q:'Lich'}), ['Lich']);
  assert.deepEqual(names({q:'Lich',habitat:'urban'}), []);
  assert.deepEqual(names({q:'Warhorse Skeleton',habitat:'underdark'}), []);
});

test('fiend habitat filters use verified locations without assigning planar creatures a place', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'fiend', sort:'challenge-desc', limit:'40'};
  const matches = filters => search(store, {...fields,...filters});
  const names = filters => matches(filters).entries.map(row => row.name.en);
  assert.equal(matches({}).total, 23);
  assert.deepEqual(names({habitat:'mountain',challengeMin:'3'}), ['Hell Hound']);
  assert.deepEqual(names({habitat:'underdark'}), ['Hell Hound']);
  assert.deepEqual(names({habitat:'urban'}), ['Rakshasa','Succubus/Incubus']);
  assert.deepEqual(names({habitat:'urban',movement:'fly'}), ['Succubus/Incubus']);
  assert.deepEqual(names({habitat:'urban',limit:'1',offset:'1'}), ['Succubus/Incubus']);
  assert.deepEqual(names({q:'Ice Devil'}), ['Ice Devil']);
  assert.deepEqual(names({q:'Ice Devil',habitat:'arctic'}), []);
  assert.deepEqual(names({q:'Balor',habitat:'underdark'}), []);
});

test('chromatic dragon habitats distinguish age groups and combine with movement and challenge', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'dragon', sort:'challenge-desc', limit:'40'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  const ages = color => ['Ancient', 'Adult', 'Young'].map(age => age + ' ' + color + ' Dragon');
  assert.deepEqual(names({habitat:'swamp', movement:'swim'}), ages('Black'));
  assert.deepEqual(names({habitat:'desert', movement:'burrow', q:'Blue Dragon'}), ages('Blue'));
  assert.deepEqual(names({habitat:'coastal', q:'Blue Dragon'}), ages('Blue'));
  assert.deepEqual(names({habitat:'forest', q:'Green Dragon'}), ages('Green'));
  assert.deepEqual(names({habitat:'hill', q:'Red Dragon'}), ages('Red'));
  assert.deepEqual(names({habitat:'mountain', limit:'1', offset:'2', q:'Red Dragon'}), [ages('Red')[2]]);
  assert.deepEqual(names({habitat:'arctic', challengeMin:'13'}), ages('White').slice(0,2));
  assert.deepEqual(names({q:'White Dragon Wyrmling'}), ['White Dragon Wyrmling']);
  assert.deepEqual(names({q:'White Dragon Wyrmling', habitat:'arctic'}), []);
});

test('the full SRD dragon filter includes metallic dragons and the three remaining cards', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'dragon', sort:'challenge-desc', limit:'40'};
  const matches = filters => search(store, {...fields,...filters});
  const names = filters => matches(filters).entries.map(row => row.name.en);
  assert.equal(matches({}).total, 43);
  assert.deepEqual(names({habitat:'urban'}), ['Ancient Silver Dragon','Adult Silver Dragon','Young Silver Dragon','Pseudodragon']);
  assert.deepEqual(names({habitat:'underwater', movement:'swim'}), ['Dragon Turtle']);
  assert.deepEqual(names({habitat:'coastal', movement:'swim'}), ['Ancient Bronze Dragon','Dragon Turtle','Adult Bronze Dragon','Young Bronze Dragon']);
  assert.deepEqual(names({habitat:'desert', q:'Adult Brass Dragon'}), ['Adult Brass Dragon']);
  assert.deepEqual(names({habitat:'grassland', q:'Gold Dragon Wyrmling'}), ['Gold Dragon Wyrmling']);
  assert.deepEqual(names({habitat:'urban', q:'Silver Dragon Wyrmling'}), []);
  assert.deepEqual(names({habitat:'hill', q:'Wyvern'}), ['Wyvern']);
});

test('elemental habitats combine with movement and retain ordinary search for untagged entries', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'elemental', sort:'challenge-desc', limit:'40'};
  const matches = filters => search(store, {...fields,...filters});
  const names = filters => matches(filters).entries.map(row => row.name.en);
  assert.equal(matches({}).total, 16);
  assert.deepEqual(names({habitat:'desert', movement:'fly'}), ['Efreeti', 'Air Elemental', 'Dust Mephit']);
  assert.deepEqual(names({habitat:'desert', movement:'fly', limit:'1', offset:'1'}), ['Air Elemental']);
  assert.deepEqual(names({habitat:'urban'}), ['Invisible Stalker', 'Gargoyle']);
  assert.deepEqual(names({habitat:'underdark'}).sort(), ['Earth Elemental', 'Gargoyle', 'Magma Mephit', 'Salamander', 'Xorn']);
  assert.deepEqual(names({habitat:'underwater'}), ['Water Elemental', 'Steam Mephit']);
  assert.deepEqual(names({habitat:'underwater', movement:'swim'}), ['Water Elemental']);
  assert.deepEqual(names({habitat:'arctic'}), ['Ice Mephit']);
  assert.deepEqual(names({q:'Azer'}), ['Azer']);
  assert.deepEqual(names({q:'Azer', habitat:'mountain'}), []);
  assert.deepEqual(names({q:'Magmin', habitat:'desert'}), []);
});

test('reviewed humanoid habitats preserve exact names, source subsets and movement', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'humanoid', sort:'challenge-desc', limit:'40'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  assert.deepEqual(names({habitat:'underdark'}), [
    'Veteran', 'Druid', 'Bugbear', 'Duergar', 'Deep Gnome (Svirfneblin)', 'Orc', 'Scout',
    'Hobgoblin', 'Goblin', 'Grimlock', 'Drow', 'Kobold', 'Tribal Warrior',
  ]);
  assert.deepEqual(names({habitat:'underdark', limit:'2', offset:'2'}), ['Bugbear', 'Duergar']);
  assert.deepEqual(names({habitat:'urban'}), [
    'Archmage', 'Assassin', 'Mage', 'Gladiator', 'Veteran', 'Knight', 'Wererat', 'Bandit Captain',
    'Cult Fanatic', 'Spy', 'Thug', 'Acolyte', 'Noble', 'Kobold', 'Cultist', 'Bandit', 'Guard', 'Commoner',
  ]);
  assert.deepEqual(names({habitat:'coastal', movement:'swim'}), ['Sahuagin', 'Merfolk']);
  assert.deepEqual(names({habitat:'forest', q:'Werewolf'}), ['Werewolf']);
  assert.deepEqual(names({q:'Half-Red Dragon Veteran'}), ['Half-Red Dragon Veteran']);
  assert.deepEqual(names({q:'Half-Red Dragon Veteran', habitat:'mountain'}), []);
  assert.deepEqual(names({q:'Archmage'}), ['Archmage']);
  assert.deepEqual(names({q:'Archmage', habitat:'urban'}), ['Archmage']);
  assert.deepEqual(names({q:'Druid', habitat:'swamp'}), ['Druid']);
  assert.deepEqual(names({q:'Priest'}), ['Priest']);
  for(const habitat of ['arctic','coastal','desert','forest','grassland','hill','mountain','swamp','underdark','underwater','urban']){
    assert.deepEqual(names({q:'Priest', habitat}), [], habitat);
  }
});

test('monstrosity habitats combine with movement and challenge before paging', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'monstrosity', sort:'challenge-desc', limit:'40'};
  const matches = filters => search(store, {...fields,...filters});
  const names = filters => matches(filters).entries.map(row => row.name.en);
  assert.equal(matches({}).total, 39);
  assert.deepEqual(names({habitat:'urban'}), ['Tarrasque','Doppelganger','Phase Spider','Mimic']);
  assert.deepEqual(names({habitat:'urban', limit:'2', offset:'1'}), ['Doppelganger','Phase Spider']);
  assert.deepEqual(names({habitat:'underwater', movement:'swim'}), ['Kraken','Merrow']);
  assert.deepEqual(names({habitat:'underdark', challengeMin:'5'}), ['Purple Worm','Behir','Spirit Naga','Drider','Chimera','Roper']);
  assert.deepEqual(names({habitat:'mountain', movement:'fly'}), ['Roc','Chimera','Manticore','Griffon','Harpy','Hippogriff']);
  assert.deepEqual(names({habitat:'desert', movement:'burrow'}), ['Purple Worm']);
  assert.deepEqual(names({q:'Tarrasque', habitat:'desert'}), []);
});

test('reviewed beast habitats combine with movement and paging without inferring an untagged habitat', t => {
  const store = fixture(t);
  const fields = {kind:'monster', monsterType:'beast', sort:'challenge-desc', limit:'40'};
  const names = filters => search(store, {...fields,...filters}).entries.map(row => row.name.en);
  assert.deepEqual(names({habitat:'underwater', movement:'swim'}),
    ['Giant Shark','Killer Whale','Giant Constrictor Snake','Hunter Shark','Plesiosaurus','Giant Octopus',
      'Swarm of Quippers','Giant Sea Horse','Reef Shark','Constrictor Snake','Octopus','Quipper']);
  assert.deepEqual(names({habitat:'grassland', challengeMin:'5'}), ['Tyrannosaurus Rex','Triceratops']);
  assert.deepEqual(names({habitat:'grassland', challengeMin:'5', limit:'1', offset:'1'}), ['Triceratops']);
  assert.deepEqual(names({q:'Stirge', habitat:'coastal', movement:'fly'}), ['Stirge']);
  assert.ok(names({movement:'fly'}).includes('Bat'));
  assert.deepEqual(names({habitat:'underdark', movement:'fly'}), ['Giant Bat','Swarm of Bats','Stirge']);
  assert.deepEqual(names({habitat:'coastal', movement:'swim'}), ['Plesiosaurus','Giant Toad','Giant Crab','Poisonous Snake','Crab']);
  assert.ok(names({movement:'swim'}).includes('Frog'));
  assert.ok(!names({habitat:'swamp', movement:'swim'}).includes('Frog'));
  assert.ok(names({habitat:'swamp', movement:'swim'}).includes('Giant Frog'));
  assert.deepEqual(names({habitat:'underdark', movement:'climb', q:'Giant Spider'}), ['Giant Spider']);
  assert.deepEqual(names({habitat:'underwater', movement:'swim', challengeMin:'5'}), ['Giant Shark']);
  assert.deepEqual(names({habitat:'urban', movement:'fly'}), ['Giant Wasp','Swarm of Ravens','Swarm of Bats','Stirge','Flying Snake','Raven']);
  assert.ok(names({movement:'fly',q:'Hawk'}).includes('Hawk'));
  assert.ok(!names({habitat:'forest',movement:'fly',q:'Hawk'}).includes('Hawk'));
  assert.ok(names({movement:'climb',q:'Lizard'}).includes('Lizard'));
  assert.ok(!names({habitat:'forest',movement:'climb',q:'Lizard'}).includes('Lizard'));
  assert.ok(names({movement:'swim',q:'Sea Horse'}).includes('Sea Horse'));
  assert.ok(!names({habitat:'underwater',movement:'swim',q:'Sea Horse'}).includes('Sea Horse'));
  assert.deepEqual(names({habitat:'grassland',q:'Rhinoceros'}), ['Rhinoceros']);
  assert.ok(names({q:'Swarm of Insects'}).includes('Swarm of Insects (Spiders)'));
  assert.ok(!names({habitat:'forest',q:'Swarm of Insects'}).includes('Swarm of Insects (Spiders)'));
});

test('a local replacement with a canonical ID or source page gains no habitat metadata', t => {
  const store = fixture(t);
  const sample = search(store, {kind: 'monster', q: 'frost giant'}).entries.find(entry => entry.id === 'srd51:2014:monster:frost-giant');
  const isolated = openStore(':memory:');
  t.after(() => isolated.close());
  const entries = [
    {...sample, text: 'Условное личное описание.'},
    {...sample, id: 'personal:synthetic-frost-giant'},
  ];
  const hag = search(store, {kind: 'monster', q: 'sea hag'}).entries.find(entry => entry.id === 'srd51:2014:monster:sea-hag');
  const conditionPack = JSON.parse(readFileSync(new URL('../catalog/srd51-conditions.json', import.meta.url), 'utf8'));
  entries.push(conditionPack.entries.find(entry => entry.id === 'srd51:2014:mechanic:frightened'));
  entries.push({...hag, source: {...hag.source, url: hag.source.url.replace(/#page=\d+$/, '#page=1')}});
  isolated.catalog.importEntries({schemaVersion: 1, entries}, {apply: true});
  assert.equal(search(isolated, {kind:'monster', q:'sea hag'}).total, 1);
  assert.equal(search(isolated, {kind:'monster', q:'sea hag', habitat:'underwater'}).total, 0);
  assert.equal(search(isolated, {kind:'monster', q:'frost giant'}).total, 2);
  assert.equal(search(isolated, {kind:'monster', q:'frost giant', habitat:'arctic'}).total, 0);
});

test('alignment filters use the reviewed statblock and distinguish explicit choices', t => {
  const store = fixture(t);
  const searchMonsters = fields => search(store,{kind:'monster',...fields});
  const names = fields => searchMonsters(fields).entries.map(row => row.name.en);
  const q = 'cloud giant';
  assert.deepEqual(names({q,alignment:'weighted'}), ['Cloud Giant']);
  assert.deepEqual(names({q,alignment:'neutral-good'}), ['Cloud Giant']);
  assert.deepEqual(names({q,alignment:'neutral-evil'}), ['Cloud Giant']);
  assert.deepEqual(names({q,alignment:'neutral'}), []);
  assert.deepEqual(names({q:'bandit',alignment:'restricted'}), ['Bandit','Bandit Captain']);
  assert.deepEqual(names({q:'bandit',alignment:'neutral'}), []);
  assert.deepEqual(names({q:'half-red dragon veteran',alignment:'any'}), ['Half-Red Dragon Veteran']);
  const range = {alignment:'unaligned',sort:'challenge-desc',source:'System Reference Document 5.1'};
  const first = searchMonsters({...range,limit:'20'});
  const second = searchMonsters({...range,limit:'20',offset:'20'});
  assert.equal(first.total,127);
  assert.equal(second.total,127);
  assert.equal(new Set([...first.entries,...second.entries].map(row => row.id)).size,40);
  assert.deepEqual(names({q:'diseased giant rat',alignment:'unaligned'}), ['Diseased Giant Rat']);
  assert.throws(() => searchMonsters({alignment:'unknown'}), {status:400});
  assert.throws(() => search(store,{kind:'item',alignment:'neutral'}), {status:400});

  const [cloudGiant] = searchMonsters({q,alignment:'weighted'}).entries;
  const personal = {...cloudGiant,text:'Изменённый личный текст.',links:[]};
  const customId = {...cloudGiant,id:'personal:synthetic-cloud-giant',links:[]};
  const customStore = openStore(':memory:');
  t.after(() => customStore.close());
  customStore.catalog.importEntries({schemaVersion:1,entries:[personal,customId]},{apply:true});
  assert.equal(search(customStore,{kind:'monster',q}).total,2);
  assert.equal(search(customStore,{kind:'monster',q,alignment:'neutral-good'}).total,0);
});

test('bestiary languages distinguish direct speech, understanding, conditions and telepathy', t => {
  const store = fixture(t);
  const monsters = fields => search(store,{kind:'monster',...fields});
  const names = (q,language) => monsters({q,language}).entries.map(row => row.name.en);
  assert.deepEqual(names('invisible stalker','speaks:auran'), ['Invisible Stalker']);
  assert.deepEqual(names('invisible stalker','understands:common'), ['Invisible Stalker']);
  assert.deepEqual(names('invisible stalker','speaks:common'), []);
  assert.deepEqual(names('werewolf','form:common'), ['Werewolf']);
  assert.deepEqual(names('werewolf','speaks:common'), []);
  assert.deepEqual(names('acolyte','choice'), ['Acolyte']);
  assert.deepEqual(names('acolyte','speaks:common'), []);
  assert.deepEqual(names('dretch','telepathy'), ['Dretch']);
  assert.deepEqual(names('dretch','speaks:abyssal'), ['Dretch']);
  assert.deepEqual(names('dretch','understands:abyssal'), []);
  assert.deepEqual(names('aboleth','speaks:common'), []);
  assert.deepEqual(names('couatl','speaks-all'), ['Couatl']);
  assert.deepEqual(names('shield guardian','commands'), ['Shield Guardian']);
  assert.deepEqual(names('shield guardian','understands:common'), []);
  assert.ok(names('skeleton','depends').includes('Skeleton'));
  assert.deepEqual(names('diseased giant rat','none'), ['Diseased Giant Rat']);

  assert.equal(monsters({language:'speaks:common'}).total,64);
  assert.equal(monsters({language:'understands:common'}).total,9);
  assert.equal(monsters({language:'form:common'}).total,5);
  assert.equal(monsters({language:'telepathy'}).total,23);
  assert.equal(monsters({language:'none'}).total,128);
  const compare = {language:'none',alignment:'unaligned',source:'System Reference Document 5.1',sort:'challenge-desc'};
  const expected = monsters({...compare,limit:'100'});
  const first = monsters({...compare,limit:'20'});
  const next = monsters({...compare,limit:'20',offset:'20'});
  assert.ok(expected.total > 40);
  assert.deepEqual([...first.entries,...next.entries],expected.entries.slice(0,40));

  const options = store.catalog.coverage().filters.monsterLanguages;
  assert.ok(options.includes('form:common') && options.includes('telepathy'));
  assert.ok(!options.includes('speaks:invented'));
  assert.throws(() => monsters({language:'speaks:invented'}),{status:400});
  assert.throws(() => search(store,{kind:'spell',language:'telepathy'}),{status:400});
  assert.throws(() => store.catalog.search(new URLSearchParams('kind=monster&language=none&language=telepathy')),{status:400});
});

test('bestiary language filters cannot attribute reviewed languages to an altered card', t => {
  const store = fixture(t);
  const query = {kind:'monster',q:'treant'};
  const [entry] = search(store,query).entries;
  const alteredCards = [
    {...entry,text:'Личное описание.'},
    {...entry,source:{...entry.source,url:entry.source.url.replace(/#page=\d+$/,'#page=322')}},
  ];
  for (const card of alteredCards) {
    const personalStore = openStore(':memory:');
    try {
      personalStore.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true});
      assert.equal(search(personalStore,query).total,1);
      assert.equal(search(personalStore,{...query,language:'speaks:common'}).total,0);
    } finally {
      personalStore.close();
    }
  }
});
test('direct spell damage uses reviewed types and returns the same filtered order across pages', t => {
  const store = fixture(t);
  const spells = fields => search(store,{kind:'spell',...fields});
  const names = fields => spells(fields).entries.map(row => row.name.en);
  assert.deepEqual(names({level:'3',damageType:'fire'}).sort(), ['Fireball','Glyph of Warding']);
  assert.deepEqual(names({level:'3',damageType:'lightning'}).sort(),
    ['Call Lightning','Glyph of Warding','Lightning Bolt']);
  assert.deepEqual(names({level:'3',damageType:'acid'}), ['Glyph of Warding']);
  assert.deepEqual(names({level:'3',damageType:'radiant'}), ['Spirit Guardians']);
  assert.deepEqual(names({level:'3',damageType:'necrotic'}).sort(), ['Spirit Guardians','Vampiric Touch']);
  assert.deepEqual(names({level:'3',damageType:'bludgeoning'}), ['Wind Wall']);
  assert.deepEqual(names({q:'web',damageType:'fire'}), ['Web']);
  assert.deepEqual(names({q:'hellish rebuke',damageType:'fire'}), ['Hellish Rebuke']);
  assert.deepEqual(names({q:'protection from energy',damageType:'fire'}), []);
  assert.deepEqual(names({q:'wall of fire',damageType:'fire'}), ['Wall of Fire']);
  assert.deepEqual(names({q:'fire shield',damageType:'fire'}), ['Fire Shield']);
  assert.deepEqual(names({q:'fire shield',damageType:'cold'}), ['Fire Shield']);
  assert.deepEqual(names({q:'ice storm',damageType:'cold'}), ['Ice Storm']);
  assert.deepEqual(names({q:'ice storm',damageType:'bludgeoning'}), ['Ice Storm']);
  assert.deepEqual(names({q:'dimension door',damageType:'force'}), []);
  assert.deepEqual(names({q:'arcane hand',damageType:'force'}), ['Arcane Hand']);
  assert.deepEqual(names({q:'arcane hand',damageType:'bludgeoning'}), ['Arcane Hand']);
  assert.deepEqual(names({q:'animate objects',damageType:'bludgeoning'}), []);
  assert.deepEqual(names({q:'contact other plane',damageType:'psychic'}), []);
  assert.deepEqual(names({q:'disintegrate',damageType:'force'}), ['Disintegrate']);
  assert.deepEqual(names({q:'disintegrate'}), ['Disintegrate']);
  assert.deepEqual(names({q:'fireball',level:'3',spellClass:'wizard',component:'V,S,M',damageType:'fire'}), ['Fireball']);

  const fields = {damageType:'fire',source:'System Reference Document 5.1',sort:'level-desc'};
  const all = spells(fields);
  assert.equal(all.total,20);
  const pages = [0,4,8,12,16].flatMap(offset => spells({...fields,limit:'4',offset:String(offset)}).entries);
  assert.deepEqual(pages,all.entries);
  assert.deepEqual(store.catalog.coverage().filters.spellDamageTypes,
    ['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder']);
  for (const fields of [{kind:'item',damageType:'fire'},{damageType:'fire'}, {kind:'spell',damageType:'unknown'}]) {
    assert.throws(() => search(store,fields),{status:400});
  }
  assert.throws(() => store.catalog.search(new URLSearchParams('kind=spell&damageType=fire&damageType=cold')),{status:400});
});

test('direct spell damage excludes local edits and mismatched source pages', t => {
  const official = fixture(t);
  const searchFireball = {kind:'spell',q:'fireball'};
  const [entry] = search(official,{...searchFireball,damageType:'fire'}).entries;
  const variants = [
    {...entry,text:'Вместо огня заклинание выпускает снежинки.'},
    {...entry,source:{...entry.source,url:entry.source.url.replace(/#page=\d+$/,'#page=145')}},
    {...entry,source:{...entry.source,version:'local test revision'}},
  ];
  for (const card of variants) {
    const store = openStore(':memory:');
    try {
      store.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true});
      assert.equal(search(store,searchFireball).total,1);
      assert.equal(search(store,{...searchFireball,damageType:'fire'}).total,0);
    } finally {
      store.close();
    }
  }
});

test('all SRD spell circles combine the thirteen damage types with exact card eligibility', t => {
  const store = fixture(t);
  const spells = fields => search(store, {kind:'spell', ...fields});
  const names = fields => spells(fields).entries.map(row => row.name.en).sort();
  const cases = [
    [{level:'6',damageType:'slashing'}, ['Blade Barrier','Wall of Thorns']],
    [{q:'forbiddance',damageType:'necrotic'}, ['Forbiddance']],
    [{q:'forbiddance',damageType:'radiant'}, ['Forbiddance']],
    [{q:'wall of ice',damageType:'fire'}, []],
    [{level:'7',damageType:'force'}, ['Arcane Sword']],
    [{level:'8',damageType:'bludgeoning'}, ['Earthquake']],
    [{level:'9',damageType:'fire'}, ['Meteor Swarm','Prismatic Wall']],
    [{level:'9',damageType:'force'}, []],
    [{level:'9',damageType:'necrotic'}, []],
    [{q:'wish'}, ['Wish']],
  ];
  for (const [filters, expected] of cases) assert.deepEqual(names(filters), expected);
  const totals = {acid:6, bludgeoning:8, cold:10, fire:20, force:6, lightning:8, necrotic:10,
    piercing:4, poison:4, psychic:6, radiant:9, slashing:2, thunder:4};
  const found = new Set();
  for (const [damageType, total] of Object.entries(totals)) {
    const result = spells({damageType,limit:'20'});
    assert.equal(result.total, total, damageType);
    for (const row of result.entries) found.add(row.id);
  }
  assert.equal(found.size, 73);

  const [official] = spells({q:'meteor swarm',damageType:'fire'}).entries;
  const personal = openStore(':memory:');
  t.after(() => personal.close());
  personal.catalog.importEntries({schemaVersion:1,entries:[{...official,text:'Личное описание заклинания.'}]},{apply:true});
  assert.equal(search(personal,{kind:'spell',q:'meteor swarm'}).total,1);
  assert.equal(search(personal,{kind:'spell',q:'meteor swarm',damageType:'fire'}).total,0);
});

test('artifact facets use structured type and attunement and hide private source titles', t => {
  const store = fixture(t);
  const title = 'System Reference Document 5.1';
  const base = {kind:'artifact', itemType:'wondrous', attunement:'true', source:title};
  const [orb] = search(store, base).entries;
  assert.equal(orb.id, 'srd51:2014:artifact:orb-of-dragonkind');
  assert.equal(search(store, {...base, attunement:'false'}).total,0);

  const first = store.read().context;
  store.access.apply({action:'bootstrap-owner',userId:'synthetic-artifact-filters',displayName:'Тестовый игрок',
    campaignId:first.campaignId,characterId:first.characterId});
  const privateTitle='Выдуманный источник артефактов';
  const {artifact, ...reference}=orb;
  const privateArtifact=(id,type,attunement)=>({...reference,id:'personal:artifact-filter-'+id,
    name:{ru:'Тестовый артефакт '+id,en:'Test artifact '+id},
    source:{...orb.source,title:privateTitle},links:[],
    ...(type?{artifact:{type,attunement}}:{})});
  store.catalog.importEntries({schemaVersion:1,entries:[
    privateArtifact('ring','ring',true),
    privateArtifact('other','other',false),
    privateArtifact('weapon','weapon',false),
    privateArtifact('unknown'),
  ]},{apply:true});

  const filtered={kind:'artifact',attunement:'false',source:privateTitle,sort:'item-type'};
  const matches=search(store,filtered).entries;
  assert.deepEqual(matches.map(row=>row.artifact.type),['other','weapon']);
  assert.deepEqual(search(store,{...filtered,limit:'1',offset:'1'}).entries,matches.slice(1));
  assert.deepEqual(search(store,{...filtered,sort:'item-type-desc'}).entries,[...matches].reverse());
  assert.equal(search(store,{kind:'artifact',source:privateTitle}).total,4);
  assert.throws(()=>search(store,{kind:'artifact',itemType:'potion'}),{status:400});
  assert.throws(()=>search(store,{kind:'item',itemType:'other'}),{status:400});
  assert.throws(()=>search(store,{kind:'artifact',rarity:'legendary'}),{status:400});
  assert.throws(()=>search(store,{kind:'spell',sort:'item-type'}),{status:400});

  const reader=store.forUser('synthetic-artifact-filters','artifact-filter-scope');
  assert.ok(store.catalog.coverage().filters.sources.artifact.includes(privateTitle));
  assert.deepEqual(reader.catalog.coverage().filters.sources.artifact,[title]);
  assert.equal(search(reader,filtered).total,0);
  assert.equal(search(reader,base).entries[0]?.id,orb.id);
});

test('the verified named NPC filter combines with type and source and sorts before paging', t => {
  const store = fixture(t);
  const files = [
    'legacy-2014-frozen-sick-named-npcs',
    'legacy-2014-frozen-sick-tulgi-cabin',
    'legacy-2014-frozen-sick-croaker-and-swarm',
  ];
  const entries = files.flatMap(file =>
    JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url))).entries
  ).filter(entry => entry.kind === 'monster');
  const expected = [
    'dden1-frulam-mondath', 'dden1-langdedrosa-cyanwrath', 'wildemount-ferol-sal',
    'wildemount-hulil-lutan', 'wildemount-old-croaker', 'wildemount-raegrin-mau', 'wildemount-tulgi-lutan',
  ].map(id => 'legacy:2014:monster:' + id);
  const supplements = reviewedSupplementalReferences()
    .filter(card => expected.includes(card.id) && !entries.some(entry => entry.id === card.id));
  const ordinaryWeapons = JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-weapons.json', import.meta.url)));
  const linkedWeapons = JSON.parse(readFileSync(new URL('../catalog/srd51-frozen-sick-linked-weapons.json', import.meta.url)));
  store.catalog.importEntries(ordinaryWeapons, {apply: true});
  store.catalog.importEntries({schemaVersion: 1, entries: linkedWeapons.entries.filter(card => card.id.endsWith(':dagger-plus-1'))}, {apply: true});
  store.catalog.importEntries({schemaVersion: 1, entries: [...entries, ...supplements]}, {apply: true, withBundledLinks: true});
  const base = {kind: 'monster', namedNpc: 'verified'};
  const before = store.read();
  const options = {...base, sort: 'challenge-desc'};
  const whole = search(store, options);
  assert.equal(whole.total, 7);
  assert.deepEqual(whole.entries.map(entry => entry.id).sort(), expected);
  assert.deepEqual(
    [0, 3, 6].flatMap(offset => search(store, {...options, limit: 3, offset}).entries.map(entry => entry.id)),
    whole.entries.map(entry => entry.id)
  );
  assert.equal(whole.entries[0].name.en, 'Langdedrosa Cyanwrath');
  assert.deepEqual(search(store, {...base, monsterType: 'beast', movement: 'swim'}).entries.map(row => row.name.en), ['Old Croaker']);
  assert.deepEqual(search(store, {...base, monsterType: 'undead'}).entries.map(row => row.name.en), ['Ferol Sal']);
  assert.equal(search(store, {kind: 'monster', q: 'Swarm of Undead Snakes'}).total, 1);
  assert.equal(search(store, {...base, q: 'Swarm of Undead Snakes'}).total, 0);
  assert.equal(search(store, {...base, movement: 'fly'}).total, 0);
  assert.equal(search(store, {...base, source: supplements[0].source.title}).total, 2);
  assert.equal(search(store, {...base, source: 'System Reference Document 5.1'}).total, 0);
  assert.deepEqual(store.read(), before);
});

test('a same-ID personal or changed stat block does not gain a verified named NPC match', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const cards = reviewedSupplementalReferences();
  const hulil = cards.find(entry => entry.id.endsWith(':wildemount-hulil-lutan'));
  const ferol = cards.find(entry => entry.id.endsWith(':wildemount-ferol-sal'));
  const personal = {...hulil, source: {...hulil.source, usage: 'personal'}, links: []};
  const changed = {...ferol, text: 'Другой вымышленный статблок.', links: []};
  store.catalog.importEntries({schemaVersion: 1, entries: [personal, changed]}, {apply: true});
  assert.equal(search(store, {kind: 'monster'}).total, 2);
  assert.equal(search(store, {kind: 'monster', namedNpc: 'verified'}).total, 0);
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-named-npc-reader';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId});
  const scoped = store.forUser(userId, 'synthetic-named-npc-view');
  assert.equal(search(scoped, {kind: 'monster', namedNpc: 'verified'}).total, 0);
});

test('named NPC parameters reject unknown values, repeats and other categories', t => {
  const store = fixture(t);
  for (const fields of [
    {kind: 'item', namedNpc: 'verified'}, {namedNpc: 'verified'},
    {kind: 'monster', namedNpc: ''}, {kind: 'monster', namedNpc: 'all'},
  ]) assert.throws(() => search(store, fields), {status: 400});
  assert.throws(
    () => store.catalog.search(new URLSearchParams('kind=monster&namedNpc=verified&namedNpc=verified')),
    {status: 400}
  );
});