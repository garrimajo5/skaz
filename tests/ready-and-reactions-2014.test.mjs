import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const file = new URL('../catalog/history/2026-12-10/ready-and-reactions-prior.json', import.meta.url);
const before = validateCatalog(JSON.parse(readFileSync(file, 'utf8')));
const byId = new Map(before.map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const [reactions, ready] = validateCatalog({ schemaVersion: 1, entries: bundle.entries.filter(card => byId.has(card.id)) });
const batch = 'ready-and-reactions';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const old = bundle.entries.map(card => byId.get(card.id) ?? card);
  writer.importEntries({ schemaVersion: 1, entries: old }, { apply: true });
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  const get = id => database.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(id).entry_json;
  const set = (id, value) => database.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(value, id);
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  const snapshot = () => before.map(({ id }) => get(id));
  return { reader, get, set, update, snapshot };
}

test('readying a spell uses the cast-time slot and concentration and checks range on release', () => {
  assert.match(ready.text, /Дистанцию до цели проверь, когда выполняешь подготовленный ответ/);
  assert.match(ready.text, /Наложи его сейчас, включая расход ячейки/);
  assert.match(ready.text, /требует концентрации, даже если само заклинание её не требует/);
  assert.match(ready.text, /«Волшебной стрелы» прекращается прежняя концентрация на «Паутине»/);
  assert.match(ready.text, /до начала своего следующего хода.*уже потраченная ячейка не вернётся/);
  assert.match(reactions.text, /в начале твоего следующего хода/);
  assert.match(reactions.text, /«Щит» можно наложить при попадании атакой/);
  assert.match(reactions.text, /«Контрзаклинание».*которое ты видишь в пределах 60 футов/);
  assert.match(reactions.text, /по-прежнему учитывай ограничения.*бонусным действием/);
});

test('both prior rules remain readable and updates expose linked examples and roll back exactly', t => {
  const { reader, update, snapshot } = fixture(t);
  const original = snapshot();
  for (const card of before) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(reader.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.deepEqual(update('--preview').pending, before.map(card => card.id));
  assert.deepEqual(snapshot(), original);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  for (const card of [reactions, ready]) {
    const { entry, related } = reader.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(link => link.id).sort(), card.links);
  }
  assert.ok(ready.links.includes('srd51:2014:spell:web'));
  assert.ok(reactions.links.includes('srd51:2014:spell:counterspell'));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(snapshot(), original);
});

test('a personal source or linked example halts the two rule updates without changing either record', t => {
  const { get, set, update, snapshot } = fixture(t);
  const original = snapshot();
  const personal = { ...before[1], text: 'Условие мастера.' };
  set(personal.id, JSON.stringify(personal));
  const withPersonal = snapshot();
  assert.throws(() => update('--apply'), /Unreviewed version.*:ready/);
  assert.deepEqual(snapshot(), withPersonal);
  set(personal.id, original[1]);

  const webId = 'srd51:2014:spell:web';
  const web = { ...JSON.parse(get(webId)), text: 'Личное описание.' };
  set(webId, JSON.stringify(web));
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*:web/);
  assert.deepEqual(snapshot(), original);
  assert.equal(get(webId), JSON.stringify(web));
});