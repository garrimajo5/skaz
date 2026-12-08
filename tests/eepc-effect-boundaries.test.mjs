import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prior = validateCatalog(read('history/2026-12-08/eepc-effect-boundaries-prior.json'));
const pack = read('eepc-2014-spell-summaries.json');
const ids = prior.map(card => card.id);
const current = validateCatalog(pack).filter(card => ids.includes(card.id));
const [catapult, knife, storm] = current;
const batch = 'eepc-effect-boundaries';

test('the 2014 cards distinguish their target origins, triggers and damage', () => {
  assert.equal(catapult.spell.range.feet, 60);
  assert.match(catapult.text, /60 фт от тебя.*90 фт от точки старта/);
  assert.match(catapult.text, /Успех позволяет предмету продолжить полёт, провал останавливает его на цели/);
  assert.match(catapult.text, /1–10 фунтов.*обе стороны получают по 4к8/);
  assert.equal(knife.source.url, 'https://www.dndbeyond.com/spells/2384-ice-knife');
  assert.match(knife.source.version, /Legacy/);
  assert.match(knife.text, /при попадании, и при промахе/);
  assert.match(knife.text, /сама цель и каждое существо в пределах 5 фт от неё/);
  assert.match(knife.text, /при успехе урона холодом нет/);
  assert.match(knife.text, /Колющий урон остаётся 1к10/);
  assert.match(storm.text, /150 фт от себя/);
  assert.match(storm.text, /в конце их хода внутри/);
  assert.match(storm.text, /спасброска за проход нет/);
  assert.match(storm.text, /60 фт от центра сферы/);
  assert.match(storm.text, /3к6 дробящего и 5к6 электрического/);
  for (const old of prior) {
    const card = current.find(entry => entry.id === old.id);
    assert.deepEqual({ ...card, text: old.text, source: old.source }, old);
    assert.equal(card.source.title, old.source.title);
    assert.equal(card.source.usage, old.source.usage);
    if (card.id !== knife.id) assert.equal(card.source.url, old.source.url);
    assert.ok(isReviewedCatalogEntry(old), old.id);
    assert.ok(isReviewedCatalogEntry(card), card.id);
  }
  assert.match(spellMaterialReferences([knife])[0].materials.description, /капля воды или кусочек льда/i);
});

function installedCatalog(t, entries = prior) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const rest = pack.entries.filter(card => !ids.includes(card.id));
  catalog.importEntries({ schemaVersion: 1, entries: [...rest, ...entries] }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  return { catalog, rows, update };
}

test('the isolated EEPC install accepts the reviewed changes and exactly restores prior rows', t => {
  const { catalog, rows, update } = installedCatalog(t);
  const initial = rows();
  const iceKnifeWithDamage = damageType => catalog.search(new URLSearchParams({ kind: 'spell', q: 'Ice Knife', damageType })).entries;
  const assertIceKnifeDamage = () => {
    for (const type of ['cold', 'piercing']) assert.deepEqual(iceKnifeWithDamage(type).map(card => card.id), [knife.id]);
  };
  assertIceKnifeDamage();
  assert.ok(bundledCatalog().bundle.entries.every(card => !ids.includes(card.id)));
  assert.deepEqual(update('--preview').pending, ids);
  assert.deepEqual(rows(), initial);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  assertIceKnifeDamage();
  for (const card of current) assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assertIceKnifeDamage();
  assert.deepEqual(rows(), initial);
});

test('one local same-ID edit prevents the entire EEPC batch from changing', t => {
  const overrides = prior.map(card => card.id === storm.id ? { ...card, text: 'Личное правило мастера.' } : card);
  const { rows, update } = installedCatalog(t, overrides);
  const initial = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*storm-sphere/);
  assert.deepEqual(rows(), initial);
});
