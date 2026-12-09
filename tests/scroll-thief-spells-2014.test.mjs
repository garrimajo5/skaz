import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createCatalog } from '../server/catalog.mjs';

const report = JSON.parse(readFileSync(new URL('../catalog/scroll-thief-spell-evidence-2014.json', import.meta.url), 'utf8'));

test('The Scroll Thief named scrolls and service spells resolve to their 2014 cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  assert.equal(report.source.pages, 30);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(report.entries.length, 13);
  assert.equal(new Set(report.entries.map(row => row.id)).size, 13);
  const services = report.entries.filter(row => row.context === 'campaign-service');
  const scrolls = report.entries.filter(row => row.context.endsWith('-scroll'));
  assert.equal(scrolls.length, 4);
  assert.deepEqual(services.map(row => row.priceGp), [10, 20, 40, 40, 90, 90, 210, 450, 1250]);
  assert.ok(services.every(row => row.pages.length === 1 && row.pages[0] === 4));
  for (const { id, title, level } of report.entries) {
    const { entry } = catalog.lookup(new URLSearchParams({ id }));
    assert.equal(entry.name.en.toLowerCase(), title);
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.spell.level, level);
    assert.ok(entry.text.includes('SRD 5.1 (2014)'), id);
    const matches = catalog.search(new URLSearchParams({ kind: 'spell', q: title, level: String(level) })).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  const conflict = report.sourceConflict;
  assert.equal(conflict.page, 25);
  assert.notEqual(conflict.headingSpellId, conflict.bodySpellId);
  assert.equal(scrolls.find(row => row.id === conflict.headingSpellId).context, 'stolen-scroll');
  assert.equal(scrolls.find(row => row.id === conflict.bodySpellId).context, 'treasure-scroll');
  assert.deepEqual(conflict.sceneConfirmationPages, [22, 23]);
  assert.equal(report.campaignRule.catalogRulesChanged, false);
});
