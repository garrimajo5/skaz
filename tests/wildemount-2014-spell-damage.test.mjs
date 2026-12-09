import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const directory = new URL('../catalog/',import.meta.url);
const read = file=>JSON.parse(readFileSync(new URL(file+'.json',directory),'utf8'));
const records = read('wildemount-2014-spell-damage');
const scope = read('dndsu-spell-index-metadata').records.filter(row => row.sourceIds.includes('116'));
const packs = readdirSync(directory).filter(name=>/^legacy-2014-.*summaries.*\.json$/.test(name))
  .map(name=>read(name.slice(0,-5)));
const cards = new Map(packs.flatMap(({entries})=>entries).map(card=>[card.id,card]));
const id = slug=>'legacy:2014:spell:'+slug;
const source = 'Explorer’s Guide to Wildemount';
const query = (store,params) => store.catalog.search(new URLSearchParams({kind:'spell',source,...params}));

test('damage registry accounts for every installed Dunamancy card and marks transfers separately', () => {
  const identities = new Map(scope.map(row=>[row.pageId,row]));
  const registry = Object.entries(records.entries);
  assert.equal(registry.length,15);
  assert.deepEqual(new Set(registry.map(([,row])=>row.observationId)),new Set(identities.keys()));
  for (const [cardId,row] of registry) {
    const card = cards.get(cardId), evidence = identities.get(row.observationId);
    assert.ok(card && evidence,cardId);
    assert.equal(card.source.url,row.cardSourceUrl);
    assert.equal(card.spell.level,evidence.fields.level);
    assert.equal(new URL(row.evidenceUrl).pathname,new URL(evidence.url).pathname);
  }
  assert.equal(records.entries[id('tether-essence')].damage.kind,'transfer');
  const direct = registry.filter(([,row])=>row.damage.kind==='direct');
  assert.equal(direct.length,9);
  assert.equal(direct.reduce((sum,[,row])=>sum+row.damage.types.length,0),11);
});

test('damage types combine with the Wildemount traditions, including each Reality Break outcome', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.importEntries(bundledCatalog().bundle,{apply:true});
    for (const pack of packs) store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
    const seen = params=>query(store,params).entries.map(row=>row.id).sort();
    assert.equal(query(store,{}).total,15);
    assert.deepEqual(seen({damageType:'force'}),['dark-star','gravity-fissure','gravity-sinkhole',
      'magnify-gravity','pulse-wave','ravenous-void','reality-break'].map(id).sort());
    assert.deepEqual(seen({damageType:'necrotic'}),['sapping-sting','time-ravage'].map(id).sort());
    const eighth = {level:'8',spellClass:'wizard'};
    for (const damageType of ['force','cold','psychic']) {
      assert.deepEqual(seen({...eighth,spellSubclass:'wizard-chronurgy',damageType}),[id('reality-break')]);
    }
    assert.deepEqual(seen({...eighth,spellSubclass:'wizard-graviturgy',damageType:'force'}),[id('dark-star')]);
    assert.deepEqual(seen({...eighth,spellSubclass:'wizard-graviturgy',damageType:'thunder'}),[]);
    assert.deepEqual(seen({q:'Tether Essence'}),[id('tether-essence')]);
    for (const damageType of store.catalog.coverage().filters.spellDamageTypes) {
      assert.deepEqual(seen({q:'Tether Essence',damageType}),[]);
    }
  } finally {store.close();}
});

test('the Wildemount type guard rejects an altered card even if the source, circle and ID match', () => {
  const store=openStore(':memory:');
  try {
    const card=cards.get(id('reality-break'));
    store.catalog.importEntries({schemaVersion:1,entries:[{...card,text:card.text+' Личная редакция.'}]},{apply:true});
    assert.equal(query(store,{q:'Reality Break'}).total,1);
    assert.equal(query(store,{q:'Reality Break',damageType:'force'}).total,0);
  } finally {store.close();}
});
