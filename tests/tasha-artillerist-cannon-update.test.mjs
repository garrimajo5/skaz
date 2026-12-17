import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {createCatalog,isReviewedCatalogEntry,validateCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const before=validateCatalog(read('history/2026-12-17/tasha-artillerist-cannon-prior.json'));
const byId=new Map(before.map(entry=>[entry.id,entry]));
const current=validateCatalog(read('legacy-2014-tasha-artillerist.json')).filter(entry=>byId.has(entry.id));
const batch='tasha-artillerist-cannon';

function setup(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const writer=createCatalog(db);
  const reader=createCatalog(db,{visible:isReviewedCatalogEntry});
  const install=entries=>writer.importEntries({schemaVersion:1,entries},{apply:true,withBundledLinks:true});
  const rows=()=>db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update=mode=>updateReviewedSpellClarifications(db,mode,batch);
  return {db,reader,install,rows,update};
}

test('both cannon corrections retain stable links and apply and roll back together',t=>{
  const {reader,install,rows,update}=setup(t);
  install(before);
  const readCard=id=>reader.lookup(new URLSearchParams({id})).entry;
  for(const entry of before)assert.deepEqual(readCard(entry.id),entry);
  const modes=current.find(entry=>entry.id.endsWith('eldritch-cannon-modes'));
  assert.match(modes.text,/Получатель сам выбирает/);
  assert.match(modes.text,/Если трактовка минимума меняет результат/);
  const original=rows(),ids=before.map(entry=>entry.id).sort();
  assert.deepEqual(update('--preview').pending.sort(),ids);
  assert.deepEqual(rows(),original);
  assert.equal(update('--apply').changed,2);
  assert.equal(update('--apply').changed,0);
  for(const entry of current){
    assert.deepEqual(entry.links,byId.get(entry.id).links);
    assert.deepEqual(readCard(entry.id),entry);
  }
  assert.deepEqual(rows().filter(row=>!byId.has(row.id)),original.filter(row=>!byId.has(row.id)));
  assert.equal(update('--rollback').changed,2);
  assert.equal(update('--rollback').changed,0);
  assert.deepEqual(rows(),original);
});

test('a house-rule version of either cannon card prevents a partial catalogue update',t=>{
  const {db,install,rows,update}=setup(t);
  install(before);
  const [personalCard]=validateCatalog({schemaVersion:1,entries:[
    {...before[1],text:before[1].text+'\n\nМестное правило: выбранная цель отходит на 10 футов.'},
  ]});
  db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?')
    .run(JSON.stringify(personalCard),personalCard.id);
  const personal=rows();
  assert.throws(()=>update('--apply'),/Unreviewed version/);
  assert.deepEqual(rows(),personal);
});
