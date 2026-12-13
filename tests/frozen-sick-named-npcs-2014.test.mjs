import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-named-npcs.json');
const [hulil, raegrin, ferol] = validateCatalog(pack);
const cultFanatic = 'srd51:2014:monster:cult-fanatic';
const cultist = 'srd51:2014:monster:cultist';
const wight = 'srd51:2014:monster:wight';
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));
const spells = card => card.links.filter(id => id.startsWith('srd51:2014:spell:'));

test('C6 keeps Hulil’s reduced speed, defenses and exact prepared cleric spells', () => {
  assert.ok(isReviewedCatalogEntry(hulil));
  assert.equal(hulil.source.url,'https://www.dndbeyond.com/monsters/744316-hulil-lutan');
  assert.deepEqual(hulil.monster, {
    size:'medium', type:'humanoid', armorClass:13, hitPoints:33, speed:{walk:15},
    abilities:{str:11,dex:14,con:12,int:10,wis:13,cha:14}, challenge:'2', xp:450,
  });
  assert.match(hulil.text,/преимущество на спасброски против яда и сопротивление урону ядом/);
  assert.match(hulil.text,/4-го уровня.*Мудрость, СЛ 11, атака заклинанием \+3/);
  assert.match(hulil.text,/Подготовлены следующие заклинания жреца.*1-й круг, 4 ячейки.*2-й круг, 3 ячейки/);
  assert.match(hulil.text,/две рукопашные атаки.*\+4 к попаданию.*20\/60 футов.*4 \(1к4 \+ 2\)/);
  assert.deepEqual(spells(hulil), [
    'command','hold-person','inflict-wounds','light','sacred-flame','shield-of-faith','spiritual-weapon','thaumaturgy',
  ].map(id=>'srd51:2014:spell:'+id));
  assert.ok(hulil.links.includes('legacy:2014:mechanic:wildemount-frozen-sick-frigid-woe'));
});

test('Raegrin’s ancestry protects against magical sleep and does not give him Hulil’s spells', () => {
  assert.ok(isReviewedCatalogEntry(raegrin));
  assert.equal(raegrin.source.url,'https://www.dndbeyond.com/monsters/744330-raegrin-mau');
  assert.deepEqual(raegrin.monster, {
    size:'medium', type:'humanoid', armorClass:12, hitPoints:9, speed:{walk:30},
    abilities:{str:11,dex:12,con:10,int:10,wis:11,cha:10}, challenge:'1/8', xp:25,
  });
  assert.match(raegrin.text,/Наследие фей.*преимущество на спасброски против очарования.*Магия не может усыпить Рейгрина/);
  assert.match(raegrin.text,/Скимитар.*\+3 к попаданию.*4 \(1к6 \+ 1\)/);
  assert.doesNotMatch(raegrin.text,/Заклинатель|ячейки/);
  assert.deepEqual(spells(raegrin), ['srd51:2014:spell:sleep']);
});

test('Ferol keeps his Wight attacks, save and recovery limits with the Aeorian languages', () => {
  assert.ok(isReviewedCatalogEntry(ferol));
  assert.equal(ferol.source.url,'https://www.dndbeyond.com/monsters/744310-ferol-sal');
  assert.deepEqual(ferol.monster, {
    size:'medium', type:'undead', armorClass:14, hitPoints:45, speed:{walk:30},
    abilities:{str:15,dex:14,con:16,int:16,wis:13,cha:15}, challenge:'3', xp:700,
  });
  assert.match(ferol.text,/архаичные Драконий и Эльфийский.*Общим не владеет/);
  assert.match(ferol.text,/немагических непосеребрённых атак/);
  assert.match(ferol.text,/помехой все броски атаки.*Помеха также действует.*опираются на зрение/);
  assert.match(ferol.text,/дважды атакует длинным луком.*Одну атаку мечом можно заменить Вытягиванием жизни/);
  assert.match(ferol.text,/при провале спасброска Телосложения СЛ 13 максимум хитов цели уменьшается на полученный урон до конца её длительного отдыха/iu);
  assert.match(ferol.text,/через 24 часа.*не вернули к жизни и тело не уничтожено.*12 таких зомби/);
  assert.deepEqual(spells(ferol),[]);
});

test('three scene stat blocks resolve their links and leave original encounters and play state intact', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for (const dep of ['srd51-passive-and-group-checks.json','srd51-monster-actions-and-lairs.json','legacy-2014-frozen-sick-frigid-woe.json']) {
    store.catalog.importEntries(read(dep),{apply:true,withBundledLinks:true});
  }
  const baseEntries = [cultFanatic,cultist,wight].map(id=>lookup(store,id));
  const state = store.read();
  assert.equal(store.catalog.importEntries(pack).added,3);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,3);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,3);
  for (const [card,baseId] of [[hulil,cultFanatic],[raegrin,cultist],[ferol,wight]]) {
    assert.ok(card.links.includes(baseId));
    assert.deepEqual(lookup(store,card.id).related.map(({id})=>id),card.links);
    for(const q of Object.values(card.name)) {
      assert.deepEqual(store.catalog.search(new URLSearchParams({kind:'monster',q})).entries,[card]);
    }
  }
  assert.deepEqual([cultFanatic,cultist,wight].map(id=>lookup(store,id)),baseEntries);
  assert.equal(baseEntries[2].entry.monster.abilities.int,10);
  assert.deepEqual(store.read(),state);
});