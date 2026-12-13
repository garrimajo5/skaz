import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const report = read('spelljammer-bral-source-boundary-2014.json');

test('Bral keeps twelve headings under eleven published locations and retains the duplicate locator', () => {
  const { chapterUrl, chapterRoute, ...snapshot } = report.source;
  assert.deepEqual(snapshot, read('spelljammer-source-units-2014.json').sources.aag);
  assert.equal(chapterUrl, 'https://www.dndbeyond.com/sources/sais/aag/the-rock-of-bral');
  assert.equal(chapterRoute, 'publisher-store-redirect');
  assert.deepEqual(report.sections.map(row => row.number), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.equal(new Set(report.sections.map(row => row.url)).size, 11);
  assert.ok(report.sections.every(row => row.url.startsWith(chapterUrl + '#')));
  const repeated = report.sections.filter(row => row.url === report.locatorCollision.url);
  assert.deepEqual(repeated.map(row => row.label), ['Underbarons', 'High City']);
  assert.deepEqual(repeated.map(row => row.number), report.locatorCollision.observedSectionNumbers);
  assert.equal(report.canonicalUnitsProposed, 0);
});

test('the chapter, the editorial preview and the separate Tables entry have independent coverage', () => {
  const byName = new Map(report.sections.map(row => [row.label, row]));
  assert.equal(byName.get('High City').previewSection, 'High City');
  assert.match(byName.get('Life on the Rock').verifiedScope, /платная защита местного бизнеса криминальными организациями/);
  assert.equal(byName.get('Underbarons').coverage, 'heading-observed');
  assert.equal(byName.get('Who’s Who').coverage, 'heading-observed');
  assert.equal(byName.get('Sidebar: Historic Enclaves').verifiedScope, 'Гиффтаун как один пример квартала.');
  const previews = report.sections.filter(row => row.coverage === 'partial-public-preview');
  assert.equal(previews.length, report.observed.partialPreviewRows);
  assert.equal(report.sections.length - previews.length, report.observed.headingRows);
  assert.deepEqual(report.observed, { contentsRows: 12, uniqueSectionUrls: 11, partialPreviewRows: 10, headingRows: 2 });
  assert.match(report.preview.url, /dndbeyond\.com\/posts\/1302-/);
  assert.match(report.preview.sha256, /^[a-f0-9]{64}$/);
  assert.ok(report.preview.bytes > 0);
  assert.deepEqual(report.preview.backstoryTable, { rows: 6, scope: 'editorial-homebrew-excluded' });
  assert.equal(report.chapterBody, 'not-verified');
  assert.deepEqual(report.additionalTables, {
    url: 'https://www.dndbeyond.com/sources/sais/aag/additional-spelljammer-tables',
    route: 'publisher-store-redirect', body: 'not-verified', partOfChapter: false
  });
});
