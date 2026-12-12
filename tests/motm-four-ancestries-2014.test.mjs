import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-four-ancestries.json');
const [aasimar, bugbear, goblin, hobgoblin] = validateCatalog(pack);
const variants = [aasimar, bugbear, goblin, hobgoblin];

test('four MotM player ancestry cards retain their exact provenance and timing', () => {
  assert.deepEqual(variants.map(({source}) => [new URL(source.url).pathname,source.version.match(/с\. (\d+)/)[1]]), [
    ['/species/1026378-aasimar','7'], ['/species/1026380-bugbear','8'],
    ['/species/1026391-goblin','20'], ['/species/1026393-hobgoblin','23']
  ]);
  assert.match(aasimar.text, /Действием коснись.*столько к4.*бонус мастерства.*Сумма восстанавливает/);
  assert.match(aasimar.text, /3-м уровне.*выбери одно.*бонусным действием.*1 минуты.*окончить бонусным действием.*продолжительного отдыха/);
  assert.match(aasimar.text, /видящие тебя.*10 футов, кроме союзников.*Харизмы.*СЛ 8 \+ бонус мастерства \+ модификатор Харизмы.*до конца твоего следующего хода/);
  assert.match(aasimar.text, /яркий свет на 10 футов и тусклый ещё на 10.*В конце каждого твоего хода.*урон излучением/);
  assert.match(aasimar.text, /Сияющая душа\. Полёт равен скорости ходьбы/);
  assert.match(bugbear.text, /остановиться.*Маленького существа.*без штрафов за протискивание/);
  assert.match(bugbear.text, /В свой ход.*рукопашной атаки.*5 футов.*для этой атаки/);
  assert.match(bugbear.text, /броском атаки до того, как оно сделало свой первый ход.*2к6 урона/);
  assert.match(goblin.text, /крупнее тебя.*урон атакой или заклинанием.*бонусу мастерства.*одного раза за ход/);
  assert.match(goblin.text, /применений равно бонусу мастерства.*продолжительного отдыха/);
  assert.match(goblin.text, /«Отход» или «Спрятаться» бонусным действием/);
  assert.match(hobgoblin.text, /«Помощь» бонусным действием.*бонусу мастерства.*Начиная с 3-го уровня.*один дополнительный эффект/);
  assert.match(hobgoblin.text, /получаете по 1к6 \+ твой бонус мастерства временных хитов/);
  assert.match(hobgoblin.text, /увеличиваются на 10 футов до начала твоего следующего хода/);
  assert.match(hobgoblin.text, /первое попадание.*помеху на следующий бросок атаки этой цели в пределах 1 минуты/);
  assert.match(hobgoblin.text, /проваливаешь проверку характеристики либо спасбросок.*видимых союзников в пределах 30 футов, максимум \+3.*отдельный.*бонусу мастерства/);
  for (const card of variants) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset,'5e-2014');
    assert.ok(card.links.includes('legacy:2014:mechanic:motm-ancestry-defaults'));
  }
});

test('player ancestry cards resolve by kind separately from existing monsters and preserve game state', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({id}) => id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion:1, entries:[feat] }, { apply:true });
  for (const file of ['eepc-other-ancestries','motm-ancestry-versions']) {
    store.catalog.importEntries(read('legacy-2014-'+file+'.json'), {apply:true,withBundledLinks:true});
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const stockIds = ['bugbear','goblin','hobgoblin'].map(slug => 'srd51:2014:monster:'+slug);
  const oldMonsters = stockIds.map(lookup);
  const before = store.read();
  const added = store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(added.added - added.bundledLinks.length,4);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,4);

  for (const card of variants) {
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id}) => id),card.links);
    for (const q of Object.values(card.name)) {
      const match = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q}));
      assert.ok(match.entries.some(({id}) => id === card.id));
    }
  }
  assert.ok(aasimar.links.includes('srd51:2014:spell:light'));
  for (const old of oldMonsters) {
    const found = store.catalog.search(new URLSearchParams({kind:'monster',q:old.entry.name.en}));
    assert.ok(found.entries.some(({id})=>id===old.entry.id));
    assert.ok(found.entries.every(({kind})=>kind==='monster'));
  }
  assert.deepEqual(stockIds.map(lookup),oldMonsters);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
