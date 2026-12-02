import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['apparatus-of-the-crab', [208], 'legendary'],
  ['bag-of-beans', [209, 210], 'rare'],
  ['deck-of-many-things', [216, 217, 218], 'legendary']
].map(([slug, pages, rarity]) => {
  const single = read(slug);
  return {single, entry: single.entries[0], coverage: read(slug + '.coverage'), pages, rarity};
});
const [apparatus, bag, deck] = records.map(({entry}) => entry);
const refs = (entry, ...links) => assert.deepEqual(entry.links, links.map(link => 'srd51:2014:' + link));

test('the 2014 crab apparatus keeps cabin rules and the up/down effects of all ten levers', () => {
  const leverRows = [...apparatus.text.matchAll(/^(\d+)\. (.*) \/ (.*)$/gmu)];
  assert.deepEqual(leverRows.map(match => Number(match[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(apparatus.text, /КД 20, 200 хитов.*10 часов, делённых.*900 футов.*2к6 дробящего урона за минуту/u);
  assert.match(apparatus.text, /действием перемещает до двух рычагов.*возвращается в нейтральное положение/u);
  assert.match(leverRows[4][2], /\+8 к попаданию.*одна цель.*7 \(2к6\) дробящего/u);
  assert.match(leverRows[4][3], /схвачена, СЛ освобождения 15/u);
  assert.match(leverRows[8][2], /на расстояние до 20 футов/u);
  assert.match(leverRows[9][3], /закрыть и герметизировать/u);
});

test('the beans keep all d100 ranges, separate the spill from planting and preserve source exceptions', () => {
  const outcomes = [...bag.text.matchAll(/^(\d{2}(?:–\d{2})?)\. /gmu)].map(match => match[1]);
  assert.deepEqual(outcomes, ['01', '02–10', '11–20', '21–30', '31–40', '41–50', '51–60', '61–70',
    '71–80', '81–90', '91–99', '00']);
  assert.match(bag.text, /3к4 сухих боба.*10 футов.*Ловкости СЛ 15.*5к4 урона огнём.*половина/u);
  assert.match(bag.text, /политый боб срабатывает на этом месте через 1 минуту/u);
  assert.match(bag.text, /нечётном результате нужен спасбросок Телосложения СЛ 15.*чётном результате.*5к6 временных хитов/u);
  assert.match(bag.text, /81–90\..*Телосложения СЛ 20.*самую низкую характеристику.*10к6 урона силовым полем/u);
  refs(bag, 'monster:treant', 'monster:shrieker', 'monster:bulette', 'monster:mummy-lord');
});

test('the 2014 deck retains both sizes, 22 outcomes and the attached avatar stat block', () => {
  const [, , , mapping, effects] = deck.text.split('\n\n');
  assert.equal((mapping.match(/\*/gu) ?? []).length, 9);
  assert.equal(effects.split('\n').length, 22);
  assert.match(mapping, /Джокер с товарным знаком — Дурак\*\. Джокер без товарного знака — Шут/u);
  assert.match(deck.text, /75% колод содержат 13 карт, остальные — 22/u);
  assert.match(deck.text, /не больше часа.*не вытянуть объявленное число.*недостающие карты вылетят и сработают одновременно.*кроме Шута и Дурака/u);
  assert.match(effects, /Комета\. В одиночку одолей следующего враждебного монстра или следующую группу враждебных монстров/u);
  assert.match(effects, /Дурак\. Потеряй 10 000 опыта, сохраняя как минимум порог текущего уровня.*считаются одним/u);
  assert.match(effects, /Шут\. Получи 10 000 опыта или возможность вытянуть две карты/u);
  assert.match(effects, /Пустота\..*раскрывает место предмета, но не возвращает душу/u);
  assert.match(deck.text, /Аватар смерти\..*половине максимума хитов вызвавшего.*истинное зрение 60 футов/u);
  assert.match(deck.text, /заканчивает свой ход внутри объекта, получает 5 \(1к10\)/u);
  assert.match(deck.text, /Жатвенная коса\..*7 \(1к8 \+ 3\) рубящего и 4 \(1к8\) некротического/u);
  refs(deck, 'spell:wish');
});

test('all three articles import independently, resolve links and carry through v15 without applying effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);
    for (const {single, entry, coverage, pages, rarity} of records) {
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type: 'wondrous', rarity, attunement: false});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      const detail = store.catalog.lookup(new URLSearchParams({id: entry.id}));
      assert.deepEqual(detail.related.map(row => row.id).sort(), entry.links.toSorted());

      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, dependents.length);
    assert.deepEqual(store.read().state, before.state);
    assert.equal(store.inventory().entries.length, records.length);
    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
  } finally {
    store.close();
    restored.close();
  }
});
