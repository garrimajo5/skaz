import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {assertPlayableIndexedSpells} from './playable-indexed-spell-coverage-2014.mjs';

const directory = new URL('../catalog/', import.meta.url);
const loadFile = name => JSON.parse(read(new URL(name, directory), 'utf8'));
const manifest = loadFile('supplemental-2014-spell-damage.json');
const index = loadFile('dndsu-spell-index-metadata.json').records;
const files = readdirSync(directory);
const packs = files.filter(name=>/^(?:eepc|phb|legacy)-2014-.*summaries.*\.json$/.test(name)).map(loadFile);
const cards = new Map(packs.flatMap(({entries})=>entries).map(card=>[card.id,card]));
const reviewed = files.filter(name=>name==='srd51-cantrip-damage.json'||name.endsWith('-spell-damage.json')).map(loadFile);
const id = slug=>'legacy:2014:spell:'+slug;
const search = (catalog, params)=>catalog.search(new URLSearchParams({kind:'spell',...params}));

function installed() {
  const store = openStore(':memory:');
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for (const pack of packs) store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  return store;
}

test('the last 32 spell decisions match exact index pages and installed card versions', () => {
  const observed = new Map(index.map(row=>[row.pageId,row]));
  const rows = Object.entries(manifest.entries);
  assert.equal(rows.length,32);
  assert.equal(new Set(rows.map(([,row])=>row.observationId)).size,rows.length);
  for (const [cardId,row] of rows) {
    const card = cards.get(cardId), evidence = observed.get(row.observationId);
    assert.ok(card&&evidence,cardId);
    assert.equal(card.source.url,row.cardSourceUrl,cardId);
    assert.equal(card.spell.level,evidence.fields.level,cardId);
    assert.equal(row.evidenceUrl,evidence.url.replace('https://dnd.su/','https://5e14.dnd.su/'),cardId);
    assert.match(row.evidenceSha256,/^[a-f0-9]{64}$/,cardId);
  }
  assert.equal(rows.filter(([cardId])=>cards.get(cardId).spell.level<=5).length,29);
  assert.equal(rows.filter(([,row])=>row.damage.kind==='direct').length,9);
});

test('filter stays complete across all 524 reviewed cards and returns exact type sets before pagination', () => {
  const store = installed();
  try {
    assertPlayableIndexedSpells(store.catalog,[46,79,88,74,53,62,48,28,24,22]);
    const visible = new Set([0,100,200,300,400,500].flatMap(offset=>search(store.catalog,{limit:'100',offset:String(offset)}).entries.map(card=>card.id)));
    assert.equal(visible.size,524);
    const decisions = reviewed.flatMap(pack=>Object.entries(pack.entries));
    assert.equal(decisions.length,524);
    assert.deepEqual(new Set(decisions.map(([entryId])=>entryId)),visible);
    const damageTypes = store.catalog.coverage().filters.spellDamageTypes;
    assert.equal(damageTypes.length,13);
    for(const damageType of damageTypes){
      const params = {damageType,sort:'level-desc'};
      const expected = decisions.filter(([,row])=>row.damage.kind==='direct'&&row.damage.types.includes(damageType)).map(([entryId])=>entryId);
      const whole = search(store.catalog,{...params,limit:'100'});
      assert.deepEqual(new Set(whole.entries.map(card=>card.id)),new Set(expected),damageType);
      const paged = [];
      for(let offset=0;offset<whole.total;offset+=7) {
        const page=search(store.catalog,{...params,limit:'7',offset:String(offset)});
        assert.equal(page.total,whole.total,damageType);
        paged.push(...page.entries.map(card=>card.id));
      }
      assert.deepEqual(paged,whole.entries.map(card=>card.id),damageType);
    }
    const fizban = "Fizban’s Treasury of Dragons";
    assert.deepEqual(search(store.catalog,{source:fizban,level:'2',damageType:'cold'}).entries.map(card=>card.id),[id('rimes-binding-ice')]);
    assert.deepEqual(search(store.catalog,{source:'Acquisitions Incorporated',q:'magic missile',damageType:'force'}).entries.map(card=>card.id),[id('jims-magic-missile')]);
    assert.deepEqual(search(store.catalog,{source:'The Book of Many Things',level:'2',damageType:'force'}).entries.map(card=>card.id),[id('spray-of-cards')]);
    for(const [slug,damageType] of [['kinetic-jaunt','force'],['spirit-of-death','necrotic'],['fizbans-platinum-shield','cold'],['create-magen','piercing']]){
      const card=cards.get(id(slug)), params={q:card.name.ru,source:card.source.title,level:String(card.spell.level)};
      assert.deepEqual(search(store.catalog,{...params,damageType}).entries,[],slug);
      assert.deepEqual(search(store.catalog,params).entries.map(entry=>entry.id),[card.id],slug);
    }
  } finally {store.close();}
});

test('personal copy with the same stable ID is searchable without the shared direct-damage label', () => {
  const card = cards.get(id('rimes-binding-ice'));
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries({schemaVersion:1,entries:[{...card,text:card.text+' Личная редакция.'}]},{apply:true});
    const params={q:card.name.ru,source:card.source.title};
    assert.equal(search(store.catalog,params).total,1);
    assert.equal(search(store.catalog,{...params,damageType:'cold'}).total,0);
  } finally {store.close();}
});
