import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-later-infusions-and-lifetime.json', import.meta.url), 'utf8'));
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-' + id);

test('the 10th-level helmet and 14th-level armor distinguish prerequisites, effects and ranges', () => {
  const helm = get('helm-of-awareness').text;
  assert.match(helm, /С 10-го уровня изобретателя.*немагическому шлему.*требует настройки/);
  assert.match(helm, /инициативу с преимуществом.*нельзя застать врасплох.*недееспособен/);

  const armor = get('arcane-propulsion-armor').text;
  assert.match(armor, /С 14-го уровня изобретателя.*немагическому доспеху.*требует настройки.*скорость ходьбы увеличена на 5 футов/);
  assert.match(armor, /нельзя снять против твоей воли.*конечности.*те же функции/);
  assert.match(armor, /рукавиц.*простое магическое рукопашное оружие.*владеешь.*рука пуста.*1к8 урона силовым полем.*свойство «метательное».*20 футов.*60 футов.*сразу возвращается после атаки/s);
});

test('2014 infusion lifetime distinguishes replacement, death, capacity and the Soul of Artifice reaction', () => {
  const lifetime = get('infusion-lifetime');
  assert.match(lifetime.source.url, /sage-advice-compendium#Artificer$/);
  assert.match(lifetime.text, /нельзя снять досрочно по желанию.*через обычные отдыхи.*меняет эту изученную инфузию.*изобретатель умер.*модификатору Интеллекта, минимум через один день/);
  assert.match(lifetime.text, /сверх предела.*самая давняя.*содержимое без вреда появляется на месте предмета и рядом.*Душой изобретения.*с 20-го уровня.*1 хитом вместо 0.*не убило бы тебя мгновенно/s);
  assert.ok(lifetime.links.includes('legacy:2014:mechanic:artificer-tasha-soul-of-artifice'));
});

test('the late infusions and lifespan card resolve their checked dependencies and leave the game untouched', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { version } = bundledCatalog();
  store.catalog.installBundled({ version });
  const state = store.read();
  const result = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(result.added, 3 + result.bundledLinks.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);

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
