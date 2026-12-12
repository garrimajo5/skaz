import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const ray = read('phb-2014-low-circle-summaries.json').entries.find(card => card.id === 'phb:2014:spell:ray-of-sickness');
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const alchemist = read('legacy-2014-tasha-alchemist-foundation.json').entries.find(card => card.id === prefix + 'alchemist-spell-table');
const artillerist = read('legacy-2014-tasha-artificer-start-and-progression.json').entries.find(card => card.id === prefix + 'artillerist-spell-table');
const search = (store, params) => store.catalog.search(new URLSearchParams({ kind: 'spell', ...params }));
function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  return store;
}

test('Artificer specialty filters list the exact reviewed Alchemist and Artillerist memberships', t => {
  const store = fixture(t);
  store.catalog.importEntries({ schemaVersion: 1, entries: [ray] }, { apply: true });
  const state = store.read();
  assert.deepEqual(store.catalog.coverage().filters.spellSubclasses.filter(option => option.classId === 'artificer'), [
    { id: 'artificer-alchemist', classId: 'artificer', name: 'Алхимик' },
    { id: 'artificer-artillerist', classId: 'artificer', name: 'Артиллерист' },
    { id: 'artificer-battle-smith', classId: 'artificer', name: 'Боевой кузнец' },
    { id: 'artificer-armorer', classId: 'artificer', name: 'Бронник' },
  ]);
  for (const [spellSubclass, table] of [
    ['artificer-alchemist', alchemist], ['artificer-artillerist', artillerist],
  ]) {
    const ids = table.links.filter(id => id.includes(':spell:')).sort();
    assert.equal(ids.length, 10);
    for (const spellClass of ['artificer', undefined]) {
      const result = search(store, { spellSubclass, ...(spellClass ? { spellClass } : {}) });
      assert.deepEqual(result.entries.map(card => card.id).sort(), ids);
    }
  }
  assert.deepEqual(search(store, { spellClass: 'artificer', spellSubclass: 'artificer-alchemist', level: '1' }).entries
    .map(card => card.id).sort(), [ray.id, 'srd51:2014:spell:healing-word']);
  assert.throws(() => search(store, { spellClass: 'wizard', spellSubclass: 'artificer-alchemist' }), { status: 400 });
  assert.deepEqual(store.read(), state);
});

test('the Alchemist filter omits a same-ID unreviewed replacement of the 2014 Ray of Sickness', t => {
  const store = fixture(t);
  const own = { ...ray, text: ray.text + ' Ручная заметка.' };
  store.catalog.importEntries({ schemaVersion: 1, entries: [own] }, { apply: true });
  const options = { q: own.name.en, spellClass: 'artificer', spellSubclass: 'artificer-alchemist' };
  assert.ok(search(store, { q: own.name.en }).entries.some(row => row.id === ray.id));
  assert.equal(search(store, options).total, 0);
  assert.equal(search(store, { spellClass: 'artificer', spellSubclass: 'artificer-alchemist' }).total, 9);
});
