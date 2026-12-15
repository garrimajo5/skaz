import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { classProgression } from '../server/class-progression.mjs';
import { previewArtificerWizardStep, previewSpellcastingLevels } from '../scripts/rehearse-multiclass-spellcasting-2014.mjs';

const row=(classId,level)=>({classId,level,confirmed:1});
const pair=(wizard,companion,level)=>previewSpellcastingLevels([row('wizard',wizard),row(companion,level)]);

test('M09 rounds Ranger down and Artificer up without raising the Wizard’s own spell circle',()=>{
 const ranger=pair(3,'ranger',3);
 const artificer=pair(3,'artificer',3);
 assert.deepEqual(ranger.shared,{effectiveCasterLevel:4,slots:[4,3,0,0,0,0,0,0,0]});
 assert.deepEqual(artificer.shared,{effectiveCasterLevel:5,slots:[4,3,2,0,0,0,0,0,0]});
 assert.deepEqual(ranger.classCircles,{wizard:2,ranger:1});
 assert.deepEqual(artificer.classCircles,{wizard:2,artificer:1});
 assert.deepEqual(previewSpellcastingLevels([row('artificer',3),row('wizard',3)]),artificer);
});

test('M01 and M02 have different class eligibility at the same total character level',()=>{
 const before=pair(6,'artificer',3);
 const artificerRaised=pair(6,'artificer',4);
 const wizardRaised=pair(7,'artificer',3);
 assert.deepEqual(artificerRaised,before);
 assert.deepEqual(artificerRaised.shared,{effectiveCasterLevel:8,slots:[4,3,3,2,0,0,0,0,0]});
 assert.deepEqual(artificerRaised.classCircles,{wizard:3,artificer:1});
 assert.deepEqual(wizardRaised.shared,{effectiveCasterLevel:9,slots:[4,3,3,3,1,0,0,0,0]});
 assert.deepEqual(wizardRaised.classCircles,{wizard:4,artificer:1});
});

test('single Spellcasting uses the Wizard table and Pact Magic remains a separate pool',()=>{
 assert.deepEqual(pair(3,'ranger',1),{
  shared:{effectiveCasterLevel:null,slots:[4,2,0,0,0,0,0,0,0]},
  classCircles:{wizard:2,ranger:0},
  pact:null,
 });
 assert.deepEqual(pair(3,'warlock',3),{
  shared:{effectiveCasterLevel:null,slots:[4,2,0,0,0,0,0,0,0]},
  classCircles:{wizard:2},
  pact:{circle:2,count:2},
 });
 const advancedPact=pair(3,'warlock',11);
 assert.deepEqual(advancedPact.classCircles,{wizard:2});
 assert.deepEqual(advancedPact.pact,{circle:5,count:3});
});

test('the verified slot table witnesses agree without treating unknown class data as zero',()=>{
 const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
 const rows=read('wizard-multiclass-2014').slotTableWitness.rows;
 assert.equal(rows.length,20);
 for(const {effectiveCasterLevel,spellSlots} of rows){
  assert.deepEqual(classProgression('wizard',effectiveCasterLevel).progression.spellSlots,spellSlots);
 }
 const tasha=read('legacy-2014-tasha-artificer-start-and-progression').entries.find(entry=>entry.source.version.includes('таблица класса'));
 const artificerRows=tasha.text.split('\n').filter(line=>/^\d+ \/ /u.test(line));
 assert.equal(artificerRows.length,20);
 for(const line of artificerRows){
  const [level,,,,,slots]=line.split(' / ');
  const actual=classProgression('wizard',Math.ceil(Number(level)/2)).progression.spellSlots.slice(0,5);
  assert.deepEqual(actual,slots.split(', ').map(Number),'Artificer '+level);
 }
 const sparse=[row('wizard',3)];
 sparse.length=2;
 for(const classes of [
  sparse,
  [row('wizard',3),row('ranger',null)],
  [row('wizard',3),{...row('ranger',3),confirmed:0}],
  [row('wizard',3),row('Воин / Волшебник',3)],
  [row('wizard',3),row('fighter',3)],
  [row('wizard',3),row('wizard',3)],
  [row('wizard',3),row('ranger',18)],
  [row('wizard',3),row('ranger',3),row('artificer',3)],
 ])assert.equal(previewSpellcastingLevels(classes),null);
});


test('M01 and M02 separate ordinary preparation, always-prepared sources and new book choices',()=>{
 const classes=[{...row('wizard',6),key:'mage'},{...row('artificer',3),key:'artisan'}];
 const index=JSON.parse(readFileSync(new URL('../catalog/srd51-spells.index.json',import.meta.url),'utf8'));
 const source=(id,spellLevel,classKey,state='prepared')=>{
  const catalogId='srd51:2014:spell:'+id;
  assert.equal(index.entries.find(entry=>entry.id===catalogId)?.level,spellLevel);
  return {catalogId,spellLevel,classKey,state};
 };
 const spellSources=[
  ...['cure-wounds','detect-magic','grease','identify','jump'].map(id=>source(id,1,'artisan')),
  source('shield',1,'artisan'),source('shield',1,'artisan','always-prepared'),
  source('thunderwave',1,'artisan','always-prepared'),source('guidance',0,'artisan'),
  source('shield',1,'mage'),source('shield',1,'mage'),source('fireball',3,'mage'),
  source('telekinesis',5,'mage'),source('feather-fall',1,'mage','book'),
  {catalogId:'manual:spell',spellLevel:null,classKey:null,state:'prepared'},
 ];
 const input={classes,intelligence:16,constitution:15,spellSources};
 const unchanged=structuredClone(input);
 const artificer=previewArtificerWizardStep({...input,selectedKey:'artisan'});
 const wizard=previewArtificerWizardStep({...input,selectedKey:'mage'});
 assert.deepEqual(artificer.before,wizard.before);
 assert.deepEqual(artificer.characterLevel,{before:9,after:10});
 assert.deepEqual(wizard.characterLevel,artificer.characterLevel);
 assert.deepEqual(artificer.classLevel,{before:3,after:4});
 assert.deepEqual(wizard.classLevel,{before:6,after:7});
 assert.deepEqual(artificer.before.preparation.artificer,{limit:4,ordinaryPrepared:5,alwaysPrepared:2,overLimit:1,aboveOwnCircle:0});
 assert.deepEqual(artificer.after.preparation.artificer,{limit:5,ordinaryPrepared:5,alwaysPrepared:2,overLimit:0,aboveOwnCircle:0});
 assert.deepEqual(wizard.after.preparation.artificer,artificer.before.preparation.artificer);
 assert.deepEqual(wizard.before.preparation.wizard,{limit:9,ordinaryPrepared:3,alwaysPrepared:0,overLimit:0,aboveOwnCircle:1});
 assert.deepEqual(wizard.after.preparation.wizard,{limit:10,ordinaryPrepared:3,alwaysPrepared:0,overLimit:0,aboveOwnCircle:1});
 assert.deepEqual(artificer.after.shared,{effectiveCasterLevel:8,slots:[4,3,3,2,0,0,0,0,0]});
 assert.deepEqual(wizard.after.shared,{effectiveCasterLevel:9,slots:[4,3,3,3,1,0,0,0,0]});
 assert.deepEqual(wizard.after.classCircles,{wizard:4,artificer:1});
 assert.equal(artificer.bookChoice,null);
 assert.deepEqual(wizard.bookChoice,{id:'wizard:7:spellbook-spells',kind:'spellbook-spells',count:2,required:true,maximumCircle:4});
 assert.deepEqual(input,unchanged);
 assert.deepEqual(previewArtificerWizardStep({...input,selectedKey:'mage',classes:[...classes].reverse()}),wizard);
});

test('preparation rehearsal leaves an unknown input manual and respects the minimum of one',()=>{
 const classes=[{...row('wizard',6),key:'mage'},{...row('artificer',3),key:'artisan'}];
 const input={classes,intelligence:1,constitution:15,selectedKey:'artisan',spellSources:[]};
 const known=previewArtificerWizardStep(input);
 assert.deepEqual(previewArtificerWizardStep({...input,constitution:null}),known);
 assert.equal(known.before.preparation.artificer.limit,1);
 assert.equal(known.after.preparation.artificer.limit,1);
 assert.equal(known.before.preparation.wizard.limit,1);
 for(const wrong of [
  {...input,intelligence:null},
  {...input,selectedKey:'mage',constitution:null},
  {...input,selectedKey:'unknown'},
  {...input,classes:[classes[0],{...classes[1],confirmed:0}]},
  {...input,classes:[classes[0],{...classes[1],key:'mage'}]},
  {...input,classes:[{...classes[0],level:17},classes[1]]},
  {...input,spellSources:[{catalogId:'shield',spellLevel:1,classKey:'unknown',state:'prepared'}]},
  {...input,spellSources:[{catalogId:'shield',spellLevel:null,classKey:'mage',state:'prepared'}]},
  {...input,spellSources:[{catalogId:'shield',spellLevel:1,classKey:'mage',state:'old'}]},
  {...input,spellSources:[{catalogId:'shield',spellLevel:1,classKey:'artisan',state:'book'}]},
  {...input,spellSources:[
   {catalogId:'shield',spellLevel:1,classKey:'mage',state:'book'},
   {catalogId:'shield',spellLevel:2,classKey:'artisan',state:'prepared'},
  ]},
  {...input,spellSources:[
   {catalogId:'shield',spellLevel:1,classKey:'artisan',state:'always-prepared'},
   {catalogId:'shield',spellLevel:2,classKey:'artisan',state:'prepared'},
  ]},
 ])assert.equal(previewArtificerWizardStep(wrong),null);
});
