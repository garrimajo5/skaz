import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const revival = 'srd51:2014:spell:revivify';
const raise = 'srd51:2014:spell:raise-dead';
const repose = 'srd51:2014:spell:gentle-repose';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => [revival, raise].includes(card.id)).map(card => [card.id,card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id,card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'revival-deadlines');
  return { database, read, rows, update };
}

test('the 2014 revival deadlines, rest penalty, and diamond costs remain distinct', () => {
  const quick = stock.get(revival);
  const late = stock.get(raise);
  assert.match(quick.text, /умершее не более минуты назад/);
  assert.match(quick.text, /Если до его истечения сработали «Нетленные останки», время под их защитой исключается/);
  assert.match(quick.text, /Наложение защиты позже не убирает уже прошедшее время/);
  assert.match(late.text, /умершее не более 10 дней назад, с 1 хитом, если душа свободна и согласна/);
  assert.match(late.text, /После первого завершённого продолжительного отдыха он равен −3, затем −2, −1 и исчезает после четвёртого/);
  for (const id of [revival, raise]) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [diamonds, diamond] = spellMaterialReferences([quick, late]);
  assert.match(diamonds.materials.price.text, /общей стоимостью 300 зм/);
  assert.match(diamond.materials.price.text, /не менее 500 зм/);
  assert.deepEqual([diamonds, diamond].map(ref => ref.materials.consumption.kind), ['consumed','consumed']);
});

test('both revival cards use internal cross-links and roll back exactly', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set([revival, raise]));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.ok([raise, repose].every(id => read(revival).related.some(card => card.id === id)));
  assert.ok([revival, repose].every(id => read(raise).related.some(card => card.id === id)));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a different published Gentle Repose prevents both updates atomically', t => {
  const { database, rows, update } = fixture(t);
  const manual = { ...stock.get(repose), text: 'Ручная трактовка срока.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), repose);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*gentle-repose/);
  assert.deepEqual(rows(), before);
});
