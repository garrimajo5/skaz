import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'iron-flask', page: 228, rarity: 'legendary', target: 'srd51:2014:spell:identify'},
  {slug: 'restorative-ointment', page: 235, rarity: 'uncommon', target: 'srd51:2014:mechanic:poisoned'}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [flask, ointment] = records.map(({entry}) => entry);
const command = (store, fields) => ({
  mutationId: randomUUID(), expectedRevision: store.read().revision, ...fields
});

test('2014 flask covers every d100 outcome and ointment states dose and healing separately', () => {
  for (const {slug, bundle, entry, page, rarity, target} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [page]}]);
    assert.deepEqual(entry.links, [target]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.item.rarity, rarity);
    assert.equal(entry.item.type, 'wondrous');
    assert.equal(entry.item.attunement, false);
  }
  assert.match(flask.text, /60 футов.*родной план цели.*Мудрости СЛ 17.*провале.*с преимуществом/u);
  assert.match(flask.text, /одно существо.*до освобождения.*без воздуха, еды и воды/u);
  assert.match(flask.text, /Действием вынь пробку.*1 часа.*только защищается.*по истечении часа/iu);
  assert.match(flask.text, /«Опознание» обнаруживает наличие существа.*лишь открыв флягу/u);
  assert.match(flask.text, /таблице CC SRD 5\.1.*Basic Rules 2014 используется другая таблица/u);
  const table = [...flask.text.matchAll(/^(\d+)(?:–(\d+))? — (.+)$/gmu)];
  assert.deepEqual(table.map(([, first, last]) => [Number(first), Number(last || first)]),
    [[1,50],[51,54],[55,58],[59,62],[63,64],[65,65],[66,66],[67,67],[68,69],[70,73],
      [74,75],[76,77],[78,83],[84,86],[87,90],[91,91],[92,95],[96,96],[97,99],[100,100]]);
  assert.deepEqual(table.map(row => row[3]),
    ['пусто','демон (тип 1)','демон (тип 2)','демон (тип 3)','демон (тип 4)','демон (тип 5)','демон (тип 6)',
      'дэва','высший дьявол','низший дьявол','джинн','ифрит','любой элементаль','невидимый охотник',
      'ночная карга','планетар','саламандра','солар','суккуб или инкуб','ксорн']);
  assert.equal(flask.item.charges, undefined);

  assert.match(ointment.text, /3 дюйма.*1к4 \+ 1 доза.*алоэ.*полфунта/u);
  assert.match(ointment.text, /Действием одну дозу можно проглотить или нанести на кожу.*2к8 \+ 2 хита.*Отравленный.*всех болезней/u);
  assert.equal(ointment.item.charges.max, 5);
  assert.match(ointment.item.charges.recharge, /Потраченные дозы не восстанавливаются/u);
});

test('both entries import separately and spending a final dose preserves the hero and the empty jar', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

    for (const {bundle: single, entry, target, rarity} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id), [target]);
      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const add = command(store, {characterId: before.context.characterId, catalogId: entry.id, quantity: 1});
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    const jar = () => store.inventory().entries.find(row => row.entry.id === ointment.id);
    assert.equal(jar().chargeCounts, undefined);
    const dose = (operation, amount) => command(store, {
      characterId: before.context.characterId, catalogId: ointment.id, unit: 0, operation, amount
    });
    store.changeCharges(dose('set', 1));
    const spend = dose('spend', 1);
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed, true);
    assert.deepEqual(jar().chargeCounts, [0]);
    assert.equal(jar().quantity, 1);
    assert.deepEqual(store.read().state, before.state);

    restored.importActive(command(restored, {destination: 'new-campaign', file: store.exportActive(15)}));
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
  } finally {
    store.close();
    restored.close();
  }
});
