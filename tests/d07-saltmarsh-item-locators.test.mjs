import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const evidence=read('d07-saltmarsh-item-locators-2014.json');

test('Saltmarsh names link to the original observations while full wording stays on hold',()=>{
 const observed=read('scope-register-2014.json').records;
 const publisher=read('dndsu-source-register.json').sources.find(source=>source.sourceId===evidence.sourceId);
 assert.equal(publisher.title,evidence.publication.title);
 assert.equal(evidence.publication.publicResult,'marketplace-redirect');
 assert.equal(evidence.adaptation.page,32);
 assert.equal(evidence.srdCheck.pages,403);
 assert.deepEqual(evidence.entries.map(item=>item.observation),['dndsu:items:2368','dndsu:items:2369','dndsu:items:2370']);
 for(const item of evidence.entries){
  const reference=observed.find(row=>row.id===item.observation);
  assert.equal(reference.names.en,item.name);
  assert.equal(reference.url,item.referenceUrl);
  assert.deepEqual(reference.sourceIds,[evidence.sourceId]);
  assert.equal(item.alNameConfirmed,true);
  assert.deepEqual(item.srdNamePages,[]);
  assert.equal(item.canonicalId,null);
  assert.equal(item.fullRules,'not-read');
  assert.equal(item.reusePermission,reference.reusePermission);
  assert.ok(item.needed);
 }
 assert.equal(evidence.accepted,false);
 assert.equal(evidence.approvedDenominator,null);
});

test('ordinary Luckstone retains its own independent licensed record',()=>{
 const {entries}=bundledCatalog().bundle;
 const usual=entries.find(row=>row.id===evidence.distinctExistingItem.catalogId);
 assert.equal(usual.name.en,'Stone of Good Luck (Luckstone)');
 assert.equal(usual.source.url,evidence.srdCheck.url+'#page='+evidence.distinctExistingItem.page);
 const held=new Set(evidence.entries.map(row=>row.name));
 assert.equal(entries.some(row=>held.has(row.name.en)),false);
});
