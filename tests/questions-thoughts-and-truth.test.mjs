import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['detect-thoughts', 'zone-of-truth', 'speak-with-dead', 'speak-with-animals', 'speak-with-plants']
  .map(slug => 'srd51:2014:spell:' + slug);
const [thoughts, truth, dead, animals, plants] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'questions-thoughts-and-truth');
  return { database, read, rows, update };
}

test('2014 information spells distinguish detection, surface thoughts, probing and voluntary speech', () => {
  assert.match(current.get(thoughts).text, /цель делает спасбросок Мудрости и узнаёт о попытке даже при успехе/);
  assert.match(current.get(thoughts).text, /состязание проверок Интеллекта.*внимание остаётся на ней/);
  assert.match(current.get(thoughts).text, /без прямой видимости.*в пределах 30 футов/);
  assert.match(current.get(truth).text, /не может намеренно произнести ложь.*может промолчать или дать уклончивый правдивый ответ/);
  assert.match(current.get(dead).text, /до пяти вопросов.*знаниями трупа при жизни/);
  assert.match(current.get(dead).text, /не обязан говорить правду.*распознаёт в тебе врага/);
});

test('2014 beast and plant communication keeps its limits, components and source links', () => {
  assert.match(current.get(animals).text, /зверь знает только то, что способен воспринять и понять/);
  assert.match(current.get(animals).text, /Просьба об услуге остаётся просьбой/);
  assert.match(current.get(plants).text, /о событиях в области заклинания за последний день.*созданные «Опутыванием» растения отпустить цель/);
  assert.match(current.get(plants).text, /типа «Растение» само по себе не даёт контроля/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(thoughts).description, /медная монета/i);
  assert.match(materials.get(dead).description, /благовони/i);
});

test('five exact cards update together, expose in-app links and restore the previous rows', t => {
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

test('an unrelated same-ID variant prevents partial changes to the information pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(thoughts), text: 'Условие мастера о мыслях.' }), thoughts);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*detect-thoughts/);
  assert.deepEqual(rows(), before);
});
