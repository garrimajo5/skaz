
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const armorPack = read('legacy-2014-tasha-armor-of-magical-strength.json');
const [armor] = validateCatalog(armorPack);
const alchemistPack = read('legacy-2014-tasha-alchemist-foundation.json');
const batch = 'tasha-alchemist-boldness';
const [before] = validateCatalog(read('history/2026-12-12/' + batch + '-prior.json'));
const after = validateCatalog(alchemistPack).find(card => card.id === before.id);
const search = (store, q) => store.search(new URLSearchParams({ kind: 'mechanic', q }));
const lookup = (store, id) => store.lookup(new URLSearchParams({ id }));
const row = card => card.text.split('\n').find(line => line.startsWith('4 / Смелость.'));

test('Armor of Magical Strength uses the wearer’s Intelligence and all three links are readable', t => {
  assert.match(armor.text, /к доспеху и требует настройки.*6 зарядов/);
  assert.match(armor.text, /носитель делает проверку Силы или спасбросок Силы.*1 заряд.*свой модификатор Интеллекта.*даже если доспех создал другой персонаж/);
  assert.match(armor.text, /носитель должен быть сбит с ног.*реакцией потратить 1 заряд.*рассвет восстанавливается 1к6.*в пределах максимума/);
  assert.match(armor.text, /носителя Интеллект 14.*прибавь \+2.*Интеллект изобретателя равен 18/);
  const state = openStore(':memory:');
  t.after(() => state.close());
  const snapshot = state.read();
  const catalog = state.catalog;
  const preview = catalog.importEntries(armorPack, { withBundledLinks: true });
  assert.equal(preview.applied, false);
  assert.equal(catalog.importEntries(armorPack, { apply: true, withBundledLinks: true }).added, preview.added);
  assert.equal(catalog.importEntries(armorPack, { apply: true, withBundledLinks: true }).added, 0);
  assert.ok(isReviewedCatalogEntry(armor));
  for (const q of Object.values(armor.name)) assert.ok(search(catalog, q).entries.some(entry => entry.id === armor.id));
  const result = lookup(catalog, armor.id);
  assert.deepEqual(result.entry, armor);
  assert.deepEqual(result.related.map(({ id }) => id).sort(), armor.links);
  assert.deepEqual(state.read(), snapshot);
});

test('Boldness keeps one result for every attack roll and saving throw during the minute, with five elixirs intact', () => {
  const prior = row(before);
  const current = row(after);
  assert.notEqual(current, prior);
  assert.match(current, /один раз бросить к4.*1 минуты.*выпавшее число прибавляется к каждому его броску атаки и спасброску/);
  assert.deepEqual(after, { ...before, text: before.text.replace(prior, current), source: after.source });
  assert.equal(after.source.url, before.source.url);
  assert.ok(isReviewedCatalogEntry(before));
  assert.ok(isReviewedCatalogEntry(after));
});

test('the elixir update rejects a manual edit and supports an exact preview, apply, repeat and rollback', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: bundledCatalog().version });
  const oldPack = { ...alchemistPack, entries: alchemistPack.entries.map(card => card.id === before.id ? before : card) };
  writer.importEntries(oldPack, { apply: true, withBundledLinks: true });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const set = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  set.run(JSON.stringify({ ...before, text: before.text + ' Ручная заметка.' }), before.id);
  const changed = rows();
  for (const mode of ['--preview', '--apply']) assert.throws(() => update(mode), /Unreviewed version/);
  assert.deepEqual(rows(), changed);
  set.run(JSON.stringify(before), before.id);
  const original = rows();
  assert.deepEqual(lookup(reader, before.id).entry, before);
  assert.deepEqual(update('--preview').pending, [before.id]);
  assert.deepEqual(rows(), original);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(lookup(reader, after.id).entry, after);
  assert.deepEqual(rows().filter(card => card.id !== after.id), original.filter(card => card.id !== after.id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), original);
});
