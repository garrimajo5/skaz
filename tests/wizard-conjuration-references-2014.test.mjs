import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-wizard-conjuration.json');
const [savant, transposition, copying] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const file of [
    'legacy-2014-spell-targeting-and-areas.json',
    'legacy-2014-spell-range-duration-slots.json',
    'legacy-2014-wizard-spellbook-preparation.json',
    'legacy-2014-artificer-published-corrections.json',
    'legacy-2014-phb-wizard-feat-ammunition.json',
  ]) writer.importEntries(read(file), { apply: true });
  return { writer, reader };
}

test('Conjuration notes distinguish the two published references and the official ruling about books', () => {
  for (const card of [savant, transposition]) {
    assert.equal(card.source.url, 'https://5e14.dnd.su/class/105-wizard/#tradition.conjuration');
    assert.match(card.source.terms, /Первичная цифровая глава издателя пока недоступна/);
    assert.equal(card.source.usage, 'original-summary');
  }
  assert.equal(copying.source.url, 'https://www.dndbeyond.com/sources/dnd/sac/sage-advice-compendium#Wizard');
  assert.match(savant.text, /вдвое меньше золота и тратишь вдвое меньше времени/);
  assert.match(savant.text, /50 зм и 2 часа.*25 зм и 1 час/);
  assert.match(transposition.text, /действием.*видимое свободное место не дальше 30 футов/);
  assert.match(transposition.text, /в пределах 30 футов.*Маленьким или Средним существом/);
  assert.match(transposition.text, /Если оно согласно.*меняетесь местами/);
  assert.match(transposition.text, /продолжительного отдыха или когда ты накладываешь заклинание Школы Вызова 1-го круга или выше/);
  assert.match(copying.text, /страницы останутся пустыми/);
});

test('each reviewed Conjuration article can be found by two names and opens the corresponding game reference', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const card of [savant, transposition, copying]) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
  for (const [slug, level] of [['misty-step', 2], ['mage-hand', 0]]) {
    const { spell } = lookup(reader, 'srd51:2014:spell:' + slug).entry;
    assert.equal(spell.school, 'conjuration');
    assert.equal(spell.level, level);
  }
  assert.match(lookup(reader, 'legacy:2014:mechanic:wizard-minor-conjuration-damage').entry.text, /получает или наносит урон/);
});

test('a same-ID house rule for teleportation blocks all additions and stays private', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...transposition, text: 'Тестовое правило ведущего для перемещения.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, transposition.id).entry, personal);
  assert.throws(() => lookup(reader, transposition.id), { status: 404 });
  assert.throws(() => lookup(writer, savant.id), { status: 404 });
  assert.throws(() => lookup(writer, copying.id), { status: 404 });
});
