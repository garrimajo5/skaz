import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditEquipmentCoverage, equipmentSnapshot } from '../scripts/audit-equipment-runtime-coverage.mjs';

test('equipment coverage keeps individual records separate from grouped reference rows',()=>{
 const snapshot=equipmentSnapshot();
 const result=auditEquipmentCoverage(id=>snapshot.get(id));
 assert.deepEqual(result.primary,{observations:186,individual:186,guide:0,missing:[]});
 assert.deepEqual(result.additional,{observations:82,individual:24,guide:58,missing:[]});
 assert.equal(new Set([...result.rows.primary,...result.rows.additional].map(row=>row.observationId)).size,268);
 const donkey=result.rows.additional.find(row=>row.id.endsWith(':donkey-or-mule-purchase'));
 assert.equal(donkey.coverage,'guide');
 assert.equal(donkey.guideId,'srd51:2014:mechanic:mounts-and-other-animals');
 assert.equal(result.rows.additional.find(row=>row.id.endsWith(':rowboat')).coverage,'individual');
});

test('coverage exposes missing scoped records and never trusts an edited same-ID guide or stock card',()=>{
 const snapshot=equipmentSnapshot();
 const group='srd51:2014:mechanic:waterborne-vehicles';
 const rowboat='srd51:2014:vehicle:rowboat';
 const chess='basic-rules:2014:item:dragonchess-set';
 snapshot.delete(rowboat);
 assert.equal(auditEquipmentCoverage(id=>snapshot.get(id)).rows.additional.find(row=>row.id===rowboat).coverage,'guide');
 snapshot.set(group,{...snapshot.get(group),text:'Changed locally'});
 snapshot.set(chess,{...snapshot.get(chess),text:'Changed locally'});
 const {primary,additional}=auditEquipmentCoverage(id=>snapshot.get(id));
 assert.deepEqual(primary.missing,[chess]);
 assert.deepEqual(additional.missing,[rowboat]);
});