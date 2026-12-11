import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const bundle = read('srd51-ordinary-weapon-rules.json');
const [proficiency, melee, ranged, improvised, silvered] = validateCatalog(bundle);
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));
const references = [
  'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition',
  'legacy:2014:mechanic:ammunition-one-handed-loading',
];

test('the 2014 weapon rules preserve the exceptions and operation scope', () => {
  for (const [index, rule] of [proficiency, melee, ranged, improvised, silvered].entries()) {
    assert.ok(isReviewedCatalogEntry(rule));
    assert.equal(rule.source.url.split('#').at(-1), 'page=' + (index < 3 ? 64 : 65));
  }
  assert.match(proficiency.text, /бросок атаки выполняется без бонуса мастерства/);
  assert.match(proficiency.text, /не прибавляет бонус мастерства к урону/);
  assert.match(melee.text, /одну и ту же выбранную характеристику/);
  assert.match(melee.text, /Маленькому существу помеху/);
  assert.match(melee.text, /5 футов для атак этим оружием и определения досягаемости провоцированных атак им/);
  assert.match(melee.text, /рукопашной атаке двумя руками/);
  assert.match(ranged.text, /Дальше нормальной дальности атака получает помеху/);
  assert.match(ranged.text, /Дистанционная атака оружием со свойством «Боеприпасы» расходует один боеприпас/);
  assert.match(ranged.text, /При зарядке одноручного оружия нужна свободная рука/);
  assert.match(ranged.text, /Минута поиска после боя позволяет вернуть половину/);
  assert.match(ranged.text, /один боеприпас, когда для стрельбы используется действие, бонусное действие или реакция, независимо от числа доступных атак/);
  assert.match(ranged.text, /У ручного топора это Сила, у фехтовального кинжала можно выбрать Силу или Ловкость/);
  assert.match(improvised.text, /1к4.*20 и 60 футов/);
  assert.match(silvered.text, /одно оружие или десять боеприпасов можно за 100 зм/);
  assert.match(silvered.text, /учитывай описание защиты существа/);
});

test('the five rules are searchable and their links preserve the inventory source records', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const weapons = read('srd51-ordinary-weapons.json');
  store.catalog.importEntries(weapons, {apply:true});
  const supporting = reviewedSupplementalReferences().filter(({id}) => references.includes(id));
  assert.equal(supporting.length, references.length);
  store.catalog.importEntries({schemaVersion:1, entries:supporting}, {apply:true});
  const before = store.read();
  const inventory = store.inventory();
  assert.equal(store.catalog.importEntries(bundle).added, 5);
  assert.equal(store.catalog.importEntries(bundle, {apply:true}).added, 5);
  assert.equal(store.catalog.importEntries(bundle, {apply:true}).unchanged, 5);
  for (const rule of [proficiency, melee, ranged, improvised, silvered]) {
    const {related} = lookup(store, rule.id);
    assert.deepEqual(related.map(({id}) => id).sort(), rule.links);
    for (const q of Object.values(rule.name)) {
      const result = store.catalog.search(new URLSearchParams({kind:'mechanic', mechanicCategory:'equipment', q}));
      assert.ok(result.entries.some(({id}) => id === rule.id), q);
    }
  }
  for (const card of validateCatalog(weapons)) assert.deepEqual(lookup(store, card.id).entry, card);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.inventory(), inventory);
});
