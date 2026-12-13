import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-faerie-dragon-older.json');
const [dragon] = validateCatalog(pack);
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));

test('the 2014 older faerie dragon gains a cumulative list, with one use per spell each day', () => {
  assert.ok(isReviewedCatalogEntry(dragon));
  assert.equal(dragon.source.url,'https://www.dndbeyond.com/monsters/17108-faerie-dragon-older');
  assert.deepEqual(dragon.monster, {
    size:'tiny', type:'dragon', armorClass:15, hitPoints:14, speed:{walk:10,fly:60},
    abilities:{str:3,dex:20,con:13,int:14,wis:12,cha:16}, challenge:'2', xp:450,
  });
  assert.match(dragon.text,/Харизма, СЛ 13, материальные компоненты не требуются.*добавляет заклинания к предыдущим цветам.*один раз в день/);
  assert.match(dragon.text,/Красный, 5 лет и младше/);
  assert.match(dragon.text,/Зелёный, 21–30 лет — Внушение/);
  assert.match(dragon.text,/фамильяр Покупателя — зелёный. Ему доступны заклинания красного, оранжевого, жёлтого и зелёного цветов/);
  assert.deepEqual(dragon.links.filter(id=>id.startsWith('srd51:2014:spell:')),[
    'color-spray','dancing-lights','hallucinatory-terrain','mage-hand','major-image',
    'minor-illusion','mirror-image','polymorph','suggestion',
  ].map(id=>'srd51:2014:spell:'+id));
});

test('invisibility, telepathy and the two breath outcomes keep their distinct conditions', () => {
  assert.match(dragon.text,/Бонусным действием.*магически становится невидимым.*вместе со всем снаряжением.*концентрацию как на заклинании/);
  assert.match(dragon.text,/Магическая телепатия действует только с другими волшебными дракончиками в пределах 60 футов/);
  assert.match(dragon.text,/Дыхание эйфории, перезарядка 5–6.*Одно существо.*5 футов.*Мудрости СЛ 11/);
  assert.match(dragon.text,/При провале.*не может использовать реакции.*1 минуты.*в начале каждого своего хода/);
  assert.match(dragon.text,/На 1–4.*не совершает действий и бонусных действий.*в случайном направлении/);
  assert.match(dragon.text,/На 5–6.*не перемещается.*только повторить спасбросок Мудрости СЛ 11.*Успех заканчивает эффект/);
});

test('install and repeat resolve eleven internal links without writing the game state', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const state = store.read();
  assert.equal(store.catalog.importEntries(pack).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
  assert.equal(dragon.links.length,11);
  assert.deepEqual(lookup(store,dragon.id).related.map(({id})=>id),dragon.links);
  for(const q of Object.values(dragon.name)) {
    assert.deepEqual(store.catalog.search(new URLSearchParams({kind:'monster',q})).entries,[dragon]);
  }
  assert.deepEqual(store.read(),state);
});