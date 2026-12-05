import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {auditPublishedNonspells} from '../scripts/audit-published-nonspells.mjs';

test('installed catalog audit separates reviewed versions and never exports installed content or unrelated IDs', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE catalog_entries (id TEXT PRIMARY KEY, entry_json TEXT NOT NULL)');
    const card = (id,kind) => ({id,kind,ruleset:'5e-2014',version:2});
    const exact = card('current-monster','monster');
    const older = card('reviewed-item','item');
    const missing = card('missing-monster','monster');
    const unreviewed = card('different-artifact','artifact');
    const malformed = card('malformed-mechanic','mechanic');
    const spell = card('excluded-spell','spell');
    const add = db.prepare('INSERT INTO catalog_entries VALUES (?, ?)');
    add.run(exact.id,JSON.stringify(exact));
    add.run(older.id,JSON.stringify({...older,version:1}));
    add.run(unreviewed.id,JSON.stringify({...unreviewed,version:1,privateMarker:'Do not include in proof'}));
    add.run(malformed.id,'{broken');
    add.run(spell.id,JSON.stringify(spell));
    add.run('unrelated-private-id',JSON.stringify({name:'Do not include in proof'}));
    const report = auditPublishedNonspells(db,[exact,older,missing,unreviewed,malformed,spell],
      (prior,current) => current.id === older.id && prior.id === older.id && prior.version === 1);
    assert.deepEqual(report.categories,{
      monster:{current:1,knownPredecessor:0,missing:1,unreviewed:0},
      item:{current:0,knownPredecessor:1,missing:0,unreviewed:0},
      artifact:{current:0,knownPredecessor:0,missing:0,unreviewed:1},
      mechanic:{current:0,knownPredecessor:0,missing:0,unreviewed:1},
    });
    assert.deepEqual(report.differences,[
      {id:unreviewed.id,kind:'artifact',status:'unreviewed'},
      {id:malformed.id,kind:'mechanic',status:'unreviewed'},
      {id:missing.id,kind:'monster',status:'missing'},
      {id:older.id,kind:'item',status:'knownPredecessor'},
    ]);
    assert.equal(report.packageCount,5);
    assert.doesNotMatch(JSON.stringify(report), /private|unrelated|excluded/i);
  } finally {
    db.close();
  }
});
