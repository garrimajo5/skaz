import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const file = new URL('../catalog/history/2026-12-10/item-spell-context-prior.json', import.meta.url);
const before = validateCatalog(JSON.parse(readFileSync(file, 'utf8')));
const prior = new Map(before.map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).map(card => [card.id, card]));
const [rules, staff] = before.map(({ id }) => current.get(id));
const wandId = 'srd51:2014:item:wand-of-fireballs';
const potion = 'srd51:2014:item:potion-of-speed';
const batch = 'item-spell-context';
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const oldBundle = { schemaVersion: 1, entries: bundle.entries.map(card => prior.get(card.id) ?? card) };

test('2014 item casting distinguishes fixed DC, caster DC, no personal slot and granted effects', () => {
  assert.match(rules.text, /не расходует ячейки пользователя/);
  assert.match(rules.text, /наименьший возможный круг заклинания и уровень заклинателя/);
  assert.match(rules.text, /«Посох огня» берёт Сл того, кто его применяет/);
  assert.match(rules.text, /«Огненный шар» из него стоит 3 заряда/);
  assert.match(rules.text, /«Огненная стена» стоит 4 и требует концентрации/);
  assert.match(rules.text, /«Палочка огненных шаров» использует Сл 15/);
  assert.match(rules.text, /каждый дополнительный заряд повышает круг на один/);
  assert.match(rules.text, /«Зелье скорости» сразу даёт эффект «Ускорения» на минуту/);
  assert.match(rules.text, /освобождает от концентрации/);
  assert.deepEqual({ ...staff, links: before[1].links }, before[1]);
});

test('the exact item update exposes the reciprocal links and keeps a stored staff and its charges', () => {
  const temp = mkdtempSync(join(tmpdir(), 'skaz-item-spell-context-'));
  const filename = join(temp, 'test.sqlite');
  const store = openStore(filename);
  const database = new DatabaseSync(filename);
  try {
    store.catalog.importEntries(oldBundle, { apply: true });
    const command = () => ({
      mutationId: randomUUID(), expectedRevision: store.read().revision,
      characterId: store.read().context.characterId, catalogId: staff.id,
    });
    store.addInventory({ ...command(), quantity: 1 });
    store.changeCharges({ ...command(), unit: 0, operation: 'set', amount: 7 });
    const character = store.read();
    const [instance] = store.inventory().entries;
    const history = store.history();
    assert.deepEqual(instance.chargeCounts, [7]);
    const read = createCatalog(database, { visible: isReviewedCatalogEntry });
    for (const card of before) assert.deepEqual(lookup(read, card.id).entry, card);
    const update = mode => updateReviewedSpellClarifications(database, mode, batch);
    assert.deepEqual(new Set(update('--preview').pending), new Set(prior.keys()));
    assert.equal(update('--apply').changed, 2);
    assert.equal(update('--apply').changed, 0);
    const item = lookup(read, staff.id);
    assert.ok(item.related.some(link => link.id === rules.id));
    const guide = lookup(read, rules.id);
    assert.deepEqual(new Set(guide.related.map(link => link.id)),
      new Set(['srd51:2014:mechanic:concentration', staff.id, wandId, potion]));
    assert.deepEqual(store.inventory().entries.map(row => row.chargeCounts), [[7]]);
    assert.deepEqual(store.read(), character);
    assert.deepEqual(store.history(), history);
    assert.equal(update('--rollback').changed, 2);
    assert.equal(update('--rollback').changed, 0);
    for (const card of before) assert.deepEqual(lookup(read, card.id).entry, card);
    assert.deepEqual(store.inventory().entries, [instance]);
  } finally {
    database.close();
    store.close();
    rmSync(temp, { recursive: true, force: true });
  }
});

test('a personal linked wand prevents the rule and staff changes', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  writer.importEntries(oldBundle, { apply: true });
  const personal = { ...lookup(writer, wandId).entry, text: 'Особое правило для этого предмета.' };
  database.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(JSON.stringify(personal), wandId);
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*wand-of-fireballs/);
  for (const card of before) assert.deepEqual(lookup(writer, card.id).entry, card);
  assert.deepEqual(lookup(writer, wandId).entry, personal);
});