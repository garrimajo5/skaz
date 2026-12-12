import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-monster-spellcasting-action.json');
const [reference] = validateCatalog(packageFile);

test('the 2021 clarification separates the Spellcasting action from SRD slot-based traits', () => {
  assert.equal(reference.ruleset, '5e-2014');
  assert.match(reference.source.url, /20240229074356\/https:\/\/dnd\.wizards\.com\/sage-advice\/creature-evolutions$/);
  assert.match(reference.source.version, /04\.10\.2021/);
  assert.match(reference.text, /Мага из SRD 5\.1.*ячейки по кругам/);
  assert.match(reference.text, /одно действие.*число применений в день.*Ячейки для этого действия не расходуются/);
  assert.match(reference.text, /«Туманный шаг» как бонусное действие и «Щит» как реакцию.*от одной минуты/);
  assert.match(reference.text, /«Контрзаклинание».*указывает ли статблок на накладывание заклинания/);
  assert.ok(isReviewedCatalogEntry(reference));
});

test('one distinct bilingual reference opens existing 2014 cards without changing a game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const before = store.read();
  const overviewId = 'srd51:2014:mechanic:spellcasting-overview';
  const stockLinks = reference.links.filter(id => id !== overviewId);
  const relatedBefore = stockLinks.map(lookup);
  const installation = store.catalog.importEntries(packageFile, { apply: true, withBundledLinks: true });
  assert.ok(installation.bundledLinks.includes(overviewId));
  assert.equal(store.catalog.importEntries(packageFile, { apply: true }).unchanged, 1);
  assert.deepEqual(lookup(reference.id).related.map(({ id }) => id), reference.links);
  assert.deepEqual(stockLinks.map(lookup), relatedBefore);
  assert.ok(isReviewedCatalogEntry(lookup(overviewId).entry));
  assert.match(lookup('srd51:2014:monster:mage').entry.text, /4 ячейки/);
  for (const q of ['Заклинания в статблоках', 'Monster Spellcasting']) {
    const params = new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'spellcasting' });
    assert.ok(store.catalog.search(params).entries.some(({ id }) => id === reference.id));
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
