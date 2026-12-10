import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const idFor = slug => 'srd51:2014:spell:' + slug;
const asMap = cards => new Map(cards.map(card => [card.id, card]));
const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prior = asMap(validateCatalog(read('history/2026-12-10/phb-errata-targets-and-timing-prior.json')));
const { bundle } = bundledCatalog();
const current = asMap(validateCatalog(bundle).filter(entry => prior.has(entry.id)));
const batch = 'phb-errata-targets-and-timing';

test('PHB 2014 rules are shown first and labelled SRD notes retain the edition differences', () => {
  const cases = [
    ['sanctuary', [/спасбросок Мудрости/, /или наносит урон другому существу/, /не защищает от эффектов по области/], /урон другому существу отдельно не назван/],
    ['unseen-servant', [/невидимая бесформенная сила Среднего размера/, /бонусным действием.*15 футов/, /дальше чем на 60 футов/], /без указания размера/],
    ['levitate', [/одну видимую цель: существо или незакреплённый предмет/, /сама перемещаться только отталкиваясь/, /не более 500 фунтов/, /величину до 20 футов вверх или вниз/], /Закреплённый PDF говорит о предмете/],
    ['sleet-storm', [/впервые за ход входит в область или начинает там свой ход/, /Появление области вокруг существа само по себе не считается входом/, /начинает свой ход в области и уже концентрируется/, /Метель не наносит прямого урона/], /без указания начала хода/],
  ];
  for (const [slug, expectations, variant] of cases) {
    const next = current.get(idFor(slug));
    const previous = prior.get(next.id);
    const [main, srd, extra] = next.text.split('\nВариант SRD 5.1. ');
    assert.equal(extra, undefined);
    for (const expected of expectations) assert.match(main, expected);
    assert.match(srd, variant);
    assert.doesNotMatch(main, variant);
    const material = previous.text.split("\n").find(line => /^Материальн|^Материалы:/u.test(line));
    assert.ok(material);
    assert.ok(main.includes(material));
    assert.deepEqual({ ...next, text: previous.text }, previous);
    assert.ok(isReviewedCatalogEntry(previous));
  }
});

test('previous official material snapshots remain visible for every spell, and a personal change has no checked materials', () => {
  const original=asMap(validateCatalog(read('history/2026-11-28/bundled-catalog.json')));
  const sleet=idFor('sleet-storm');
  const intermediate=validateCatalog(read('history/2026-12-08/spell-area-effects-prior.json')).find(card=>card.id===sleet);
  for (const [id,card] of current) {
    const [reference]=spellMaterialReferences([card]);
    assert.ok(reference, id);
    const versions=[prior.get(id),original.get(id)];
    if(id===sleet)versions.push(intermediate);
    for(const version of versions){
      assert.ok(isReviewedCatalogEntry(version),id);
      assert.deepEqual(spellMaterialReferences([version])[0].materials,reference.materials);
    }
    assert.deepEqual(spellMaterialReferences([{ ...card, text: card.text + '\nЛичное правило.' }]),[]);
  }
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
  const previous = snapshot(), personal = prior.get(idFor('sleet-storm'));
  writeStored.run(JSON.stringify({ ...personal, text: 'Личное правило.' }), personal.id);
  const withPersonal = snapshot();
  assert.throws(() => update('--apply'), /Unreviewed version.*sleet-storm/);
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
