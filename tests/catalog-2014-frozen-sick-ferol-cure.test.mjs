import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-ferol-cure.json', import.meta.url), 'utf8'));
const [negotiation, tables, cure] = validateCatalog(pack);
const lookup = (reader, id) => reader.catalog.lookup(new URLSearchParams({ id }));

test('Ferol has an opposed initial check and a separate request for the key', () => {
  assert.match(negotiation.source.url, /#S17FerolsLaboratory$/u);
  assert.match(negotiation.text, /Харизмы \(Обман\).*состязание с Мудростью \(Проницательность\)/u);
  assert.match(negotiation.text, /нашли и смогли прочитать записку в S10 и упоминают замысел Ферола создать болезнь, способную убить богов.*с преимуществом/u);
  assert.match(negotiation.text, /Если Ферол поверил.*Если спросить о лекарстве.*Харизмы \(Убеждение\) СЛ 15.*ключ/u);
  assert.match(negotiation.text, /доверие завоевать не удалось.*сражается до уничтожения/u);
});

test('the lab table accident and the independent passive thresholds preserve their triggers', () => {
  assert.match(tables.text, /принудительно перемещают.*врезается в стол.*на этом столе ломаются.*Телосложения СЛ 11/u);
  assert.match(cure.source.url, /#S18DrownedCurativeLaboratory$/u);
  assert.match(cure.text, /глубиной 5 футов.*четыре гигантских краба.*пассивная Мудрость \(Внимательность\) 14/iu);
  assert.match(cure.text, /Крабы застают врасплох тех, кто их не заметил/u);
  assert.match(cure.text, /труднопроходимой для всех существ, кроме гигантских крабов/u);
  assert.match(cure.text, /пассивная Мудрость \(Внимательность\) 11.*запертый каменный сундук.*двадцать доз.*Запасной глаз/iu);
});

test('the new chapter references install idempotently and return all fourteen approved links', () => {
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
    const { campaignId, characterId } = store.read().context;
    const userId = 'synthetic-salsvault-cure-reader';
    store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
    const reader = store.forUser(userId, 'synthetic-salsvault-cure-view');
    const before = reader.read();
    assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
    assert.equal(pack.entries.reduce((count, row) => count + row.links.length, 0), 14);
    for (const card of [negotiation, tables, cure]) {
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
