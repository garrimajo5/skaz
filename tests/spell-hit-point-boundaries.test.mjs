import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { hitPointSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const [polymorph, disintegrate] = hitPointSpellIds;
const deathWard = 'srd51:2014:spell:death-ward';
const snapshot = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/spell-hit-point-boundaries-prior.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(snapshot).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'sage-advice-hit-point-boundaries');
  return { database, read, rows, update };
}

test('the 2014 rules distinguish the last hit of a form from final zero hit points', () => {
  const form = stock.get(polymorph);
  const beam = stock.get(disintegrate);
  assert.match(form.text, /К оставшемуся урону после возвращения применяется сопротивление обычной формы/);
  assert.match(form.text, /хиты сравнивают с нулём после возврата и учёта этого урона/);
  assert.match(beam.text, /Если после учёта этого урона у цели остаётся 0 хитов/);
  assert.match(beam.text, /10d6\+40 силового урона, при успехе урона нет/);
  assert.match(beam.text, /сначала верни обычную форму и учти оставшийся урон.*1 хитом.*Непоколебимой стойкости/);
  assert.match(beam.text, /«Защита от смерти» тоже может оставить 1 хит, если срабатывает её защита от урона/);
  assert.doesNotMatch(beam.text, /этот урон снижает хиты до 0/);
  assert.ok(form.text.includes('может продолжать концентрацию'));
  assert.ok(beam.links.includes('srd51:2014:spell:wall-of-force'));
  for (const id of hitPointSpellIds) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  assert.deepEqual(spellMaterialReferences([form, beam]).map(item => item.materials.description), ['Кокон гусеницы.', 'Магнитный камень и щепотка пыли.']);
});

test('both cards update together and reverse to the exact previous publication', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(hitPointSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.ok(read(polymorph).related.some(card => card.id === disintegrate));
  assert.ok(read(disintegrate).related.some(card => card.id === deathWard));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID personal replacement stops both shared changes', t => {
  const { database, rows, update } = fixture(t);
  const personal = { ...previous.get(polymorph), text: 'Условие мастера о хитах.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(personal), polymorph);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*polymorph/);
  assert.deepEqual(rows(), before);
});
