import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
import spellFacts from '../client/spell-facts.js';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const idFor = slug => 'srd51:2014:spell:' + slug;
const asMap = cards => new Map(cards.map(card => [card.id, card]));
const prior = asMap(validateCatalog(read('history/2026-12-10/named-spell-limits-prior.json')));
const { bundle } = bundledCatalog();
const current = asMap(validateCatalog(bundle).filter(entry => prior.has(entry.id)));
const batch = 'named-spell-limits';
const reviewedMaterials = cards => spellMaterialReferences(cards).map(({ catalogId, materials }) => ({ catalogId, materials }));

test('four ordinary spell cards explain placement, duration and outcomes without losing materials', () => {
  const cases = [
    ['black-tentacles', [/видимый участок земли в пределах дистанции/, /квадрат со стороной 20 футов/, /опутанным до конца заклинания или пока не освободится/]],
    ['freezing-sphere', [/Все существа в радиусе 60 футов/, /Лёд занимает квадрат 30×30 футов/, /Водные существа в радиусе совершают спасбросок от взрыва/, /Завершив накладывание, можешь оставить шар/, /снаряд для пращи/, /сам через 1 минуту после завершения накладывания/]],
    ['arcane-sword', [/в пределах дистанции парящий меч силы/, /Бонусным действием.*до 20 футов/]],
    ['magnificent-mansion', [/созданные заклинанием предметы рассеиваются дымом/i, /оставшиеся внутри существа и предметы оказываются в ближайших свободных местах/]],
  ];
  for (const [slug, patterns] of cases) {
    const next = current.get(idFor(slug));
    const old = prior.get(next.id);
    for (const description of patterns) assert.match(next.text, description);
    assert.deepEqual({ ...next, text: old.text }, old);
    assert.ok(isReviewedCatalogEntry(old));
  }
  const cards = [...current.values()];
  assert.equal(reviewedMaterials(cards).length, cases.length);
  assert.deepEqual(reviewedMaterials(cards), reviewedMaterials(cards.map(card => prior.get(card.id))));
});

test('both older official black tentacles retain the shared summary while altered cards cannot use it', () => {
  const blackTentacles = idFor('black-tentacles');
  const historic = validateCatalog(read('history/2026-12-08/spell-area-effects-prior.json')).find(card => card.id === blackTentacles);
  const versions = [current.get(blackTentacles), prior.get(blackTentacles), historic];
  const facts = spellFacts.calculate(versions[0], null);
  const summary = spellFacts.summary(versions[0], null);
  assert.match(summary, /спас ЛОВ · 3к6 дробящий/);
  const materials = reviewedMaterials([versions[0]]);
  for (const card of versions) {
    assert.deepEqual(spellFacts.calculate(card, null), facts);
    assert.equal(spellFacts.summary(card, null), summary);
    assert.deepEqual(reviewedMaterials([card]), materials);
    const changed = { ...card, text: card.text + '\nЛичное правило кампании.' };
    assert.equal(spellFacts.summary(changed, null), null);
    assert.deepEqual(reviewedMaterials([changed]), []);
  }
  const mansion = validateCatalog(read('history/2026-12-10/named-spell-choices-prior.json'))
    .find(card => card.id === idFor('magnificent-mansion'));
  assert.deepEqual(reviewedMaterials([mansion]), reviewedMaterials([current.get(mansion.id)]));
});

test('the exact spell updates roll back together and refuse a personal copy first', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  assert.equal(writer.previewBundled().added, bundle.entries.length);
  writer.importEntries({ schemaVersion: 1, entries: bundle.entries.map(card => prior.get(card.id) ?? card) }, { apply: true });
  const readStored = db.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  const writeStored = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const snapshot = () => [...prior.keys()].map(id => readStored.get(id).entry_json);
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const before = snapshot();
  const personal = prior.get(idFor('freezing-sphere'));
  writeStored.run(JSON.stringify({ ...personal, text: 'Личное правило кампании.' }), personal.id);
  const withPersonal = snapshot();
  assert.throws(() => update('--apply'), /Unreviewed version.*freezing-sphere/);
  assert.deepEqual(snapshot(), withPersonal);
  writeStored.run(JSON.stringify(personal), personal.id);
  assert.equal(update('--preview').pending.length, 4);
  assert.deepEqual(snapshot(), before);
  assert.equal(update('--apply').changed, 4);
  assert.equal(update('--apply').changed, 0);
  for (const [id, card] of current) assert.deepEqual(reader.lookup(new URLSearchParams({ id })).entry, card);
  for (const [query, slug] of [
    ['Evard’s Black Tentacles', 'black-tentacles'],
    ['Otiluke’s Freezing Sphere', 'freezing-sphere'],
    ['Mordenkainen’s Sword', 'arcane-sword'],
    ['Mordenkainen’s Magnificent Mansion', 'magnificent-mansion'],
  ]) {
    assert.equal(reader.search(new URLSearchParams({ q: query, kind: 'spell' })).entries[0].id, idFor(slug));
  }
  assert.equal(update('--rollback').changed, 4);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(snapshot(), before);
});
