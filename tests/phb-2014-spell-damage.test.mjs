import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const load = name => JSON.parse(read(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
const manifest = load('phb-2014-spell-damage');
const scope = load('d07-phb2014-srd-spell-gap').open;
const packs = ['phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5',
  'legacy-2014-sixth-circle-summaries','legacy-2014-upper-circle-summaries'].map(load);
const cards = new Map(packs.flatMap(({entries}) => entries).map(card => [card.id,card]));
const source = "Player's Handbook";
const query = (store, params) => store.catalog.search(new URLSearchParams({kind:'spell',source,...params}));
const id = slug => 'phb:2014:spell:' + slug;

test('PHB damage decisions preserve all 42 recorded cards and exact source identities', () => {
  const observations = new Map(scope.map(row => [row.observationId,row]));
  assert.equal(Object.keys(manifest.entries).length,42);
  assert.deepEqual(new Set(Object.values(manifest.entries).map(row=>row.observationId)),new Set(observations.keys()));
  for (const [cardId,row] of Object.entries(manifest.entries)) {
    const card = cards.get(cardId), evidence = observations.get(row.observationId);
    assert.ok(card && evidence,cardId);
    assert.equal(row.cardSourceUrl,evidence.cardUrl,cardId);
    assert.equal(card.source.url,row.cardSourceUrl,cardId);
    assert.equal(card.spell.level,evidence.level,cardId);
    assert.match(row.evidenceSha256,/^[a-f0-9]{64}$/,cardId);
  }
  const direct = Object.values(manifest.entries).filter(row=>row.damage.kind==='direct');
  assert.equal(direct.length,17);
  assert.equal(direct.flatMap(row=>row.damage.types).length,25);
});

test('filter handles typed follow-up damage and omits attack or component-dependent damage', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of packs) store.catalog.importEntries(pack,{apply:true});
    const byName = (q,damageType) => query(store,{q,damageType}).entries.map(row=>row.id);
    for (const type of ['acid','cold','fire','lightning','poison','thunder']) {
      assert.deepEqual(byName('chromatic orb',type),[id('chromatic-orb')]);
    }
    assert.deepEqual(byName('chromatic orb','force'),[]);
    assert.deepEqual(byName('searing smite','fire'),[id('searing-smite')]);
    assert.deepEqual(byName('ensnaring strike','piercing'),[id('ensnaring-strike')]);
    assert.deepEqual(byName('thunderous smite','thunder'),[]);
    assert.deepEqual(byName('hex','necrotic'),[]);
    assert.deepEqual(byName('conjure barrage','piercing'),[]);
    assert.deepEqual(byName('conjure volley','slashing'),[]);
    assert.deepEqual(query(store,{q:'conjure barrage'}).entries.map(row=>row.id),[id('conjure-barrage')]);
    assert.deepEqual(byName('lightning arrow','lightning'),[id('lightning-arrow')]);
    assert.deepEqual(byName('tsunami','bludgeoning'),[id('tsunami')]);
    const sorted={damageType:'piercing',sort:'level-desc'};
    const all=query(store,sorted);
    assert.equal(all.total,4);
    assert.deepEqual([0,2].flatMap(offset=>query(store,{...sorted,limit:'2',offset:String(offset)}).entries),all.entries);
  } finally {store.close();}
});

test('a same-ID variation of a PHB spell remains searchable without a checked damage type', () => {
  const card = cards.get(id('chromatic-orb'));
  for (const variation of [
    {...card,text:card.text+' Личная редакция.'},
    {...card,source:{...card.source,url:'https://www.dndbeyond.com/spells/2318-ray-of-sickness'}},
    {...card,source:{...card.source,version:'local test revision'}},
  ]) {
    const store=openStore(':memory:');
    try {
      store.catalog.importEntries({schemaVersion:1,entries:[variation]},{apply:true});
      assert.equal(query(store,{q:'chromatic orb'}).total,1);
      assert.equal(query(store,{q:'chromatic orb',damageType:'acid'}).total,0);
    } finally {store.close();}
  }
});
