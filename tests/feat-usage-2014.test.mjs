import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { advancementFeatOptions } from '../server/class-feats.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prior = read('history/2026-12-13/feat-usage-prior.json');
const grapplerId = 'legacy:2014:mechanic:feat-grappler';
const initiateId = 'legacy:2014:mechanic:feat-magic-initiate';
const current = validateCatalog({
  schemaVersion: 1,
  entries: [
    read('legacy-2014-phb-feats-first.json').entries.find(({ id }) => id === grapplerId),
    read('legacy-2014-phb-feats-remaining.json').entries.find(({ id }) => id === initiateId),
  ],
});

test('both 2014 feat cards explain the checked rule and link to playable examples', () => {
  const [grappler, initiate] = current;
  assert.match(grappler.source.version, /SRD 5\.1, с\. 75/);
  assert.match(grappler.text, /Сила падает ниже 13.*временно недоступны.*снова достигает 13.*возвращаются.*остаётся в листе/);
  assert.match(grappler.text, /предупреждает.*Согласование с мастером можно отметить отдельно/);
  assert.match(initiate.source.url, /SA-Compendium\.pdf#page=9$/);
  assert.match(initiate.source.version, /v2\.7/);
  assert.match(initiate.text, /волшебник.*выбрать волшебника.*«Щит»/);
  assert.match(initiate.text, /Однократное применение через черту.*без записи в книгу и без подготовки/);
  assert.match(initiate.text, /ячейками волшебника.*внести в книгу и затем подготовить/);
  assert.match(initiate.text, /жреца.*ячейки волшебника сами по себе не позволяют/);
  assert.ok([...current, ...validateCatalog(prior)].every(isReviewedCatalogEntry));
});

test('the two upgraded IDs stay selectable, preserve warnings, and roll back together', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(read('legacy-2014-wizard-spellbook-preparation.json'), { apply: true, withBundledLinks: true });
  writer.importEntries(prior, { apply: true, withBundledLinks: true });
  const detail = id => reader.lookup(new URLSearchParams({ id }));
  const update = mode => updateReviewedSpellClarifications(db, mode, 'feat-usage');
  const ids = current.map(({ id }) => id);
  const previous = validateCatalog(prior);
  assert.deepEqual(update('--preview').pending, ids);
  assert.deepEqual(ids.map(id => detail(id).entry), previous);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(ids.map(id => detail(id).entry), current);
  assert.deepEqual(detail(initiateId).related.map(({ id }) => id), current[1].links);
  const find = name => reader.search(new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q: name })).entries;
  for (const card of current) {
    for (const name of Object.values(card.name)) assert.ok(find(name).some(({ id }) => id === card.id));
  }
  const abilities = { str: 10, dex: 13, con: 12, int: 10, wis: 13, cha: 10 };
  const options = advancementFeatOptions({ characterStats: { abilities } }, id => detail(id).entry);
  assert.deepEqual(options.map(({ id }) => id).sort(), [...ids].sort());
  assert.match(options.find(({ id }) => id === grapplerId).warnings[0], /Сила 13/);
  assert.deepEqual(options.find(({ id }) => id === initiateId).warnings, []);
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(ids.map(id => detail(id).entry), previous);
  const custom = { ...previous[1], text: 'Правило из вымышленной кампании.' };
  const readRow = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
  db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(JSON.stringify(custom), initiateId);
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(detail(grapplerId).entry, previous[0]);
  assert.equal(readRow.get(initiateId).entry_json, JSON.stringify(custom));
  assert.throws(() => detail(initiateId), { status: 404 });
});
