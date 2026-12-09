import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['light', 'darkness', 'daylight', 'dancing-lights', 'continual-flame']
  .map(slug => 'srd51:2014:spell:' + slug);
const [light, darkness, daylight, dancingLights, continualFlame] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const beforeLatest = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/srd51-level-two-before-continual-flame.json', import.meta.url), 'utf8'));
const [reviewedFlame] = validateCatalog({...beforeLatest, entries: beforeLatest.entries.filter(card => card.id === continualFlame)});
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'lighting-and-magical-darkness');
  return { database, read, rows, update };
}

test('light and darkness cards distinguish covering a source from dispelling the spell', () => {
  assert.match(current.get(light).text, /спасброском Ловкости.*чехлом и вернётся/);
  assert.match(current.get(darkness).text, /пересечении со «Светом» рассеивается сам заговор/);
  assert.match(current.get(darkness).text, /выше 2-го круга у заклинателя «Тьмы» не поднимает предел/);
  assert.match(current.get(daylight).text, /выше 3-го круга у заклинателя «Дневного света» не поднимает предел/);
  assert.match(current.get(daylight).text, /рассеивает всё это заклинание/);
  assert.match(current.get(daylight).text, /свет не объявлен солнечным/);
  for (const id of [darkness, daylight]) assert.match(current.get(id).text, /никто не носит и не несёт/);
});

test('scattered lights and continual flame keep movement, fuel and material conditions', () => {
  assert.match(current.get(dancingLights).text, /в пределах 20 футов хотя бы от одного другого огня/);
  assert.match(current.get(dancingLights).text, /дальше 120 футов от тебя, он погаснет/);
  assert.match(current.get(continualFlame).text, /Под непрозрачной крышкой свет скрыт.*действовать до рассеивания/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 4);
  assert.match(materials.get(continualFlame).description, /рубиновой пыли|рубиновая пыль/i);
  assert.equal(materials.get(continualFlame).consumption.kind, 'consumed');
  assert.match(materials.get(darkness).description, /летучей мыши/i);
});

test('five exact cards update together, expose in-app links and restore the previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) {
    const expected = id === continualFlame ? reviewedFlame : current.get(id);
    assert.deepEqual(read(id).entry, expected);
    assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(expected.links));
  }
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('an unrelated same-ID variant prevents partial changes to the light and darkness pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(darkness), text: 'Условие мастера о свете.' }), darkness);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*darkness/);
  assert.deepEqual(rows(), before);
});
