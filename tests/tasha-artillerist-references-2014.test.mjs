import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-artillerist.json');
const [training, creation, modes] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('the 2014 Tasha articles keep preparation, cannon creation and activation separate', () => {
  for (const card of [training, creation, modes]) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, 'https://5e14.dnd.su/class/137-artificer/#specialist.artillerist');
    assert.match(card.source.version, /Tasha’s Cauldron of Everything/);
    if(card.id.includes('eldritch-cannon')) assert.match(card.source.terms, /по печатной Таше.*официальной эррате Эберрона/);
    else assert.match(card.source.terms, /Полная цифровая глава издателя пока недоступна/);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.match(training.text, /На 3-м уровне изобретателя.*владение инструментами резчика по дереву/);
  assert.match(training.text, /«Щит» и «Волна грома» всегда подготовлены.*не занимают места/);
  assert.match(creation.text, /Выбери тип пушки при создании/);
  assert.match(creation.text, /одновременно существует одна пушка/);
  assert.match(creation.text, /считается магическим предметом/);
  assert.match(creation.text, /КД 18 и 5 хитов за каждый уровень именно изобретателя/);
  assert.match(creation.text, /«Починка» возвращает 2к6 хитов/);
  assert.match(creation.text, /бонусным действием.*не дальше 60 футов/);
  assert.match(creation.text, /пушка с ногами может пройти или взобраться на расстояние до 15 футов/);
  assert.match(creation.text, /активация ячейку не расходует/i);
  assert.match(modes.text, /Выбери направление 15-футового конуса.*спасбросок Ловкости.*2к8 при провале и половина при успехе/);
  assert.match(modes.text, /в пределах 120 футов.*2к8 урона силовым полем.*оттолкни его от пушки на расстояние до 5 футов/);
  assert.match(modes.text, /пушка и выбранные существа в пределах 10 футов.*1к8.*минимум \+1/i);
});

test('each Artillerist reference is searchable in both languages and opens its real dependencies', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of [training, creation, modes]) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
});

test('a same-ID house rule for a cannon stops the whole package and remains private', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...creation, text: 'Тестовое правило ведущего для этой пушки.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, creation.id).entry, personal);
  assert.throws(() => lookup(reader, creation.id), { status: 404 });
  assert.throws(() => lookup(writer, training.id), { status: 404 });
  assert.throws(() => lookup(writer, modes.id), { status: 404 });
});
