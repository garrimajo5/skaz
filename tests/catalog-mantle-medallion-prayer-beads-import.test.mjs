import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['mantle-of-spell-resistance', 229, 'rare'],
  ['medallion-of-thoughts', 230, 'uncommon'],
  ['necklace-of-prayer-beads', 231, 'rare']
].map(([slug, page, rarity]) => {
  const bundle = read('srd51-' + slug);
  return {slug, page, rarity, bundle, entry: bundle.entries[0]};
});
const [mantle, medallion, beads] = records.map(({entry}) => entry);
const spell = slug => 'srd51:2014:spell:' + slug;
const command = (store, fields) => ({
  mutationId: randomUUID(), expectedRevision: store.read().revision, ...fields
});

test('2014 mantle, medallion and prayer beads carry distinct conditions and pools', () => {
  for (const {slug, bundle, entry, page, rarity} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [page]}]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.item.rarity, rarity);
    assert.equal(entry.item.type, 'wondrous');
    assert.equal(entry.item.attunement, true);
  }
  assert.match(mantle.text, /Пока носишь мантию.*с преимуществом спасброски против заклинаний/u);
  assert.equal(mantle.item.charges, undefined);

  assert.deepEqual(medallion.links, [spell('detect-thoughts')]);
  assert.match(medallion.text, /Пока носишь медальон.*действием потратить 1 заряд.*«Обнаружение мыслей».*СЛ спасброска 13/u);
  assert.equal(medallion.item.charges.max, 3);
  assert.match(medallion.item.charges.recharge, /на рассвете восстанавливается 1к3 потраченных заряда/u);

  assert.equal(beads.item.attunementRequirement, 'Жрец, друид или паладин.');
  assert.equal(beads.item.charges, undefined);
  assert.match(beads.text, /1к4 \+ 2 магические бусины.*снятая с ожерелья магическая бусина теряет магию/iu);
  assert.match(beads.text, /Мастер выбирает вид каждой магической бусины.*Виды могут повторяться/u);
  assert.match(beads.text, /носишь ожерелье.*бонусным действием.*используй свою СЛ заклинаний.*на следующем рассвете/u);
  const rows = [...beads.text.matchAll(/^(\d+(?:–\d+)?) — (.+)$/gmu)].map(([, range, result]) => [range, result]);
  assert.deepEqual(rows, [
    ['1–6', 'Благословение: «Благословение».'],
    ['7–12', 'Исцеление: «Лечение ран» 2-го круга или «Малое восстановление».'],
    ['13–16', 'Благосклонность: «Высшее восстановление».'],
    ['17–18', 'Кара: «Клеймящая кара».'],
    ['19', 'Призыв: «Планарный союзник».'],
    ['20', 'Хождение по ветру: «Хождение по ветру».']
  ]);
  assert.deepEqual(beads.links, ['bless','cure-wounds','lesser-restoration','greater-restoration',
    'branding-smite','planar-ally','wind-walk'].map(spell));
});

test('separate import and v15 preserve worn item conditions and only the medallion exposes a single counter', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 3);

    for (const {bundle: single, entry, rarity} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());
      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const add = command(store, {characterId: before.context.characterId, catalogId: entry.id, quantity: 1});
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    const tracked = () => store.inventory().entries.filter(row => row.chargeCounts !== undefined);
    assert.deepEqual(tracked(), []);
    const charges = (catalogId, operation, amount) => command(store, {
      characterId: before.context.characterId, catalogId, unit: 0, operation, amount
    });
    assert.throws(() => store.changeCharges(charges(beads.id, 'set', 3)), {status: 422});
    store.changeCharges(charges(medallion.id, 'set', 2));
    const spend = charges(medallion.id, 'spend', 1);
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed, true);
    assert.deepEqual(tracked().map(row => [row.catalogId, row.chargeCounts]), [[medallion.id, [1]]]);
    assert.deepEqual(store.read().state, before.state);

    restored.importActive(command(restored, {destination: 'new-campaign', file: store.exportActive(15)}));
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});
