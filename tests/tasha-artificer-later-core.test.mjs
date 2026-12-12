import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-artificer-later-core.json', import.meta.url), 'utf8'));
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-' + id);

test('the 10/14/18 artificer thresholds cover crafting, attunement and the four specific exceptions', () => {
  const adept = get('magic-item-adept').text;
  assert.match(adept, /С 10-го уровня.*четыре магических предмета/);
  assert.match(adept, /обычный или необычный.*четверть обычного времени и половину обычной стоимости.*20 дней и стоило бы 200 зм.*5 дней и 100 зм/s);
  const savant = get('magic-item-savant').text;
  assert.match(savant, /С 14-го уровня.*пять магических предметов/);
  assert.match(savant, /При настройке на магический предмет или его использовании игнорируй требования к классу, расе, заклинанию и уровню.*Сама настройка.*требуется/s);
  assert.match(get('magic-item-master').text, /С 18-го уровня.*шесть магических предметов/);
});

test('Spell-Storing Item validates the chosen spell, activation and the holder’s concentration', () => {
  const card = get('spell-storing-item');
  assert.match(card.text, /С 11-го уровня.*в конце продолжительного отдыха.*одно заклинание в одном предмете.*простого или воинского оружия.*заклинательная фокусировка/s);
  assert.match(card.text, /1-го или 2-го круга из списка изобретателя.*«1 действие».*Подготовка выбранного заклинания не требуется/);
  assert.match(card.text, /с предметом в руке.*действием «Использование предмета».*твой модификатор заклинательной характеристики.*её поддерживает существо, вызвавшее эффект/s);
  assert.match(card.text, /удвоенному модификатору твоего Интеллекта, минимум два использования.*запас не иссякнет.*снова не применишь это классовое умение.*Интеллекте 18.*восемь использований/s);
  assert.match(card.source.url, /sage-advice-compendium#Artificer$/);
  assert.ok(card.links.includes('srd51:2014:spell:faerie-fire'));
});

test('Soul of Artifice distinguishes its unconditional saving throw bonus from the 0-to-1 HP reaction', () => {
  const card = get('soul-of-artifice');
  assert.match(card.text, /С 20-го уровня изобретателя.*\+1 к каждому спасброску за каждый магический предмет, на который настроен в данный момент/);
  assert.match(card.text, /снизиться до 0 и это не убивает тебя мгновенно.*реакцией завершить одну из своих действующих инфузий.*снижаются до 1 вместо 0/s);
  assert.ok(card.links.includes('srd51:2014:mechanic:instant-death'));
});

test('external catalog packages retain the 1000-entry limit independently of the local reviewed corpus', () => {
  const card = get('spell-storing-item');
  const entries = Array.from({ length: 1001 }, (_, index) => ({
    ...card, id: 'legacy:2014:mechanic:external-limit-' + index,
  }));
  assert.equal(validateCatalog({ schemaVersion: 1, entries: entries.slice(0, 1000) }).length, 1000);
  assert.throws(() => validateCatalog({ schemaVersion: 1, entries }), { status: 422, message: /от 1 до 1000 записей/ });
});

test('five later class cards and their dependencies install repeatably without writing character state', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { version } = bundledCatalog();
  store.catalog.installBundled({ version });
  const state = store.read();
  const result = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(result.added, 5 + result.bundledLinks.length);
  const repeat = store.catalog.importEntries(pack, { apply: true });
  assert.equal(repeat.added, 0);
  assert.equal(repeat.unchanged, 5);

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
