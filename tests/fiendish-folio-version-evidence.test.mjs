import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>JSON.parse(readFileSync(new URL('../catalog/'+p+'.json',import.meta.url),'utf8'));
const d=read('fiendish-folio-version-evidence-2014'),scope=read('scope-register-2014');
test('Folio evidence preserves inputs and separates printed count from digital support claim',()=>{
 for(const [p,sha]of Object.entries(d.inputSha256)){
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(new URL('../'+p,import.meta.url))).replace(/\r\n/g,'\n');
  assert.equal(createHash('sha256').update(text).digest('hex'),sha);
 }
 assert.equal(d.printEvidence.rows.length,18);assert.equal(d.printEvidence.challengeRows,18);
 assert.equal(d.countEvidence.staffConfirmedDigitalCount,17);assert.equal(d.countEvidence.printDigitalDifferenceResolved,false);
 assert.equal(d.countEvidence.missingUnitIdentified,false);assert.equal(d.countEvidence.automaticDeletion,false);
 assert.equal(d.approvedDenominator,null);assert.equal(d.accepted,false);assert.equal(d.complete,false);
});
test('equal CR and a digital name do not prove Needlefolk alias or rewrite observed identity',()=>{
 const n=d.needleEvidence,old=scope.records.find(r=>r.id===n.observationId);
 assert.equal(n.observedName,old.names.en);assert.deepEqual(n.observedSourceIds,old.sourceIds);
 assert.equal(n.printedName,'Needlefolk');assert.equal(n.digitalName,'Needle Spawn');
 assert.equal(n.printedChallengeRating,n.digitalChallengeRating);
 assert.equal(n.identityConfirmed,false);assert.equal(n.canonicalId,null);assert.equal(n.automaticRename,false);assert.equal(n.fullStatBlockRead,false);
});
test('staff-confirmed historic correction is distinct from an escalated unconfirmed report',()=>{
 const [ygorl,khargra]=d.versionWarnings;
 assert.equal(ygorl.status,'historical-digital-correction-confirmed-by-staff');assert.equal(ygorl.fields.length,7);
 assert.equal(ygorl.numericValuesVerified,false);assert.equal(ygorl.secondaryPresence,'all-seven-labels-present');
 assert.equal(khargra.status,'report-escalated-not-confirmed-corrected');assert.equal(khargra.primaryCorrectValue,null);
 for(const r of d.versionWarnings){assert.ok(scope.records.some(x=>x.id===r.observationId));assert.equal(r.currentDigitalFullTextVerified,false);assert.equal(r.automaticPatch,false);}
});

test('eighteen filtered digital cards keep one differently attributed source and candidate-only mappings',()=>{
 const index=d.digitalIndexEvidence;
 assert.equal(index.rows.length,18);assert.equal(new Set(index.rows.map(r=>r.cardUrl)).size,18);
 assert.equal(new Set(index.rows.map(r=>r.printedUnitId)).size,18);
 const counts={};for(const r of index.rows){
  counts[r.displayedSource]=(counts[r.displayedSource]||0)+1;
  const print=d.printEvidence.rows.find(p=>p.unitId===r.printedUnitId);assert.ok(print);
  assert.equal(r.challengeRating,print.challengeRating);assert.equal(r.printedName,print.name);
  assert.equal(r.fullRulesVerified,false);assert.equal(r.canonicalId,null);assert.equal(r.automaticSourceReplacement,false);
  assert.equal(r.observationCandidates.length,1);
  for(const c of r.observationCandidates){const old=scope.records.find(x=>x.id===c.id);assert.equal(c.observedName,old.names.en);assert.deepEqual(c.originalSourceIds,old.sourceIds);}
 }
 assert.deepEqual(counts,index.displayedSourceCounts);
 assert.equal(counts['Infernal Machine Rebuild'],1);
 assert.equal(index.rows.find(r=>r.displayedSource==='Infernal Machine Rebuild').digitalName,'Eye of Fear and Flame');
 assert.equal(d.countEvidence.printDigitalDifferenceResolved,false);
});

test('the preview rule preserves the omitted fire damage type without accepting the digital card',()=>{
 const evidence=read('fiendish-folio-assassin-bug-preview-2014');
 const {printedPreview,observedReference,digitalIndex}=evidence.sources;
 const printed=d.printEvidence.rows.find(row=>row.unitId===evidence.printedUnitId);
 const observation=scope.records.find(row=>row.id===evidence.observationId);
 const digital=d.digitalIndexEvidence.rows.find(row=>row.cardUrl===digitalIndex.cardUrl);

 assert.equal(printedPreview.url,d.printEvidence.url);
 assert.equal(printedPreview.sha256,d.printEvidence.sha256);
 assert.equal(printedPreview.pdfPage,3);
 assert.equal(printedPreview.printedPage,printed.printedPage);
 assert.equal(printedPreview.name,printed.name);
 assert.deepEqual(observation.sourceIds,[evidence.sourceId]);
 assert.equal(observedReference.url,observation.url);
 assert.equal(observedReference.name,observation.names.en);
 assert.ok(digital.observationCandidates.some(candidate=>candidate.id===observation.id));
 assert.equal(digital.printedUnitId,printed.unitId);
 assert.deepEqual(evidence.confirmedIndexFields,{
  challengeRating:digital.challengeRating,size:digital.size,type:digital.type,alignment:digital.alignment
 });
 assert.deepEqual(evidence.comparedRule.printedDamage,{amount:1,type:'fire'});
 assert.deepEqual(evidence.comparedRule.observedDamage,{amount:1,type:null});
 assert.equal(evidence.comparedRule.status,'damage-type-omitted-in-observed-wording');
 assert.equal(evidence.exactDigitalTextVersion,'unverified');
 assert.equal(digitalIndex.fullStatBlockRead,false);
 assert.equal(evidence.reusePermission,'not-established');
 assert.equal(evidence.canonicalId,null);
 assert.equal(evidence.approvedDenominator,null);
 for(const key of ['accepted','complete','automaticRename','automaticSourceReplacement'])assert.equal(evidence[key],false);
});
