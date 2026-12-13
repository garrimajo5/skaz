import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-croaker-and-swarm.json');
const [croaker, swarm] = validateCatalog(pack);
const toadId = 'srd51:2014:monster:giant-toad';
const snakesId = 'srd51:2014:monster:swarm-of-poisonous-snakes';
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));

test('Old Croaker retains cold immunity, swallow timing and one-target limit', () => {
  assert.ok(isReviewedCatalogEntry(croaker));
  assert.equal(croaker.source.url,'https://www.dndbeyond.com/monsters/744327-old-croaker');
  assert.deepEqual(croaker.monster, {
    size:'large', type:'beast', armorClass:11, hitPoints:39, speed:{walk:20,swim:40},
    abilities:{str:15,dex:13,con:13,int:2,wis:10,cha:3}, challenge:'1', xp:200,
  });
  assert.match(croaker.text,/Иммунитет к урону холодом/);
  assert.match(croaker.text,/опутывает её до конца захвата, СЛ высвобождения 13.*другую цель укусить нельзя/);
  assert.match(croaker.text,/удерживаемую цель Среднего размера или меньше.*заканчивает захват.*полностью укрыта.*В начале каждого хода Квакуна.*10 \(3к6\).*одна цель/);
  assert.match(croaker.text,/после гибели.*5 футов перемещения. При выходе.*ничком/iu);
});

test('the undead swarm preserves its poison defenses, health threshold and full poison damage', () => {
  assert.ok(isReviewedCatalogEntry(swarm));
  assert.equal(swarm.source.url,'https://www.dndbeyond.com/monsters/744338-swarm-of-undead-snakes');
  assert.deepEqual(swarm.monster, {
    size:'medium', type:'undead', armorClass:14, hitPoints:36, speed:{walk:30,swim:30},
    abilities:{str:8,dex:18,con:11,int:1,wis:10,cha:3}, challenge:'2', xp:450,
  });
  assert.match(swarm.text,/Иммунитет к урону ядом.*Отравление/);
  assert.match(swarm.text,/не восстанавливает хиты и не получает временные хиты.*без воздуха, еды, питья и сна/);
  assert.match(swarm.text,/\+6 к попаданию, досягаемость 0 футов.*7 \(2к6\).*у роя осталось не больше половины максимума хитов.*18 при максимуме 36.*3 \(1к6\).*СЛ 10.*14 \(4к6\).*половина при успехе/);
});

test('two adventure stat blocks keep vanilla base entries and play state intact', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(read('srd51-passive-and-group-checks.json'),{apply:true,withBundledLinks:true});
  const baseEntries = [lookup(store,toadId), lookup(store,snakesId)];
  const state = store.read();
  assert.equal(store.catalog.importEntries(pack).added,2);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,2);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
  for (const [card,baseId] of [[croaker,toadId],[swarm,snakesId]]) {
    assert.ok(card.links.includes(baseId));
    assert.deepEqual(lookup(store,card.id).related.map(({id})=>id),card.links);
    for(const q of Object.values(card.name)) {
      assert.deepEqual(store.catalog.search(new URLSearchParams({kind:'monster',q})).entries,[card]);
    }
  }
  assert.deepEqual([lookup(store,toadId),lookup(store,snakesId)],baseEntries);
  assert.equal(baseEntries[1].entry.monster.type,'beast');
  assert.deepEqual(store.read(),state);
});
