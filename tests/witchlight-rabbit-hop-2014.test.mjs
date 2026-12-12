import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-witchlight-rabbit-hop.json');
const [reference] = validateCatalog(packageFile);
const harengon = validateCatalog(read('legacy-2014-motm-fairy-harengon-tortle.json')).find(({ id }) =>
  id === 'legacy:2014:mechanic:motm-harengon');
const jumpId = 'srd51:2014:spell:jump';

test('Witchlight Sage Advice scopes all four Rabbit Hop clarifications and cites the historical article', () => {
  assert.equal(reference.ruleset, '5e-2014');
  assert.match(reference.source.url, /20240229074356\/https:\/\/dnd\.wizards\.com\/sage-advice\/creature-evolutions$/);
  assert.match(reference.source.version, /04\.10\.2021/);
  assert.match(reference.text, /бонусное действие и применение.*Обычный запас перемещения при этом сохраняется/);
  assert.match(reference.text, /собственная дальность.*длину или высоту обычного прыжка.*меньше максимального/);
  assert.match(reference.text, /«Прыжок» редакции 2014.*втрое.*\+3.*15 футов.*45 футов/);
  assert.match(reference.text, /Условие ненулевой скорости и расход применения сохраняются/);
  assert.ok(isReviewedCatalogEntry(reference));
});

test('one distinct reference opens existing Harengon, Jump and movement rules without changing a game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const selectedFeats = read('legacy-2014-setting-feats.json').entries.filter(({ id }) =>
    id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion: 1, entries: selectedFeats }, { apply: true });
  for (const name of ['eepc-other-ancestries', 'motm-ancestry-versions', 'motm-fairy-harengon-tortle']) {
    store.catalog.importEntries(read('legacy-2014-' + name + '.json'), { apply: true, withBundledLinks: true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const before = store.read();
  const spellBefore = lookup(jumpId).entry;
  assert.equal(store.catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(store.catalog.importEntries(packageFile, { apply: true }).unchanged, 1);
  assert.deepEqual(lookup(reference.id).related.map(({ id }) => id), reference.links);
  assert.deepEqual(lookup(harengon.id).entry, harengon);
  assert.deepEqual(lookup(jumpId).entry, spellBefore);
  assert.match(spellBefore.text, /дальность его прыжков утраивается/);
  for (const q of ['Кроличий прыжок', 'Rabbit Hop']) {
    const results = store.catalog.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'exploration' }));
    assert.ok(results.entries.some(({ id }) => id === reference.id));
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
