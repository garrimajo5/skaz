import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'cube-of-force', pages: [215], rarity: 'rare', attunement: true, max: 36, recovery: '1к20'},
  {slug: 'cubic-gate', pages: [215], rarity: 'legendary', attunement: false, max: 3, recovery: '1к3'}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  assert.equal(bundle.entries.length, 1);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [force, gate] = records.map(record => record.entry);

test('the 2014 cube of force preserves six faces, timing and damage to its charge pool', () => {
  assert.match(force.text, /требующий настройки.*1 дюйма.*36 зарядов.*на рассвете.*1к20/u);
  assert.match(force.text, /Действием нажми на грань.*При нехватке зарядов ничего не происходит.*невидимый силовой барьер.*15 футов.*движется вместе с тобой/u);
  assert.match(force.text, /1 минуту.*шестой гранью.*пока не кончатся заряды.*другую грань.*начни отсчёт заново.*нельзя приблизиться к предмету/u);
  const faces = [...force.text.matchAll(/^(\d) — (\d) заряд.*$/gmu)].map(([, face, cost]) => [Number(face), Number(cost)]);
  assert.deepEqual(faces, [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 0]]);
  assert.match(force.text, /1 —.*газы, ветер и туман.*2 —.*неживую материю.*стены, полы и потолки.*3 —.*живую материю.*4 —.*эффекты заклинаний.*5 —.*Ничто не проходит.*стены, полы и потолки.*6 —.*выключается/su);
  assert.match(force.text, /становится целью.*соприкасается.*Распад — 1к12.*Рог взрыва — 1к10.*Проход сквозь стену — 1к6.*Радужные брызги — 1к20.*Огненная стена — 1к4/su);
  assert.deepEqual(force.links, [
    'srd51:2014:spell:disintegrate', 'srd51:2014:item:horn-of-blasting',
    'srd51:2014:spell:passwall', 'srd51:2014:spell:prismatic-spray', 'srd51:2014:spell:wall-of-fire'
  ]);
});

test('the 2014 cubic gate distinguishes one press and two presses with the same cost', () => {
  assert.match(gate.text, /3 дюйма.*из шести граней связана со своим планом.*Материальный план.*пять определяет мастер/u);
  assert.match(gate.text, /Действием один раз.*«Врата».*одним действием.*дважды.*«Уход в иной мир».*СЛ спасброска 17.*связанный с ней план/u);
  assert.match(gate.text, /3 заряда.*расходует 1 заряд, независимо от числа нажатий.*на рассвете.*1к3/u);
  assert.deepEqual(gate.links, ['srd51:2014:spell:gate', 'srd51:2014:spell:plane-shift']);
});

test('the two sourced items can be imported individually and carried without applying effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

    for (const {slug, bundle: single, entry, pages, rarity, attunement, max, recovery} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type: 'wondrous', rarity, attunement, charges:{max, recharge: recovery + ' израсходованных зарядов ежедневно на рассвете.'}});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      for (const q of [entry.name.ru, entry.name.en]) {
        assert.deepEqual(store.catalog.search(new URLSearchParams({kind: 'item', q, rarity})).entries.map(row => row.id), [entry.id]);
      }
      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));
    for (const [entry, amount, spend] of [[force, 36, 5], [gate, 3, 1]]) {
      const inventory = {characterId: before.context.characterId, catalogId: entry.id, unit: 0};
      const command = (operation, value) => ({...inventory, mutationId: randomUUID(),
        expectedRevision: store.read().revision, operation, amount: value});
      store.changeCharges(command('set', amount));
      const spent = command('spend', spend);
      store.changeCharges(spent);
      assert.equal(store.changeCharges(spent).replayed, true);
      assert.deepEqual(store.inventory().entries.find(row => row.catalogId === entry.id).chargeCounts, [amount - spend]);
    }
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
