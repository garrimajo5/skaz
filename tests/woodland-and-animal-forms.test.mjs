import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const animals = 'srd51:2014:spell:conjure-animals';
const woodland = 'srd51:2014:spell:conjure-woodland-beings';
const concentration = 'srd51:2014:mechanic:concentration';
const beastExamples = [['rhinoceros','2',45], ['saber-toothed-tiger','2',52], ['brown-bear','1',34], ['ape','1/2',19], ['wolf','1/4',11]];
const feyExamples = [['sea-hag','2',52], ['dryad','1',22], ['satyr','1/2',31], ['blink-dog','1/4',22], ['sprite','1/4',2]];
const monsterId = slug => 'srd51:2014:monster:' + slug;
const previousBundle = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/woodland-and-animal-forms-prior.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(previousBundle).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'woodland-and-animal-forms');
  return { database, read, rows, update };
}

test('the 2014 group summons retain distinct types, slot bonuses, materials, and sample stat blocks', () => {
  const beastSpell = stock.get(animals);
  const feySpell = stock.get(woodland);
  assert.match(beastSpell.text, /звери также считаются феями/);
  assert.match(beastSpell.text, /в видимых свободных местах в пределах дистанции/);
  assert.match(beastSpell.text, /5-го круга удваивает.*7-го — утраивает, 9-го — увеличивает вчетверо/);
  assert.match(beastSpell.text, /Конкретных зверей определяет мастер.*рой не подходит/);
  assert.match(feySpell.text, /6-го круга удваивает.*ячейка 8-го — утраивает/);
  assert.match(feySpell.text, /Конкретных фей в рамках этого варианта определяет мастер/);
  assert.match(feySpell.text, /по одной ягоде падуба на призванное существо/);
  assert.doesNotMatch(feySpell.text, /6–7|8–9/);
  for (const [card, examples, type] of [[beastSpell, beastExamples, 'beast'], [feySpell, feyExamples, 'fey']]) {
    assert.match(card.text, /выбирает вариант количества и предельной опасности/);
    assert.deepEqual(card.spell, previous.get(card.id).spell);
    assert.deepEqual(new Set(card.links), new Set([concentration, ...examples.map(([slug]) => monsterId(slug))]));
    for (const [slug, challenge, hp] of examples) {
      const monster = stock.get(monsterId(slug)).monster;
      assert.equal(monster.type, type, slug);
      assert.equal(monster.challenge, challenge, slug);
      assert.equal(monster.hitPoints, hp, slug);
    }
  }
  const [holly] = spellMaterialReferences([beastSpell, feySpell]);
  assert.equal(holly.catalogId, woodland);
  assert.match(holly.materials.description, /падуб/);
});

test('both sets of already published examples remain readable through exact versions and rollback', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set([animals, woodland]));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  for (const id of [animals, woodland]) {
    assert.deepEqual(read(id).related.map(card => card.id).sort(), stock.get(id).links);
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a different published fey blocks both updates without changing the catalog', t => {
  const { database, rows, update } = fixture(t);
  const id = monsterId('sea-hag');
  const manual = { ...stock.get(id), text: 'Ручная трактовка игрока.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), id);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*sea-hag/);
  assert.deepEqual(rows(), before);
});
