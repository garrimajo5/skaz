import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const evidence = read('six-faces-spell-evidence-2014');

test('Six Faces of Death references resolve to the standard 2014 playable spells', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(read('phb-2014-spell-summaries-2-5'), { apply: true });
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const byPage = new Map(evidence.pages.map(row => [row.page, row.spells]));
  assert.equal(byPage.size, evidence.pages.length);
  assert.match(evidence.source.sha256, /^[a-f0-9]{64}$/);
  const levels = new Map();
  for (const { page, spells } of evidence.pages) {
    assert.ok(Number.isInteger(page) && page >= 1 && page <= evidence.source.pages);
    assert.equal(new Set(spells.map(row => row.id)).size, spells.length);
    for (const { id, level } of spells) {
      if (levels.has(id)) assert.equal(level, levels.get(id));
      levels.set(id, level);
    }
  }
  assert.deepEqual(evidence.totals, {
    occurrences: evidence.pages.flatMap(({ spells }) => spells).length,
    uniqueSpells: levels.size,
    throughFifth: [...levels.values()].filter(level => level <= 5).length,
  });
  assert.equal(levels.size, 33);
  for (const [id,level] of levels) {
    const { entry } = reader.lookup(new URLSearchParams({ id }));
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.spell.level, level, id);
    assert.match(entry.text, /[А-ЯЁа-яё]/);
    assert.ok(reader.search(new URLSearchParams({ kind: 'spell', q: entry.name.ru, level: String(level) }))
      .entries.some(card => card.id === id));
  }

  for (const { page, ids } of evidence.localRules) {
    assert.ok(ids.every(id => byPage.get(page).some(reference => reference.id === id)));
  }
  const time = slug => reader.lookup(new URLSearchParams({ id:'srd51:2014:spell:'+slug })).entry.spell.castingTime;
  assert.equal(time('creation'), '1 минута');
  assert.equal(time('illusory-script'), '1 минута');
});
