import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-artificer-published-corrections.json');
const evidence = read('artificer-errata-scopes-2014.json');
const [tools, infusion, ritual, tinkering, rightTool, shot] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('the artificer notes keep the six exact errata scopes and publication boundaries', () => {
  const cases = [
    [tools, 'tools-material-clarification', 'eberron-errata.pdf', 'Tools Required'],
    [infusion, 'infused-container-contents', 'eberron-errata.pdf', 'Infusing an Item'],
    [ritual, 'purify-ritual-tag', 'tasha-errata.pdf', 'Artificer Spell List'],
    [tinkering, 'magical-tinkering', 'eberron-errata.pdf', 'Magical Tinkering'],
    [rightTool, 'right-tool', 'eberron-errata.pdf', 'The Right Tool for the Job'],
    [shot, 'repeating-shot-ammunition', 'tasha-errata.pdf', 'Repeating Shot'],
  ];
  for (const [card, key, file, heading] of cases) {
    const source = evidence.sources[file];
    const record = evidence.records.find(row => row.key === key);
    assert.equal(record.sourceFile, file);
    assert.equal(record.pdfPage, 1);
    assert.equal(card.source.url, source.requestedUrl + '#page=1');
    assert.ok(card.source.version.includes(heading));
    assert.ok(card.source.version.includes(source.errataVersion));
    assert.equal(card.source.usage, 'original-summary');
  }
  assert.match(tools.text, /через соответствующее классовое «Использование заклинаний».*компонент M/);
  assert.match(tools.text, /через умение другого класса, свои условия/);
  assert.match(infusion.text, /заканчивается инфузия.*содержимое безопасно появляется/);
  assert.match(infusion.text, /прокола, разрыва и взаимодействия с другим межпространственным вместилищем/);
  assert.match(ritual.text, /добавляет отметку «ритуал» к «Очищению пищи и питья»/);
  assert.match(ritual.text, /Условия подготовки и допуска задаёт классовая способность/);
  assert.match(tinkering.text, /подходят инструменты вора или ремесленника/);
  assert.match(rightTool.text, /можно воспользоваться с инструментами вора или ремесленника/);
  assert.match(shot.text, /нет боеприпаса.*один магический боеприпас в момент дальнобойной атаки/);
  assert.match(shot.text, /просто носит оружие или готовит атаку, запас не пополняется/);
});

test('each artificer note is searchable in both languages and opens canonical examples', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 6);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 6);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 6);
  assert.equal(writer.coverage().total, total + 6);
  for (const card of [tools, infusion, ritual, tinkering, rightTool, shot]) {
    for (const q of [card.name.ru, card.name.en]) {
      const match = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: card.mechanic.category }));
      assert.deepEqual(match.entries.map(({ id }) => id), [card.id]);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  assert.equal(lookup(reader, 'srd51:2014:spell:purify-food-and-drink').entry.spell.ritual, true);
  const alias = reader.search(new URLSearchParams({ q: 'Повторяющий выстрел', kind: 'mechanic', scope: 'text' }));
  assert.deepEqual(alias.entries.map(({ id }) => id), [shot.id]);
});

test('a same-ID personal artificer rule prevents all additions and stays private', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...infusion, text: 'У этого мастера другое правило окончания инфузии.' };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.equal(isReviewedCatalogEntry(personal), false);
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, infusion.id).entry, personal);
  for (const card of [tools, ritual, tinkering, rightTool, shot]) {
    assert.throws(() => lookup(writer, card.id), { status: 404 });
  }
  assert.throws(() => lookup(reader, infusion.id), { status: 404 });
});