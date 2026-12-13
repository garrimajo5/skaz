import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const get = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const search = (catalog, { name, kind }) => catalog.search(new URLSearchParams({ q: name.en, kind }));
const bundles = ['legacy-2014-spelljammer-weightlessness.json', 'legacy-2014-planar-and-astral-travel.json'];
const routes = new Map([
  ['legacy:2014:mechanic:spelljammer-wildspace-gravity', 'legacy:2014:mechanic:spelljammer-weightless-melee'],
  ['legacy:2014:mechanic:spelljammer-wildspace-air', 'legacy:2014:mechanic:spelljammer-astral-sea-travel'],
  ['srd51:2014:spell:astral-projection', 'legacy:2014:mechanic:planar-travel-methods']
]);

test('discovery hints require an installed, visible and unmodified linked reference', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const spells = [
    read('legacy-2014-second-circle-summaries.json').entries[0],
    read('legacy-2014-fifth-circle-summaries.json').entries[0]
  ];
  catalog.importEntries({ schemaVersion: 1, entries: spells }, { apply: true });
  for (const file of [
    'srd51-ordinary-weapons.json',
    'srd51-weapon-combat-rules.json',
    'srd51-attack-rules.json',
    'srd51-combat-space.json',
    'legacy-2014-spelljammer-action-speed-errata.json',
    'legacy-2014-spelljammer-wildspace.json'
  ]) catalog.importEntries(read(file), { apply: true, withBundledLinks: true });

  const previous = [...routes.keys()].map(id => get(catalog, id));
  const select = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
  const bytesBefore = previous.map(({ entry }) => select.get(entry.id).entry_json);
  for (const { entry } of previous) assert.equal(search(catalog, entry).relatedHints, undefined);
  for (const file of bundles) catalog.importEntries(read(file), { apply: true, withBundledLinks: true });
  const references = new Map(bundles.flatMap(file => validateCatalog(read(file))).map(entry => [entry.id, entry]));
  const hidden = createCatalog(db, { visible: ({ id }) => !references.has(id) });
  const replace = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  const write = entry => replace.run(JSON.stringify(entry), entry.id);
  assert.deepEqual(previous.map(({ entry }) => select.get(entry.id).entry_json), bytesBefore);

  for (const { entry, related } of previous) {
    const id = routes.get(entry.id);
    const target = references.get(id);
    const added = get(catalog, entry.id);
    assert.deepEqual(added.entry, entry);
    assert.deepEqual(added.related.map(item => item.id), [...related.map(item => item.id), id]);
    assert.deepEqual(search(catalog, entry).relatedHints, [entry.id]);
    assert.deepEqual(get(hidden, entry.id).related, related);
    assert.equal(search(hidden, entry).relatedHints, undefined);

    write({ ...target, text: 'Изменённая личная справка с тем же ID.' });
    assert.deepEqual(get(catalog, entry.id).related, related);
    assert.equal(search(catalog, entry).relatedHints, undefined);
    write(target);
    write({ ...entry, text: 'Изменённая личная карточка с тем же ID.' });
    assert.deepEqual(get(catalog, entry.id).related, related);
    assert.equal(search(catalog, entry).relatedHints, undefined);
    write(entry);
  }
});
