import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-wizard-spellbook-preparation.json');
const [wizard] = validateCatalog(pack);

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(read('legacy-2014-spell-targeting-and-areas.json'), { apply: true });
  writer.importEntries(read('legacy-2014-spell-range-duration-slots.json'), { apply: true });
  return { writer, reader };
}

test('wizard spellbook rules keep choices, preparation, multiclass slots and rituals distinct', () => {
  assert.match(wizard.text, /в книге шесть выбранных заклинаний волшебника 1-го круга/);
  assert.match(wizard.text, /Заговоры изучаются отдельно/);
  assert.match(wizard.text, /При каждом повышении уровня волшебника можно бесплатно внести ещё два/);
  assert.match(wizard.text, /уровню волшебника плюс модификатор Интеллекта, минимум одно/);
  assert.match(wizard.text, /доступный для подготовки, определяй по уровню волшебника/);
  assert.match(wizard.text, /Расход ячейки при накладывании не снимает подготовку/);
  assert.match(wizard.text, /записано в книге, даже без подготовки/);
  assert.match(wizard.text, /Согласованные с мастером исключения можно учесть вручную/);
});

test('the checked wizard entry installs exactly and resolves in-app rules in both languages', t => {
  const { writer, reader } = fixture(t);
  const size = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 1);
  assert.equal(writer.coverage().total, size);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 1);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 1);
  assert.equal(writer.coverage().total, size + 1);
  for (const q of [wizard.name.ru, wizard.name.en]) {
    const { entries } = reader.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'spellcasting' }));
    assert.deepEqual(entries.map(entry => entry.id), [wizard.id]);
  }
  const { entry, related } = reader.lookup(new URLSearchParams({ id: wizard.id }));
  assert.deepEqual(entry, wizard);
  assert.deepEqual(related.map(card => card.id).sort(), wizard.links);
});

test('same-ID personal spellbook rules stay out of public search and survive a rejected import', t => {
  const { writer, reader } = fixture(t);
  const custom = { ...wizard, text: 'У этого волшебника иной способ подготовки.' };
  const id = new URLSearchParams({ id: wizard.id });
  writer.importEntries({ schemaVersion: 1, entries: [custom] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(writer.lookup(id).entry, custom);
  assert.throws(() => reader.lookup(id), { status: 404 });
  assert.equal(reader.search(new URLSearchParams({ q: wizard.name.ru })).total, 0);
});