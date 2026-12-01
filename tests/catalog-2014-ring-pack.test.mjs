import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['evasion', 236, 'rare'],
  ['feather-falling', 236, 'rare'],
  ['free-action', 236, 'rare'],
  ['mind-shielding', 236, 'uncommon'],
  ['regeneration', 237, 'very-rare'],
  ['resistance', 237, 'rare'],
  ['spell-turning', 237, 'legendary'],
  ['telekinesis', 238, 'very-rare']
].map(([key, page, rarity]) => {
  const slug = 'ring-of-' + key;
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  return {key, slug, page, rarity, bundle, entry: bundle.entries[0]};
});
const [evasion, feather, free, mind, regeneration, resistance, turning, telekinesis] = records.map(record => record.entry);
const charges = {max: 3, recharge: '1к3 израсходованных зарядов ежедневно на рассвете.'};

test('2014 evasion, feather falling and free action distinguish reactions, passive movement and magical limits', () => {
  assert.deepEqual(evasion.item.charges, charges);
  assert.match(evasion.text, /носишь кольцо.*проваливаешь спасбросок Ловкости.*можешь реакцией потратить 1 заряд.*преуспеть в этом спасброске/u);
  assert.match(feather.text, /падаешь, пока носишь кольцо.*60 футов за раунд.*не получаешь урона от падения/u);
  assert.match(free.text, /носишь его, труднопроходимая местность не требует.*перемещения/u);
  assert.match(free.text, /Магия не может уменьшить твою скорость, парализовать тебя или опутать.*Немагические причины.*действуют обычно/u);
  assert.deepEqual(free.links, ['srd51:2014:mechanic:paralyzed', 'srd51:2014:mechanic:restrained']);
});

test('2014 mind shielding and regeneration keep the soul exception and the one-hit-point boundary', () => {
  assert.match(mind.text, /не действует магия.*читать твои мысли.*распознавать твою ложь.*мировоззрение или тип существа.*только с твоего согласия/u);
  assert.match(mind.text, /Действием.*само кольцо невидимым.*тратишь на это действие, снимаешь кольцо или умираешь/u);
  assert.match(mind.text, /умираешь с надетым кольцом.*ещё нет души.*твоя душа входит.*остаться в кольце или отправиться в посмертие.*телепатически общаться.*Носитель не может помешать/u);
  assert.match(regeneration.text, /носишь кольцо.*каждые 10 минут.*1к6 хитов.*хотя бы 1 хит/u);
  assert.match(regeneration.text, /полностью восстанавливает функции через 1к6 \+ 1 дней.*всё это время.*хотя бы 1 хит/u);
});

test('2014 resistance identifies one damage type and covers each result on the d10', () => {
  assert.match(resistance.text, /сопротивление одному типу урона.*соответствует камню.*мастером.*броском к10/u);
  const variants = [...resistance.text.matchAll(/^(\d+) — (.+?) · (.+)\.$/gmu)]
    .map(([, roll, damage, gem]) => [Number(roll), damage, gem]);
  assert.deepEqual(variants, [
    [1, 'кислота', 'жемчуг'], [2, 'холод', 'турмалин'], [3, 'огонь', 'гранат'],
    [4, 'силовое поле', 'сапфир'], [5, 'электричество', 'цитрин'], [6, 'некротическая энергия', 'гагат'],
    [7, 'яд', 'аметист'], [8, 'психическая энергия', 'нефрит'], [9, 'излучение', 'топаз'],
    [10, 'гром', 'шпинель']
  ]);
  assert.match(resistance.text, /иллюстрации показан пример с гранатом/u);
});

test('2014 spell turning and telekinesis preserve their distinct target limits', () => {
  assert.match(turning.text, /преимуществом.*нацелены только на тебя и не действуют по области/u);
  assert.match(turning.text, /на к20 в таком спасброске выпало 20.*7-го круга или ниже.*не влияет на тебя.*исходного заклинателя.*кругом ячейки, СЛ спасброска, бонусом атаки и заклинательной характеристикой/u);
  assert.match(turning.text, /более высокого круга сохраняется преимущество.*отражение не срабатывает/u);
  assert.match(telekinesis.text, /носишь его.*«Телекинез» из кольца по желанию.*только предмет, который никто не носит и не несёт/u);
  assert.deepEqual(telekinesis.links, ['srd51:2014:spell:telekinesis']);
});

test('eight rings import individually, replay safely and keep manual effects and charges across v15', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const previous = {...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(previous, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 8);

    for (const {key, slug, bundle: single, entry, page, rarity} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [page]}]);
      assert.equal(entry.id, 'srd51:2014:item:' + slug);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type: 'ring', rarity, attunement: true, ...(key === 'evasion' ? {charges} : {})});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      for (const q of [entry.name.ru, entry.name.en]) {
        assert.deepEqual(store.catalog.search(new URLSearchParams({kind: 'item', q, rarity, attunement: 'true'})).entries.map(row => row.id), [entry.id]);
      }
      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));

    const inventory = {characterId: before.context.characterId, catalogId: evasion.id, unit: 0};
    const command = (operation, amount) => ({...inventory, mutationId: randomUUID(),
      expectedRevision: store.read().revision, operation, amount});
    store.changeCharges(command('set', 3));
    const spent = command('spend', 1);
    store.changeCharges(spent);
    assert.equal(store.changeCharges(spent).replayed, true);
    assert.deepEqual(store.inventory().entries.find(row => row.catalogId === evasion.id).chargeCounts, [2]);
    assert.deepEqual(store.read().state, before.state);

    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});
