import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['axe-beak',[366,367],'large',11,19,{walk:50},[14,12,12,2,10,5],'1/4',50],
  ['blood-hawk',[368],'small',12,7,{walk:10,fly:60},[6,14,10,3,14,5],'1/8',25],
  ['eagle',[371],'small',12,3,{walk:10,fly:60},[6,15,10,2,14,7],'0',10],
  ['vulture',[392],'medium',10,5,{walk:10,fly:50},[7,10,13,2,12,4],'0',10]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [axe,hawk,eagle,vulture] = records.map(record => record.entry);

test('the 2014 axe beak is flightless and its one attack deals slashing damage', () => {
  assert.match(axe.text,/Крупная нелетающая птица/u);
  assert.match(axe.text,/Клюв.*\+4.*5 футов.*6 \(1к8 \+ 2\) рубящего урона/u);
  assert.equal(axe.monster.speed.fly,undefined);
});

test('2014 blood hawk and vulture apply Pack Tactics at the target, with an able ally', () => {
  for (const [card,ally] of [[hawk,'ястреба'], [vulture,'грифа']]) {
    assert.ok(card.text.includes('в пределах 5 футов от цели есть хотя бы один союзник ' + ally +
      ', который не находится в состоянии «Недееспособность»'));
  }
  assert.match(hawk.text,/Острое зрение.*зависят от зрения/u);
  assert.match(hawk.text,/Клюв.*\+4.*5 футов.*4 \(1к4 \+ 2\) колющего урона/u);
  assert.match(vulture.text,/Острые зрение и нюх.*зависят от зрения или обоняния/u);
  assert.match(vulture.text,/Клюв.*\+2.*5 футов.*2 \(1к4\) колющего урона/u);
});

test('ordinary eagle and vulture keep a single attack and links to the distinct giant forms', () => {
  assert.match(eagle.text,/Острое зрение.*зависят от зрения/u);
  assert.match(eagle.text,/Когти.*\+4.*5 футов.*4 \(1к4 \+ 2\) рубящего урона/u);
  for (const card of [eagle,vulture]) {
    assert.doesNotMatch(card.text,/Мультиатака/u);
    assert.ok(card.links.includes(card.id.replace('monster:', 'monster:giant-')));
    assert.equal(card.monster.challenge,'0');
  }
});

test('each 2014 bird installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);
    assert.equal(preview.updated, 0);

    for (const {slug,pages,bundle:single,entry,stats} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.deepEqual(entry.monster, stats);
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).unchanged, 1);
      const card = store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
      const query = new URLSearchParams({kind:'monster',monsterType:'beast',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, dependents.length);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
