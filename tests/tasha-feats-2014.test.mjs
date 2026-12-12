import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageData = read('legacy-2014-tasha-feats.json');

test('all fifteen Tasha feats are distinct, reviewed and searchable together with the PHB feats', t => {
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('117'));
  const ids = discovered.map(row => 'legacy:2014:mechanic:feat-' + row.url.split('/').at(-2).replace(/^\d+-/, '')).sort();
  const cards = validateCatalog(packageData);
  assert.equal(cards.length, 15);
  assert.deepEqual(cards.map(card => card.id).sort(), ids);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['legacy-2014-phb-feats-first.json','legacy-2014-phb-feats-remaining.json']) {
    writer.importEntries(read(name), { apply: true, withBundledLinks: true });
  }
  assert.equal(writer.importEntries(packageData, { apply:true }).added, 15);
  assert.equal(writer.importEntries(packageData, { apply:true }).unchanged, 15);
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total,57);
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.title, 'Tasha’s Cauldron of Everything');
    assert.equal(isReviewedCatalogEntry(card),true);
    for(const q of [card.name.ru,card.name.en]){
      assert.ok(reader.search(query(q)).entries.some(row=>row.id===card.id));
    }
  }
  const eldritch = cards.find(card => card.id.endsWith('-eldritch-adept'));
  assert.match(eldritch.source.url, /\bsae\b/);
  assert.match(eldritch.text, /При выборе черты.*Интеллект, Мудрость или Харизма/);
  assert.match(eldritch.text, /только колдуну/);
  assert.match(cards.find(card => card.id.endsWith('-poisoner')).text, /СЛ 14[\s\S]*2к8/);
});
