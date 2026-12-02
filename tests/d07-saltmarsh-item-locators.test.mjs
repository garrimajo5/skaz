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

test('the Saltmarsh publisher filter keeps six adventure routes and two DMG references', () => {
 const index = read('d07-saltmarsh-item-index-boundary-2014.json');
 const observed = read('scope-register-2014.json').records;
 assert.equal(index.index.rowCount, 8);
 assert.equal(index.index.nextPage, null);
 assert.equal(index.confirmedSourceRoutes, 6);
 assert.equal(new Set(index.rows.map(row => row.itemId)).size, 8);
 assert.equal(index.rows.filter(row => row.access.reusedFromFilterSourceId).length, 3);
 for (const row of index.rows) {
  const reference = observed.find(item => item.id === row.observation.id);
  assert.deepEqual(reference.sourceIds, row.observation.sourceIds);
  assert.equal(row.access.bodyRead, false);
  assert.match(row.access.redirectUrl, reference.sourceIds.includes('128') ? /SRC-00043$/ : /dungeon-masters-guide$/);
 }
 const { entries } = bundledCatalog().bundle;
 assert.ok(entries.some(row => row.id === 'srd51:2014:item:marvelous-pigments'));
 assert.ok(entries.some(row => row.id === 'srd51:2014:item:handy-haversack'));
 assert.equal(entries.some(row => row.name.en === 'Pressure Capsule'), false);
});

test('the Pressure Capsule duration is scoped to the league guide', () => {
 const index = read('d07-saltmarsh-item-index-boundary-2014.json');
 const pressure = index.pressureCapsule;
 assert.equal(pressure.observationId, 'dndsu:items:2365');
 assert.equal(pressure.adventurersLeague.sha256, evidence.adaptation.sha256);
 assert.equal(pressure.adventurersLeague.page, 32);
 assert.equal(pressure.adventurersLeague.durationHours, 1);
 assert.equal(pressure.adventurersLeague.scope, 'organized-play');
 assert.equal(pressure.digitallyPublishedErrata.pressureCapsuleMention, false);
 assert.equal(pressure.standardAppendixDuration, 'unverified');
 assert.equal(index.fullAppendixReviewed, false);
 assert.equal(index.reusePermission, 'not-established');
 assert.equal(index.approvedDenominator, null);
});
