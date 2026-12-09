import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {createCatalog,validateCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json',import.meta.url),'utf8'));
const report = read('dues-for-the-dead-spell-evidence-2014');

test('Dues for the Dead resolves 24 named spells and keeps the scene circle distinct',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const catalog=createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  const lookup = id => catalog.lookup(new URLSearchParams({id})).entry;

  const earlier=read('courting-of-fire-spell-evidence-2014');
  assert.match(report.source.sha256,/^[a-f0-9]{64}$/);
  assert.equal(report.source.pages,25);
  assert.deepEqual(report.serviceAndRecovery,{sameAs:earlier.publication,pages:[4,5]});
  const services=earlier.entries.filter(row=>row.mentions.some(mention=>
    ['campaign-service','campaign-recovery'].includes(mention.context)));
  assert.equal(services.length,10);
  const {cassyt,rorreth}=report.casters;
  assert.deepEqual([cassyt,rorreth].map(row=>[row.saveDc,row.spellAttackBonus,row.spells.length]),[[12,4,6],[13,5,7]]);
  assert.deepEqual(new Set(lookup(cassyt.baselineId).links),new Set(cassyt.spells.map(row=>row.id)));
  assert.deepEqual(rorreth.unresolved,{printedName:'fireblast',level:0,status:'exact-5e-2014-card-unconfirmed'});
  const rows=[...services,...cassyt.spells,...rorreth.spells,...report.encounters.map(row=>row.spell)];
  const named=new Map();
  for(const {id,level} of rows){
    if(named.has(id))assert.equal(named.get(id),level,id);
    named.set(id,level);
  }
  assert.equal(named.size,24);
  assert.ok(!named.has(report.circle.comparison.id));
  const distinct=[...named,[report.circle.comparison.id,report.circle.comparison.level]];
  assert.equal(Math.max(...distinct.map(([,level])=>level)),5);
  for(const [id,level] of distinct){
    const entry=lookup(id);
    assert.equal(entry.kind,'spell');
    assert.equal(entry.ruleset,report.ruleset);
    assert.equal(entry.spell.level,level);
    assert.ok(entry.text.trim(),id);
    const matches=catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matches.some(match=>match.id===id),id);
  }
  assert.equal(lookup(report.circle.comparison.id).spell.castingTime,'1 минута');
  const rune=report.encounters.find(row=>row.localDamage);
  assert.deepEqual(rune.localDamage,{type:'lightning',count:2,die:8});
  assert.deepEqual(rune.localSave,{ability:'dex',dc:13});
  assert.match(lookup(rune.spell.id).text,/5d8 урона/);
});

test('Night goggles open the existing darkvision rule and upgrade or roll back only the reviewed version',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const catalog=createCatalog(db);
  const {bundle}=bundledCatalog();
  const [before]=validateCatalog(read('history/2026-12-09/goggles-darkvision-prior'));
  assert.equal(before.id,report.reward.id);
  catalog.importEntries({...bundle,entries:bundle.entries.map(entry=>entry.id===before.id?before:entry)},{apply:true});
  const rows=()=>db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id').all();
  const lookup=()=>catalog.lookup(new URLSearchParams({id:before.id}));
  const update=mode=>updateReviewedSpellClarifications(db,mode,'goggles-darkvision');
  const prior=rows();
  assert.equal(catalog.previewBundled().updated,1);
  assert.deepEqual(update('--preview').pending,[before.id]);
  assert.deepEqual(rows(),prior);
  assert.equal(update('--apply').changed,1);
  assert.equal(update('--apply').changed,0);
  const {entry,related}=lookup();
  assert.deepEqual(entry.item,before.item);
  assert.deepEqual(entry.name,before.name);
  assert.equal(entry.text,before.text);
  assert.match(entry.text,/на 60 футов.+дистанцию на 60 футов/u);
  assert.deepEqual(related.map(row=>[row.id,row.kind]),[[report.reward.ruleId,'mechanic']]);
  assert.deepEqual(rows().filter(row=>row.id!==before.id),prior.filter(row=>row.id!==before.id));
  assert.equal(update('--rollback').changed,1);
  assert.equal(update('--rollback').changed,0);
  assert.deepEqual(rows(),prior);

  const rawWrite=db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  rawWrite.run(JSON.stringify({...before,text:before.text+'\nПравило мастера.'}),before.id);
  const personal=rows();
  assert.throws(()=>update('--apply'),/Unreviewed version.*goggles-of-night/);
  assert.deepEqual(rows(),personal);
  rawWrite.run(JSON.stringify(before),before.id);
  db.prepare('DELETE FROM catalog_entries WHERE id=?').run(report.reward.ruleId);
  const missingRule=rows();
  assert.throws(()=>update('--apply'),/Missing linked catalog card.*darkvision/);
  assert.deepEqual(rows(),missingRule);
});
