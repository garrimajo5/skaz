import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
import spellFacts from '../client/spell-facts.js';

const idFor = slug => 'srd51:2014:spell:' + slug;
const asMap = cards => new Map(cards.map(card => [card.id, card]));
const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prior = asMap(validateCatalog(read('history/2026-12-10/phb-errata-main-rules-prior.json')));
const original = asMap(validateCatalog(read('history/2026-11-28/bundled-catalog.json')));
const { bundle } = bundledCatalog();
const current = asMap(validateCatalog(bundle).filter(entry => prior.has(entry.id)));
const batch = 'phb-errata-main-rules';

test('PHB 2014 rules are shown first and labelled SRD notes retain the edition differences', () => {
  const cases = [
    ['acid-splash', [/одно видимое существо или два видимых существа/, /не больше 5 футов друг от друга/], /условие видимости отдельно не указано/],
    ['color-spray', [/ослеплено до конца твоего следующего хода/, /вычти его текущие хиты из запаса/i], /срок ослепления описан как окончание заклинания/],
    ['call-lightning', [/прямо над собой в пределах 120 футов/, /той же или другой видимой точке под облаком/, /3d10 электричеством/], /высоту центра облака 100 футов/],
    ['contagion', [/При попадании цель сначала отравлена/, /Три успешных спасброска снимают отравление/, /После трёх провалов отравление проходит, и ты выбираешь/, /Грязная лихорадка\. Цель совершает с помехой проверки и спасброски Силы, а также атаки на Силе/, /Склизкая погибель/], /применяет выбранную болезнь сразу при попадании/],
  ];
  for (const [slug, expectations, variant] of cases) {
    const next = current.get(idFor(slug));
    const previous = prior.get(next.id);
    const [main, srd, extra] = next.text.split('\nВариант SRD 5.1. ');
    assert.equal(extra, undefined);
    for (const expected of expectations) assert.match(main, expected);
    assert.match(srd, variant);
    assert.doesNotMatch(main, variant);
    assert.deepEqual({ ...next, text: previous.text }, previous);
    assert.ok(isReviewedCatalogEntry(previous));
  }
});

test('three official snapshots retain acid scaling and Color Spray materials but altered text does not', () => {
  const variants = slug => [current, prior, original].map(cards => cards.get(idFor(slug)));
  const acid = variants('acid-splash');
  for (const [level, count] of [[undefined, 1], [4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4]]) {
    const expected = spellFacts.calculate(acid[0], level);
    assert.deepEqual(expected.damage.dice, { count, sides: 6 });
    assert.equal(expected.savingThrow, 'dex');
    for (const card of acid) assert.deepEqual(spellFacts.calculate(card, level), expected);
  }
  for (const card of acid) assert.equal(spellFacts.summary({ ...card, text: card.text + '\nЛичное правило.' }, 11), null);
  const materials = variants('color-spray').map(card => spellMaterialReferences([card]));
  assert.match(materials[0][0].materials.description, /порошк/);
  for (const [ref] of materials) assert.deepEqual(ref.materials, materials[0][0].materials);
  const personal = { ...variants('color-spray')[0], text: 'Личное правило.' };
  assert.deepEqual(spellMaterialReferences([personal]), []);
});

test('the four-card update and rollback are atomic, exact and preserve a personal copy', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.importEntries({ schemaVersion: 1, entries: bundle.entries.map(card => prior.get(card.id) ?? card) }, { apply: true });
  const readStored = database.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  const writeStored = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const snapshot = () => [...prior.keys()].map(id => readStored.get(id).entry_json);
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  const previous = snapshot(), personal = prior.get(idFor('call-lightning'));
  writeStored.run(JSON.stringify({ ...personal, text: 'Личное правило.' }), personal.id);
  const withPersonal = snapshot();
  assert.throws(() => update('--apply'), /Unreviewed version.*call-lightning/);
  assert.deepEqual(snapshot(), withPersonal);
  writeStored.run(JSON.stringify(personal), personal.id);
  assert.equal(update('--preview').pending.length, 4);
  assert.deepEqual(snapshot(), previous);
  assert.equal(update('--apply').changed, 4);
  assert.equal(update('--apply').changed, 0);
  for (const [id, card] of current) assert.deepEqual(reader.lookup(new URLSearchParams({ id })).entry, card);
  assert.equal(update('--rollback').changed, 4);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(snapshot(), previous);
});
