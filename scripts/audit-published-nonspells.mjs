import assert from 'node:assert/strict';
import {isAbsolute, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';

const kinds = ['monster', 'item', 'artifact', 'mechanic'];
const statuses = ['current', 'knownPredecessor', 'missing', 'unreviewed'];

export function auditPublishedNonspells(db, packageEntries, isKnownPredecessor) {
  const expected = packageEntries.filter(card => card.kind !== 'spell');
  assert.equal(new Set(expected.map(card => card.id)).size, expected.length, 'Duplicate ID in the approved package');
  const categories = Object.fromEntries(kinds.map(kind => [
    kind, Object.fromEntries(statuses.map(status => [status, 0])),
  ]));
  const differences = [];
  const find = db.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  for (const card of expected) {
    assert.ok(categories[card.kind] && card.ruleset === '5e-2014', 'Unexpected package category or edition');
    const row = find.get(card.id);
    let status = 'missing';
    if (row) {
      // Classify other content without printing it. It may be a personal import.
      status = 'unreviewed';
      try {
        const installed = JSON.parse(row.entry_json);
        if (isDeepStrictEqual(installed, card)) status = 'current';
        else if (isKnownPredecessor(installed, card)) status = 'knownPredecessor';
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    categories[card.kind][status]++;
    if (status !== 'current') differences.push({id:card.id, kind:card.kind, status});
  }
  differences.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {packageCount:expected.length, categories, differences};
}

function rehearseOnCatalogOnly(snapshot, cards, createCatalog) {
  const sources = snapshot.prepare('SELECT COUNT(*) AS count FROM catalog_entries').get().count;
  const find = snapshot.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  const db = new DatabaseSync(':memory:');
  try {
    const catalog = createCatalog(db);
    const insert = db.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)');
    const missing = [];
    let copied = 0;
    for (const card of cards) {
      const row = find.get(card.id);
      if (row) {
        insert.run(card.id,row.entry_json);
        copied++;
      } else {
        missing.push(card);
      }
    }
    const changeCount = () => db.prepare('SELECT total_changes() AS count').get().count;
    const before = changeCount();
    const preview = catalog.previewBundled();
    assert.equal(preview.added,missing.length);
    assert.equal(preview.updated,preview.updates.length);
    const expectedWrites = missing.length + preview.updated;
    assert.equal(changeCount(),before,'Preview must not write');
    assert.throws(() => catalog.installBundled({version:'0'.repeat(64)}), {status:409});
    assert.equal(changeCount(),before,'A stale preview must not write');
    const first = catalog.installBundled({version:preview.version});
    assert.equal(first.added,missing.length);
    assert.equal(first.updated??0,preview.updated);
    assert.equal(changeCount()-before,expectedWrites,'Install must only apply changes from the preview');
    const retry = catalog.installBundled({version:preview.version});
    assert.equal(retry.added,0);
    assert.equal(retry.updated??0,0);
    assert.equal(retry.unchanged,cards.length);
    assert.equal(changeCount()-before,expectedWrites,'Retry must not write');
    const chosenExamples = [
      'srd51:2014:monster:ice-mephit',
      'srd51:2014:item:ring-of-evasion',
      'srd51:2014:item:plate-armor-of-etherealness',
    ];
    const searchVerified = missing.filter(card => chosenExamples.includes(card.id)).map(card => {
      const result = catalog.search(new URLSearchParams({kind:card.kind,q:card.name.en}));
      assert.ok(result.entries.some(entry => isDeepStrictEqual(entry,card)),'Installed example not found');
      return card.id;
    });
    return {snapshotCount:sources,copied,preview:{added:preview.added,updated:preview.updated,unchanged:preview.unchanged,
      updates:preview.updates.map(({id, fromVersion, toVersion, reason}) => ({id, fromVersion, toVersion, reason}))},
      staleStatus:409,first:{added:first.added,updated:first.updated??0,total:first.total},
      retry:{added:retry.added,updated:retry.updated??0,unchanged:retry.unchanged},
      writes:changeCount()-before,searchVerified};
  } finally {
    db.close();
  }
}

async function main() {
  const [releaseRoot, snapshot, flag] = process.argv.slice(2);
  if (!releaseRoot || !snapshot || !isAbsolute(releaseRoot) || !isAbsolute(snapshot) || (flag && flag !== '--rehearse') || process.argv.length > 5) {
    throw new Error('Usage: node scripts/audit-published-nonspells.mjs ABSOLUTE_RELEASE_DIRECTORY ABSOLUTE_SQLITE_COPY [--rehearse]');
  }
  const {bundledCatalog} = await import(pathToFileURL(resolve(releaseRoot,'server/bundled-catalog.mjs')));
  const {validateCatalog, isKnownBundledUpgrade, createCatalog} = await import(pathToFileURL(resolve(releaseRoot,'server/catalog.mjs')));
  const {bundle, version, upgrades} = bundledCatalog();
  const cards = validateCatalog(bundle);
  const db = new DatabaseSync(snapshot, {readOnly:true});
  try {
    const report = auditPublishedNonspells(db, cards,
      (prior, current) => isKnownBundledUpgrade(prior, current, upgrades));
    if (flag) report.rehearsal = rehearseOnCatalogOnly(db, cards, createCatalog);
    process.stdout.write(JSON.stringify({version, ...report}, null, 2) + '\n');
  } finally {
    db.close();
  }
}

if (process.argv[1] === '-' || (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) {
  await main();
}
