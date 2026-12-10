import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createCatalog} from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const record = read('barber-spell-evidence-2014');

test('Barber named spells resolve to Russian 2014 cards with the ordinary rules', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  catalog.importEntries(read('eepc-2014-spell-summaries'), {apply:true});

  assert.match(record.source.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(record.pages.map(({page, spells}) => [page, spells.length]),
    [[3,1],[4,3],[7,3],[8,4],[9,3],[10,1],[11,5],[12,5]]);
  const rows = record.pages.flatMap(({spells}) => spells);
  const unique = new Map(rows.map(({id, level}) => [id, level]));
  assert.equal(unique.size, 21);
  assert.equal([...unique.values()].filter(level => level <= 5).length, 19);
  for (const {id, level} of rows) assert.equal(unique.get(id), level, id);
  for (const [id, level] of unique) {
    const {entry} = catalog.lookup(new URLSearchParams({id}));
    assert.equal(entry.kind, 'spell', id);
    assert.equal(entry.ruleset, record.ruleset, id);
    assert.equal(entry.spell.level, level, id);
    assert.match(entry.source.usage, /^(cc-by-4\.0|original-summary)$/, id);
    assert.match(entry.text, /[А-ЯЁа-яё]/, id);
    const matches = catalog.search(new URLSearchParams({kind:'spell', q:entry.name.ru, level:String(level)})).entries;
    assert.ok(matches.some(match => match.id === id), id);
  }

  const exception = record.sceneException;
  assert.ok(record.pages.find(({page}) => page === exception.page).spells.some(({id}) => id === exception.id));
  const {entry:{spell}} = catalog.lookup(new URLSearchParams({id:exception.id}));
  assert.equal(exception.durationRounds, '1d6');
  assert.equal(exception.concentration, false);
  assert.equal(spell.concentration, true);
  assert.equal(spell.duration, 'До 1 минуты');
  for (const id of ['srd51:2014:spell:lightning-bolt','eepc:2014:spell:ice-knife']) {
    assert.ok(catalog.lookup(new URLSearchParams({id})).entry.spell.components.includes('M'), id);
  }
});
