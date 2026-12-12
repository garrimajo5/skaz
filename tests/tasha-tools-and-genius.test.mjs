import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-tools-and-genius.json', import.meta.url), 'utf8'));
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-' + id);

test('Tool Expertise doubles only the trained tool’s proficiency using the multiclass character level', () => {
  const card = get('tool-expertise');
  assert.match(card.text, /С 6-го уровня изобретателя.*бонус мастерства в проверке характеристики.*инструментом, которым владеешь/);
  assert.match(card.text, /Удваивается только бонус мастерства.*другое правило удвоения не даёт второй бонус мастерства/);
  assert.match(card.text, /общий уровень персонажа определяет бонус мастерства.*Изобретателя 6 \/ Волшебника 3.*\+4.*равен \+8/s);
  assert.ok(card.links.includes('srd51:2014:mechanic:multiclassing'));
});

test('Flash of Genius uses the artificer modifier after the d20 without applying to attacks', () => {
  const card = get('flash-of-genius');
  assert.match(card.source.url, /sage-advice-compendium#Artificer$/);
  assert.match(card.text, /С 7-го уровня изобретателя.*реакцией к своей проверке характеристики или спасброску.*другому существу.*видишь его в пределах 30 футов/);
  assert.match(card.text, /свой модификатор Интеллекта.*Броски атаки в умение не входят/);
  assert.match(card.text, /сразу после броска d20 и до применения его эффектов/);
  assert.match(card.text, /модификатор Интеллекта, но хотя бы один раз.*после продолжительного отдыха/);
  assert.match(card.text, /бонус к одному броску равен \+4, а полный запас — четыре использования/);
});

test('the two linked class cards install repeatably without writing character state', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { version } = bundledCatalog();
  store.catalog.installBundled({ version });
  const state = store.read();
  const result = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(result.added, 2 + result.bundledLinks.length);
  const repeat = store.catalog.importEntries(pack, { apply: true });
  assert.equal(repeat.added, 0);
  assert.equal(repeat.unchanged, 2);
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
