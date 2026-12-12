import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reviewD02Coverage,buildD02Coverage,proposalFiles,overlayFiles} from '../scripts/review-d02-proposal-coverage-2014.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const inputs=()=>[read('catalog/effective-m0-review-2014.json'),Object.fromEntries(proposalFiles.map(p=>[p,read(p)])),Object.fromEntries(overlayFiles.map(p=>[p,read(p)]))];
test('all D02 groups represented with exact observations, no accepted denominator',()=>{
 const r=buildD02Coverage();const {observationsByOriginalRouting,...summary}=r.summary;assert.deepEqual(observationsByOriginalRouting,{"ready-for-version-and-rights-review":580,"excluded-by-reference-scope":3});assert.deepEqual(summary,{targetGroups:283,representedGroups:283,unrepresentedGroups:0,preservedObservations:583,preservedSourceAttributions:593,supplementalParentReferences:4,acceptedCanonicalUnits:0});assert.equal(r.complete,false);assert.equal(r.approvedDenominator,null);assert.deepEqual(r,read('catalog/d02-proposal-coverage-2014.json'));
});
test('missing proposal is visible without accepting completeness',()=>{const a=inputs();delete a[1][proposalFiles[6]];const r=reviewD02Coverage(...a);assert.equal(r.summary.unrepresentedGroups,4);assert.equal(r.complete,false);assert.equal(r.approvedDenominator,null);});
test('same group in two proposals is rejected',()=>{const a=inputs();a[1][proposalFiles[1]].groups.push(a[1][proposalFiles[0]].groups[0]);assert.throws(()=>reviewD02Coverage(...a),/Duplicate proposal/);});
test('out-of-scope root decision cannot enter D02',()=>{const a=inputs();a[1][proposalFiles[0]].groups[0].reviewId=a[0].identityGroups.find(g=>g.decision!=='define-separate-source-version-units').reviewId;assert.throws(()=>reviewD02Coverage(...a),/out-of-scope/);});
test('source arrays retain order and every component',()=>{const a=inputs();const g=a[1][proposalFiles[5]].groups.find(g=>g.observations.some(o=>o.sourceIds.length>1));g.observations.find(o=>o.sourceIds.length>1).sourceIds.reverse();assert.throws(()=>reviewD02Coverage(...a),/attribution/);});
test('supplemental groups cannot create new canonical units',()=>{const a=inputs();a[2][overlayFiles[0]].families[0].childProposals[0].accepted=true;assert.throws(()=>reviewD02Coverage(...a),/acceptance/);});
test('repeated observation cannot replace a missing one',()=>{const a=inputs();const g=a[1][proposalFiles[0]].groups[0];g.units[1]=structuredClone(g.units[0]);assert.throws(()=>reviewD02Coverage(...a),/duplicate observation/);});
test('unknown report and orphan overlay are rejected',()=>{const a=inputs();a[1]['catalog/foreign.json']=a[1][proposalFiles[0]];assert.throws(()=>reviewD02Coverage(...a),/Unknown report/);const b=inputs();delete b[1][proposalFiles.find(p=>b[1][p].groups.some(g=>g.reviewId===b[2][overlayFiles[0]].reviewId))];assert.throws(()=>reviewD02Coverage(...b),/Overlay without/);});

test('original exclusion routing remains visible, not a new missing eligible unit',()=>{const a=inputs();const r=reviewD02Coverage(...a);const u=r.groups.flatMap(g=>g.observations).find(o=>o.observationId==='dndsu:race:328');assert.equal(u.routing,'excluded-by-reference-scope');assert.deepEqual(u.sourceIds,[]);assert.equal(Object.values(r.summary.observationsByOriginalRouting).reduce((s,n)=>s+n,0),583);});
test('same root observation in different groups and duplicate overlay parent fail',()=>{const a=inputs();const gs=a[0].identityGroups.filter(g=>g.decision==='define-separate-source-version-units');gs[1].members[0].id=gs[0].members[0].id;assert.throws(()=>reviewD02Coverage(...a),/Duplicate root observation/);const b=inputs();b[2][overlayFiles[1]].groups.push(structuredClone(b[2][overlayFiles[1]].groups[0]));assert.throws(()=>reviewD02Coverage(...b),/Duplicate supplemental/);});


test('Redbrand evidence preserves source-specific observations without accepting a version', () => {
 const path = 'catalog/redbrand-ruffian-version-observations-2014.json';
 const {groups: [group]} = read(path);
 const {records} = read('catalog/scope-register-2014.json');
 const {captures} = read('catalog/remaining-bestiary-filter-evidence-2014.json');
 const report = buildD02Coverage();
 assert.deepEqual(report.supplemental.find(entry => entry.path === path), {
  path,
  reviewId: group.reviewId,
  additionalCanonicalUnits: 0,
 });
 const matches = group.units.map(unit => {
  const observation = records.find(record => record.id === unit.observationId);
  assert.deepEqual(observation.sourceIds, unit.sourceIds);
  assert.equal(observation.url, unit.observationUrl);
  assert.equal(observation.names.en, unit.observedName);
  const publisher = captures.find(capture =>
   capture.checkedClaimKey === unit.publishedListing.claimKey && capture.reviewId === group.reviewId);
  assert.equal(publisher.referenceSourceId, unit.sourceIds[0]);
  assert.equal(publisher.selectedPublisherLabel, unit.publishedListing.publication);
  assert.ok(publisher.indexRows.some(row => row.nameMatch === 'different' &&
   row.name === unit.publishedListing.name && row.cardUrl === unit.publishedListing.cardUrl));
  assert.equal(unit.publishedListing.cardUrl, 'https://www.dndbeyond.com/monsters/' +
   unit.publishedListing.cardId + '-redbrand-ruffian');
  assert.equal(unit.fullRules, 'unverified');
  assert.equal(unit.exactErrataVersion, 'unverified');
  assert.equal(unit.translationReusePermission, 'not-established');
  const { fields, ...source } = unit.printComparison;
  assert.equal(source.evidenceKind, 'publicly-indexed-printed-page');
  assert.equal(source.printPage, unit.publishedListing.cardId === 22030 ? 61 : 216);
  assert.equal(fields.armorClass, unit.observedFacts.armorClass);
  assert.equal(fields.hitPoints, unit.observedFacts.hitPoints);
  assert.equal(fields.abilities.strength, unit.observedFacts.strength);
  assert.equal(fields.abilities.dexterity, unit.observedFacts.dexterity);
  assert.deepEqual(fields.actions.map(action => action.key), unit.observedFacts.actionKeys);
  const sword = fields.actions.find(action => action.key === 'shortsword');
  assert.deepEqual([sword.attackBonus, sword.reachFeet, sword.damage.dice.modifier, sword.damage.type], [4,5,2,'piercing']);
  assert.equal(unit.canonicalId, null);
  return [unit.publishedListing.cardId, unit.observedFacts.armorClass,
   unit.observedFacts.hitPoints, unit.observedFacts.actionKeys, unit.publishedListing.anonymousCardResult];
 });
 assert.deepEqual(matches, [
  [22030, 14, 16, ['multiattack', 'shortsword'], 'claim-page'],
  [3805766, 11, 16, ['shortsword'], 'marketplace'],
 ]);
 const [old, revised] = group.units.map(unit => unit.printComparison.fields);
 assert.equal(old.subtype, 'human');
 assert.equal(old.alignmentQualifier, null);
 assert.equal(old.actions.find(action => action.key === 'multiattack').meleeAttacks, 2);
 assert.equal(revised.subtype, null);
 assert.equal(revised.alignmentQualifier, 'typically');
 assert.ok(group.units[1].printComparison.observationDifferences.includes('human-subtype-not-specified-by-printed-version'));
});
