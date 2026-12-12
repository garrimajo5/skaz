import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-level-six-infusions.json', import.meta.url), 'utf8'));
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-' + id);

test('sixth-level Tasha infusions preserve attunement, reaction timing and distinct charge limits', () => {
  assert.equal(cards.length, 5);
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.match(card.text, /^С 6-го уровня изобретателя.*требует настройки/);
    assert.ok(card.links.includes('legacy:2014:mechanic:artificer-tasha-known-and-active-infusions'));
  }

  const shield = get('repulsion-shield').text;
  assert.match(shield, /\+1 к КД сверх обычного бонуса щита/);
  assert.match(shield, /4 заряда.*рукопашная атака попадает.*держит щит.*сразу реакцией потратить 1 заряд.*до 15 футов.*1к4 потраченных зарядов на рассвете/);

  const weapon = get('radiant-weapon').text;
  assert.match(weapon, /\+1 к броскам атаки и урона.*бонусным действием.*30 футов.*ещё на 30 футов.*Погасить свет тоже можно бонусным действием/);
  assert.match(weapon, /4 заряда.*Сразу после.*попали атакой.*реакцией потратить 1 заряд.*Телосложения против СЛ заклинаний изобретателя.*ослеплён до конца своего следующего хода.*1к4 потраченных зарядов на рассвете/);
});

test('paths, resistance selection and spell recovery preserve their 2014 limits', () => {
  const boots = get('boots-of-the-winding-path').text;
  assert.match(boots, /бонусным действием.*до 15 футов.*свободным и видимым.*уже находился в течение этого хода/);

  const armor = get('resistant-armor').text;
  const types = /выбирает один вид урона: ([^.]+)\./.exec(armor)?.[1];
  assert.deepEqual(types.split(/, | или /), [
    'гром', 'излучение', 'кислота', 'некротическая энергия', 'огонь',
    'психическая энергия', 'силовое поле', 'холод', 'электричество', 'яд',
  ]);
  assert.match(armor, /при наложении инфузии выбирает.*пока носит доспех/);

  const ring = get('spell-refueling-ring').text;
  assert.match(ring, /Действием носитель восстанавливает себе одну потраченную ячейку.*3-го круга или ниже.*кольцо снова можно применить только со следующего рассвета/);
});

test('five infusion cards and dependencies are searchable and their repeat installation leaves the game unchanged', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { version } = bundledCatalog();
  store.catalog.installBundled({ version });
  const state = store.read();
  const result = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(result.added, 5 + result.bundledLinks.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 5);

  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const { entries } = store.catalog.search(new URLSearchParams({ kind: card.kind, q }));
      assert.ok(entries.some(entry => entry.id === card.id), q);
    }
    const { entry, related } = store.catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  assert.deepEqual(store.read(), state);
});
