import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-office-library.json', import.meta.url), 'utf8'));
const [note, chest, library] = validateCatalog(pack);
const lookup = (reader, id) => reader.catalog.lookup(new URLSearchParams({ id }));

test('searching Ferol’s desk and opening the chest have separate outcomes', () => {
  assert.match(note.source.url, /#S10FerolSalsChamber$/u);
  assert.match(note.text, /При обыске стола.*кто понимает драконий.*за несколько минут.*Понимание языков/u);
  assert.match(note.text, /Прочитанная записка.*отдельном состязании.*S17/u);
  assert.match(chest.source.url, /#FerolSalsChamberChest$/u);
  assert.match(chest.text, /Дверь в покои Ферола S10 заперта.*рой змей-нежити.*атакует существо, которое его открыло/iu);
  assert.match(chest.text, /1006 см, 45 эм и 201 зм/u);
});

test('the deepest water, giant octopus contest and scroll search use independent conditions', () => {
  assert.match(library.source.url, /#S13DrownedLibrary$/u);
  assert.match(library.text, /У восточной стены.*глубина достигает 15 футов/u);
  assert.match(library.text, /выиграть состязание своей Мудрости \(Внимательность\) против Ловкости \(Скрытность\) осьминога/u);
  assert.match(library.text, /Пассивная Мудрость \(Внимательность\) 12 или выше либо успешная проверка Мудрости \(Внимательность\) СЛ 12/u);
  assert.match(library.text, /два свитка «Обнаружения магии»/u);
});

test('the three searchable references retain the thirteen approved links and never change game state', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-office-library-owner';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-office-library-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 13);
    for (const card of [note, chest, library]) {
      const detail = lookup(reader, card.id);
      assert.deepEqual(detail.entry, card);
      assert.deepEqual(detail.related.map(link => link.id).sort(), [...card.links].sort());
      for (const q of Object.values(card.name)) {
        const results = reader.catalog.search(new URLSearchParams({ q, kind: card.kind, mechanicCategory: 'exploration' }));
        assert.ok(results.entries.some(row => row.id === card.id));
      }
    }
    assert.deepEqual(reader.read(), before);
  } finally {
    store.close();
  }
});
