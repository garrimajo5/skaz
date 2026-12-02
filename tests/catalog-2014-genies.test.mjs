import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['djinni', {str:21, dex:15, con:22, int:15, wis:16, cha:20}, 161, 30, 90],
  ['efreeti', {str:22, dex:12, con:24, int:16, wis:15, cha:16}, 200, 40, 60]
].map(([slug, abilities, hitPoints, walk, fly]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  return {slug, bundle, entry:bundle.entries[0], stats:{size:'large', type:'elemental',
    armorClass:17, hitPoints, speed:{walk,fly}, abilities, challenge:'11', xp:7200}};
});
const [djinni, efreeti] = records.map(record => record.entry);

test('the 2014 djinni protects the exact entry, escape and visibility conditions of its whirlwind', () => {
  assert.match(djinni.text,/В видимой точке в пределах 120 футов.*радиусом 5 футов и высотой 30 футов.*концентрируется как на заклинании и видит его/u);
  assert.match(djinni.text,/Входящее в вихрь существо, кроме джинна.*спасбросок Силы СЛ 18.*При провале оно опутано.*передвинуть вихрь на расстояние до 60 футов вместе с опутанными/u);
  assert.match(djinni.text,/Действием существо может освободить себя или другую.*проверке Силы СЛ 18.*ближайшее место вне вихря/u);
  assert.match(djinni.text,/Три атаки скимитаром.*\+9.*12 \(2к6 \+ 5\).*3 \(1к6\) урона электричеством или громом/su);
  assert.match(djinni.text,/СЛ 17, бонус атаки заклинанием \+9.*Материальные компоненты не нужны/u);
  assert.match(djinni.text,/Три раза в день каждое —.*вместо воды может создать вино.*Хождение по ветру/u);
  assert.match(djinni.text,/Один раз в день каждое —.*только воздушный элементаль/u);
});

test('the 2014 efreeti separates two attacks of a single type, innate fire summoning and its immunities', () => {
  assert.match(efreeti.text,/Иммунитет к огню.*Тёмное зрение 120 футов.*пассивное Восприятие 12/u);
  assert.match(efreeti.text,/тело рассеивается вспышкой пламени и облачком дыма.*только снаряжение/u);
  assert.match(efreeti.text,/СЛ 15, бонус атаки заклинанием \+7.*Материальные компоненты не нужны/u);
  assert.match(efreeti.text,/Три раза в день каждое — «Увеличение\/Уменьшение», «Языки»/u);
  assert.match(efreeti.text,/Один раз в день каждое —.*только огненный элементаль.*«Огненная стена»/u);
  assert.match(efreeti.text,/Две атаки скимитаром или два броска пламени/u);
  assert.match(efreeti.text,/Скимитар.*\+10.*13 \(2к6 \+ 6\).*7 \(2к6\) урона огнём/u);
  assert.match(efreeti.text,/Бросок пламени.*\+7.*120 футов.*17 \(5к6\) урона огнём/u);
});

test('the genie entries install separately, resolve distinct links and stay out of hero inventory', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline,{apply:true});
    const before = store.read(), history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, ids.size + dependents.length);
    assert.equal(preview.updated,0);
    for(const {slug, bundle:single, entry, stats} of records){
      const coverage=read('srd51-'+slug+'.coverage');
      assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[310]}]);
      assert.equal(entry.source.url,coverage.sourceUrl+'#page=310');
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.equal(entry.ruleset,'5e-2014');
      assert.deepEqual(entry.monster,stats);
      assert.equal(store.catalog.importEntries(single).added,1);
      assert.equal(store.catalog.importEntries(single,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(single,{apply:true}).unchanged,1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:entry.id})).related.map(row=>row.id).sort(),entry.links.toSorted());
      assert.throws(()=>store.addInventory({mutationId:randomUUID(),expectedRevision:store.read().revision,
        characterId:before.context.characterId,catalogId:entry.id,quantity:1}),{status:422});
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added, dependents.length);
    const query=new URLSearchParams({kind:'monster',monsterType:'elemental',challenge:'11'});
    assert.deepEqual(store.catalog.search(query).entries.map(row=>row.id).sort(),[...ids].sort());
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
  } finally {
    store.close();
  }
});
