import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createCatalog} from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const record = read('gribbits-ii-spell-evidence-2014');

test('Gribbits II named spells open with the standard rules despite adventure variations', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  catalog.importEntries(read('eepc-2014-low-circle-summaries'), {apply:true});
  const lookup = id => catalog.lookup(new URLSearchParams({id})).entry;

  assert.match(record.source.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(record.pages.map(({page, spells}) => [page, spells.length]),
    [[5,1],[6,1],[7,2],[10,3],[11,2],[12,1],[15,1],[16,14]]);
  const rows = record.pages.flatMap(({spells}) => spells);
  const unique = new Map(rows.map(({id, level}) => [id, level]));
  assert.equal(unique.size,21);
  assert.equal([...unique.values()].filter(level => level <= 5).length,20);
  for (const {id, level} of rows) assert.equal(unique.get(id),level,id);

  for (const [id, level] of unique) {
    const entry = lookup(id);
    assert.equal(entry.kind,'spell',id);
    assert.equal(entry.ruleset,record.ruleset,id);
    assert.equal(entry.spell.level,level,id);
    assert.match(entry.source.usage,/^(cc-by-4\.0|original-summary)$/,id);
    assert.match(entry.text,/[А-ЯЁа-яё]/,id);
    const matches = catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matches.some(match => match.id===id),id);
  }

  const [scroll,bolt,ray] = record.sceneDifferences;
  assert.equal(scroll.page,2);
  assert.match(lookup(scroll.id).text,/есть в списке твоего класса/);
  assert.equal(bolt.dc,13);
  assert.match(lookup(bolt.id).text,/Дальнобойная атака заклинанием/);
  assert.equal(ray.printedLevel,1);
  assert.equal(lookup(ray.id).spell.level,2);
  const bonfire = lookup('eepc:2014:spell:create-bonfire').spell;
  assert.equal(bonfire.concentration,true);
  assert.equal(bonfire.range.feet,60);
  assert.match(bonfire.duration,/1 минут/);
});
