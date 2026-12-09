import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const report = JSON.parse(readFileSync(new URL('../catalog/death-house-spell-evidence-2014.json', import.meta.url), 'utf8'));

test('all twelve named Death House spells open as ordinary 2014 cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });

  assert.equal(report.source.pages, 12);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(report.entries.length, 12);
  assert.equal(new Set(report.entries.map(witness => witness.id)).size, 12);
  const pages = new Map([['scroll', 6], ['wizard-book', 11]]);
  const totals = new Map([[1, 0], [2, 0]]);
  for (const { id, title, level, context, page } of report.entries) {
    assert.equal(page, pages.get(context));
    const { entry } = catalog.lookup(new URLSearchParams({ id }));
    assert.equal(entry.name.en.toLowerCase(), title);
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, report.ruleset);
    assert.equal(entry.spell.level, level);
    assert.ok(entry.text.includes('SRD 5.1 (2014)'), id);
    const params = new URLSearchParams({ kind: 'spell', q: title, level: String(level) });
    const matches = catalog.search(params).entries;
    assert.ok(matches.some(match => match.id === id), id);
    params.set('spellClass', 'wizard');
    const wizardMatches = catalog.search(params).entries;
    assert.equal(wizardMatches.some(match => match.id === id), context === 'wizard-book', id);
    totals.set(level, totals.get(level) + 1);
  }
  assert.deepEqual(totals, new Map([[1, 6], [2, 6]]));
  assert.equal(report.entries.filter(witness => witness.context === 'scroll').length, 3);
  assert.equal(report.entries.filter(witness => witness.context === 'wizard-book').length, 9);
  assert.equal(report.contextOnly.length, 1);
  assert.equal(report.contextOnly[0].page, 12);
  assert.equal(report.contextOnly[0].kind, 'scene-exception');
  assert.equal(Object.hasOwn(report.contextOnly[0], 'id'), false);
});
