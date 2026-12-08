import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['protection-from-evil-and-good', 'dispel-evil-and-good', 'banishment'].map(slug => 'srd51:2014:spell:' + slug);
const [protect, dispel, banish] = ids;
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'creature-protection-and-banishment');
  return { database, read, rows, update };
}

test('2014 creature wards distinguish preventing an effect, ending it, and banishing different targets', () => {
  assert.match(stock.get(protect).text, /аберрации любого мировоззрения.*злой гуманоид вне перечисленных типов/);
  assert.match(stock.get(protect).text, /фея уже очаровала цель и этот эффект даёт новый спасбросок, бросай его с преимуществом/);
  assert.match(stock.get(dispel).text, /защитная помеха при атаках пяти перечисленных типов действует только на тебя/);
  assert.match(stock.get(dispel).text, /коснись существа, до которого можешь дотянуться, и прекрати.*очарование, испуг или одержимость/);
  assert.match(stock.get(dispel).text, /рукопашную атаку заклинанием и при попадании потребуй спасбросок Харизмы/);
  assert.match(stock.get(dispel).text, /любой из этих двух возможностей завершает заклинание/);
  assert.match(stock.get(banish).text, /уроженец текущего плана возвращается даже после полной минуты/);
  assert.match(stock.get(banish).text, /ячейка 5-го круга позволяет выбрать две видимые цели в пределах 60 футов/i);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const items = new Map(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => [row.catalogId, row.materials]));
  assert.equal(items.size, 3);
  assert.equal(items.get(protect).consumption.kind, 'consumed');
  assert.equal(items.get(dispel).consumption.kind, 'retained');
  assert.match(items.get(banish).description, /неприятный цели/);
});

test('three cards update together, expose in-app comparisons and restore exact previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(stock.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID house rule stops the three-card update without record changes', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(banish), text: 'Условие мастера об изгнании.' }), banish);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*banishment/);
  assert.deepEqual(rows(), before);
});
