import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const readPack = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = readPack('legacy-2014-spell-range-duration-slots.json');
const [range, duration, slots] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(readPack('legacy-2014-spell-targeting-and-areas.json'), { apply: true });
  return { writer, reader };
}

test('the three 2014 references resolve from both names and link to playable entries', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const entry of [range, duration, slots]) {
    for (const q of [entry.name.ru, entry.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'spellcasting' }));
      assert.deepEqual(match.entries.map(card => card.id), [entry.id]);
    }
    const detail = lookup(reader, entry.id);
    assert.deepEqual(detail.entry, entry);
    assert.deepEqual(detail.related.map(card => card.id).sort(), entry.links);
  }
});

test('2014 range, duration and slots retain casting limits and exact exceptions', () => {
  assert.match(range.text, /«Огненного шара» это выбранная точка/);
  assert.match(range.text, /сферы могут оказаться существа дальше 150 футов/);
  assert.match(range.text, /«На себя» у «Щита» ограничивает эффект заклинателем/);
  assert.match(range.text, /«Охраняющая связь» прямо прекращается.*дальше 60 футов/);
  assert.match(duration.text, /«Рассеивание магии» не убирает уже полученное мгновенное лечение/);
  assert.match(duration.text, /при потере концентрации.*«Тишине» можно удерживать концентрацию до 10 минут/);
  assert.match(duration.text, /«Вечный огонь» продолжается до рассеивания и не требует концентрации/);
  assert.match(slots.text, /одну доступную ячейку того же круга или выше/);
  assert.match(slots.text, /Для этого накладывания она считается заклинанием 2-го круга/);
  assert.match(slots.text, /«Магии договора».*после короткого или продолжительного отдыха/);
  assert.match(slots.text, /Доступная ячейка сама по себе не даёт знать или подготовить заклинание этого круга/);
  assert.match(slots.text, /общий уровень персонажа/);
  assert.match(slots.text, /Ритуал при наличии разрешающего умения тоже не требует ячейки и не повышает круг/);
});

test('a same-ID personal duration article prevents public import of all three references', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...duration, text: 'Особые правила времени для этой кампании.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.equal(isReviewedCatalogEntry(personal), false);
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, duration.id).entry, personal);
  assert.throws(() => lookup(writer, range.id), { status: 404 });
  assert.throws(() => lookup(writer, slots.id), { status: 404 });
  assert.throws(() => lookup(reader, duration.id), { status: 404 });
});