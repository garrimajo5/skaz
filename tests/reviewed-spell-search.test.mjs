import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {createCatalog} from '../server/catalog.mjs';

test('a reviewed alternate search finds the installed card only in the matching category and circle', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  const id = 'srd51:2014:spell:knock';
  const {bundle} = bundledCatalog();
  const search = (q, kind, level) => catalog.search(new URLSearchParams({
    q, ...(kind ? {kind} : {}), ...(level ? {level} : {}),
  })).entries.map(entry => entry.id);

  assert.deepEqual(search('Открывание', 'spell', '2'), []);
  catalog.importEntries(bundle, {apply: true});
  assert.deepEqual(search('Открывание', 'spell', '2'), [id]);
  assert.equal(search('открывание')[0], id);
  assert.deepEqual(search('Открывание', 'spell', '1'), []);
  assert.deepEqual(search('Открывание', 'mechanic'), []);
});

test('an edited same-ID spell keeps its own name search and gains no reviewed alias', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  const id = 'srd51:2014:spell:knock';
  const {bundle} = bundledCatalog();
  const original = bundle.entries.find(entry => entry.id === id);
  const personal = {...original, text: original.text + '\nУточнение мастера.'};
  catalog.importEntries({...bundle, entries: bundle.entries.map(entry => entry.id === id ? personal : entry)}, {apply: true});
  assert.equal(catalog.search(new URLSearchParams({q: 'Открывание', kind: 'spell'})).entries.length, 0);
  assert.deepEqual(catalog.search(new URLSearchParams({q: original.name.ru, kind: 'spell'})).entries.map(entry => entry.id), [id]);
});
