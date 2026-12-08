import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['disguise-self', 'seeming', 'silent-image'].map(slug => 'srd51:2014:spell:' + slug);
const [self, group, image] = ids;
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'disguises-and-silent-image');
  return { database, catalog, read, rows, update };
}

test('2014 illusion cards distinguish self, group, and a starting point within range', () => {
  assert.match(stock.get(self).text, /если иллюзия показывает шляпу, которой нет, рука пройдёт сквозь неё/);
  assert.match(stock.get(group).text, /В пределах 30 футов выбери любое число видимых существ/);
  assert.match(stock.get(group).text, /Каждая несогласная цель может сделать собственный спасбросок Харизмы/);
  assert.match(stock.get(group).text, /8 часов без концентрации.*снята заклинателем действием/);
  assert.match(stock.get(image).text, /в выбранной точке в пределах 60 футов.*/);
  assert.doesNotMatch(stock.get(image).text, /в видимой тебе точке/);
  assert.match(stock.get(image).text, /Распознавший образ видит сквозь него/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [material] = spellMaterialReferences(ids.map(id => stock.get(id)));
  assert.equal(material.catalogId, image);
  assert.match(material.materials.description, /овечьей шерсти/i);
  assert.equal(material.materials.consumption.kind, 'retained');
});

test('both same-name cards and the reviewed alternate name resolve to the right circles', t => {
  const { catalog, update } = fixture(t);
  assert.equal(update('--apply').changed, ids.length);
  const query = q => catalog.search(new URLSearchParams({ q, kind: 'spell' })).entries;
  const matches = query('Маскировка');
  assert.deepEqual(matches.map(card=>[card.id,card.spell.level]), [[self,1],[group,5]]);
  assert.equal(query('Притворство')[0].id, group);
});

test('three cards update together, expose in-app comparisons and restore exact previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(stock.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID house rule stops the three-card update without record changes', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(image), text: 'Условие мастера об иллюзии.' }), image);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*silent-image/);
  assert.deepEqual(rows(), before);
});
