import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const spell = slug => 'srd51:2014:spell:' + slug;
const combining = 'legacy:2014:mechanic:combining-magical-effects';
const shield = 'srd51:2014:mechanic:temporary-hit-points';
const ruleLinks = new Map([[spell('aid'), combining], [spell('heroes-feast'), combining], [spell('false-life'), shield]]);
const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const [combiningRule] = validateCatalog(read('legacy-2014-combining-magical-effects.json'));
const shieldRule = validateCatalog(read('srd51-damage-and-hits-rules.json')).find(entry => entry.id === shield);

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const catalog = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return {
    writer, catalog,
    lookup: (id, view = catalog) => view.lookup(new URLSearchParams({ id })),
    search: (entry, view = catalog) => view.search(new URLSearchParams({ q: entry.name.en, kind: entry.kind })),
    rows: () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all(),
    replace: entry => database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
      .run(JSON.stringify(entry), entry.id),
  };
}

test('published hit point spells expose the installed reference in search and detail without writing cards', t => {
  const { writer, lookup, search, rows } = fixture(t);
  const source = new Map(validateCatalog(bundledCatalog().bundle).filter(entry => ruleLinks.has(entry.id))
    .map(entry => [entry.id, entry]));
  for (const id of ruleLinks.keys()) {
    const entry = source.get(id);
    assert.deepEqual(lookup(id).entry, entry);
    assert.ok(!search(entry).relatedHints?.includes(id));
  }
  writer.importEntries({ schemaVersion: 1, entries: [combiningRule, shieldRule] }, { apply: true, withBundledLinks: true });
  const published = rows();
  for (const [id, reference] of ruleLinks) {
    const entry = source.get(id);
    const result = lookup(id);
    assert.deepEqual(result.entry, entry);
    assert.deepEqual(result.related.map(item => item.id), [...entry.links, reference]);
    assert.ok(search(entry).relatedHints.includes(id));
    assert.equal(lookup(reference).entry.kind, 'mechanic');
  }
  assert.deepEqual(rows(), published);
});

test('custom versions of either card never gain the reviewed reference', t => {
  const { writer, lookup, search, replace } = fixture(t);
  writer.importEntries({ schemaVersion: 1, entries: [combiningRule] }, { apply: true });
  const id = spell('aid');
  const canonical = lookup(id).entry;
  const privateSpell = { ...canonical, text: 'Уточнение мастера для этой игры.' };
  replace(privateSpell);
  assert.deepEqual(lookup(id, writer).entry, privateSpell);
  assert.ok(!lookup(id, writer).related.some(entry => entry.id === combining));
  assert.ok(!search(privateSpell, writer).relatedHints?.includes(id));

  replace(canonical);
  replace({ ...combiningRule, text: 'Личное правило совмещения.' });
  for (const view of [writer, undefined]) {
    assert.ok(!lookup(id, view).related.some(entry => entry.id === combining));
    assert.ok(!search(canonical, view).relatedHints?.includes(id));
  }
});
