import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['thunderwave', 'shatter', 'burning-hands', 'lightning-bolt']
  .map(slug => 'srd51:2014:spell:' + slug);
const [wave, shatter, hands, bolt] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).filter(card => ids.includes(card.id)).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'spell-area-and-object-effects');
  return { database, read, rows, update };
}

test('the 2014 cube and ranged sphere distinguish saves, positioning and objects', () => {
  assert.match(current.get(wave).text, /исходная точка лежит на одной его грани/);
  assert.match(current.get(wave).text, /Незакреплённый предмет отталкивается на 10 футов от тебя без спасброска, если целиком находится в кубе/);
  assert.match(current.get(wave).text, /Грохот.*300 футов/);
  assert.match(current.get(shatter).text, /В радиусе 10 футов существо из неорганического материала, например из камня, кристалла или металла.*с помехой/);
  assert.match(current.get(shatter).text, /немагические предметы.*никто не несёт и не носит/);
});

test('each creature saves in the cone and line, while unattended flammable objects ignite', () => {
  assert.match(current.get(hands).text, /15-футовый конус.*Каждое существо в конусе делает собственный спасбросок/);
  assert.match(current.get(bolt).text, /линии длиной 100 футов и шириной 5 футов/);
  for (const id of [hands, bolt]) assert.match(current.get(id).text, /горючие предметы, которые никто не носит и не несёт/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Set(spellMaterialReferences([...current.values()]).map(reference => reference.catalogId));
  assert.deepEqual(materials, new Set([shatter, bolt]));
});
test('four exact cards update together, expose in-app links and restore the previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(current.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('an unrelated same-ID variant prevents partial changes to the area pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(bolt), text: 'Условие мастера о линии.' }), bolt);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*lightning-bolt/);
  assert.deepEqual(rows(), before);
});
