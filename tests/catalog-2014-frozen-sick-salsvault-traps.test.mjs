import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-traps.json', import.meta.url), 'utf8'));
const [chest, door, flames] = validateCatalog(pack);
const lookup = (reader, id) => reader.catalog.lookup(new URLSearchParams({ id }));

test('S4 distinguishes a cold beam attack from teleportation without a damage roll', () => {
  for (const card of [chest, door]) assert.match(card.source.url, /#S4FrigidWoeLaboratory$/u);
  assert.match(chest.text, /При провале взлома замка, атаке по сундуку или попытке открыть его силой/u);
  assert.match(chest.text, /Бросок атаки луча \+4.*4 \(1к8\) урона холодом/u);
  assert.match(chest.text, /Осмотр сундука снаружи.*Мудрости \(Внимательность\) СЛ 13.*Интеллекта \(Магия\) СЛ 10/u);
  assert.match(chest.text, /на этом сундуке.*два флакона/u);
  assert.match(door.text, /между лабораторией S4 и хранилищем S5.*ауру школы Вызова/u);
  assert.match(door.text, /при провале взлома замка, атаке по двери или попытке открыть её силой.*в середину оружейного склада S15/iu);
  assert.match(door.text, /Интеллекта \(Расследование\) СЛ 13.*с обеих сторон.*Интеллекта \(Магия\) СЛ 10/u);
  assert.match(door.text, /стереть любую из двух надписей/u);
});

test('S5 ties the saving throw to active flames and preserves the published lever discrepancy', () => {
  assert.match(flames.source.url, /#S5DiseaseStorage$/u);
  assert.match(flames.text, /Пока .* активно пламя, вошедшее в помещение или начавшее там ход существо.*Ловкости СЛ 12/u);
  assert.match(flames.text, /4 \(1к8\) урона огнём, при успехе — половину/u);
  assert.match(flames.text, /Когда огонь выключен.*Мудрости \(Внимательность\) СЛ 13/u);
  assert.match(flames.text, /нижнее положение включает огонь, верхнее выключает.*S5 описывает огонь при поднятом рычаге/u);
  assert.match(flames.text, /осмотре рычага в лаборатории S4.*Мудрости \(Внимательность\) СЛ 13.*выцветшей красной краски/u);
  assert.match(flames.mechanic.effects[0], /спасбросок на входе/u);
  assert.match(flames.mechanic.effects[2], /Состояние огня задаёт мастер/u);
});

test('reviewed traps install once and expose all eleven links to the protected reader', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-trap-reader';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-trap-view');
    const before = reader.read();
    for (const card of [chest, door, flames]) {
      assert.throws(() => lookup(reader, card.id), { status: 404 });
    }
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const replay = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    assert.equal(replay.added, 0);
    assert.ok(replay.unchanged >= 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 11);
    for (const card of [chest, door, flames]) {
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
