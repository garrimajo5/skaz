import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const curse = 'srd51:2014:spell:bestow-curse';
const memory = 'srd51:2014:spell:modify-memory';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => [curse,memory].includes(card.id)).map(card => [card.id,card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id,card]));

test('Bestow Curse 2014 distinguishes four alternatives, a wasted action and slot thresholds', () => {
  const card = stock.get(curse);
  const options = card.text.split('\n').filter(line => line.startsWith('•'));
  assert.equal(options.length, 4);
  assert.match(options[0], /Проверки и спасброски выбранной характеристики.*с помехой/);
  assert.match(options[1], /атакует тебя с помехой/);
  assert.match(options[2], /начале каждого своего хода.*спасбросок Мудрости.*действие этого хода уходит впустую/);
  assert.match(options[3], /1к8 некротического урона/);
  assert.match(card.text, /С разрешения мастера.*не сильнее перечисленных/);
  assert.match(card.text, /4-го круга продлевает концентрацию до 10 минут.*5–6-го дают 8 часов.*7–8-го — 24 часа.*9-го — до рассеивания/);
  assert.match(card.text, /Начиная с ячейки 5-го круга концентрация не требуется/);
});

test('Modify Memory 2014 separates application, event age and interrupted concentration', () => {
  const card = stock.get(memory);
  assert.match(card.text, /одно видимое существо в пределах 30 футов.*с преимуществом, если ты с ним сражаешься/);
  assert.match(card.text, /пережито целью за последние 24 часа и длиться не более 10 минут/);
  assert.match(card.text, /на языке, который цель понимает.*память заполнит пробелы/);
  assert.match(card.text, /Урон или другое заклинание.*прекращают заклинание без изменений памяти, даже если описание уже закончено/);
  assert.match(card.text, /При другом окончании эффект закрепляется, если описание было закончено до этого момента/);
  assert.match(card.text, /6-го, 7-го и 8-го кругов увеличивают давность события до 7 дней, 30 дней и года/);
  assert.match(card.text, /Предел длительности самого события остаётся 10 минут/);
  for (const id of [curse,memory]) {
    assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
    assert.deepEqual(stock.get(id).links, previous.get(id).links);
  }
});

test('both exact spell revisions update, replay, roll back and respect a personalized entry', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'curse-options-and-memory');
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set([curse,memory]));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  const manual = { ...previous.get(memory), text: 'Личная версия механики.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), memory);
  const changed = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*modify-memory/);
  assert.deepEqual(rows(), changed);
});

test('joint release updates four exact cards together and restores their previous content', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const ids = [curse, memory, 'srd51:2014:spell:greater-restoration', 'srd51:2014:spell:remove-curse'];
  const old = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id,card]));
  catalog.importEntries({ schemaVersion: 1, entries: bundle.entries.map(card => old.get(card.id) ?? card) }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'restoration-curses-and-memory');
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--rollback').changed, ids.length);
  assert.deepEqual(rows(), before);
});
