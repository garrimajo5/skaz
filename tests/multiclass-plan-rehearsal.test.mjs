import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { previewMulticlassAdvancement } from '../server/multiclass-plan.mjs';

const row=(key,classId,level,subclassId)=>Object.freeze({key,classId,level,subclassId,confirmed:1});
const pair=Object.freeze([row('artisan','artificer',3,'artificer-artillerist'),row('mage','wizard',6,'wizard-evocation')]);
const mixed=Object.freeze([row('soldier','fighter',5,'fighter-champion'),row('scout','rogue',3,'rogue-thief')]);
const skills=Object.freeze({str:13,dex:13,con:15,int:16,wis:13,cha:13});
const asi=(increments)=>({str:0,dex:0,con:0,int:0,wis:0,cha:0,...increments});
const raise=(classKey)=>({kind:'raise',classKey});
const enter=(classId)=>({kind:'enter',classId});
const plan=(classes,characterLevel,selection,values={})=>previewMulticlassAdvancement({
 classes,characterLevel,selection,baseAbilityScores:skills,...values,
});

test('one snapshot composes the different Artificer and Wizard advancement branches',()=>{
 const spellSources=Object.freeze([
  Object.freeze({classKey:'artisan',catalogId:'srd51:2014:spell:shield',spellLevel:1,state:'always-prepared'}),
  Object.freeze({classKey:'mage',catalogId:'srd51:2014:spell:shield',spellLevel:1,state:'prepared'}),
 ]);
 const inventor=plan(pair,9,raise('artisan'),{spellSources});
 const wizard=plan(pair,9,raise('mage'),{spellSources});
 assert.equal(inventor.mode,'review');
 assert.deepEqual(inventor.characterLevel,{before:9,after:10});
 assert.deepEqual(wizard.characterLevel,inventor.characterLevel);
 assert.deepEqual(inventor.classLevel,{before:3,after:4});
 assert.deepEqual(wizard.classLevel,{before:6,after:7});
 assert.equal(inventor.featChoice.id,'artificer:4:ability-score-improvement-or-feat');
 assert.equal(wizard.featChoice,null);
 assert.equal(inventor.hitPoints.maximumDelta,7);
 assert.equal(wizard.hitPoints.maximumDelta,6);
 assert.deepEqual(inventor.spellcasting.after.shared.slots,[4,3,3,2,0,0,0,0,0]);
 assert.deepEqual(wizard.spellcasting.after.shared.slots,[4,3,3,3,1,0,0,0,0]);
 assert.equal(inventor.spellChoices.preparation.after.artificer.limit,5);
 assert.equal(wizard.spellChoices.preparation.after.artificer.limit,4);
 assert.equal(wizard.spellChoices.preparation.after.wizard.limit,10);
 assert.equal(wizard.spellChoices.preparation.after.wizard.ordinaryPrepared,1);
 assert.equal(wizard.spellChoices.preparation.after.artificer.alwaysPrepared,1);
 assert.equal(wizard.spellChoices.bookChoice.count,2);
 assert.equal(wizard.spellChoices.bookChoice.maximumCircle,4);
 assert.deepEqual(pair.map(item=>item.level),[3,6]);
});

test('feat eligibility stays with the class while Constitution and proficiency see every previous level',()=>{
 const fighter=plan(mixed,8,raise('soldier'),{abilityIncreases:asi({con:1,str:1})});
 const rogue=plan(mixed,8,raise('scout'));
 assert.deepEqual(fighter.characterLevel,rogue.characterLevel);
 assert.deepEqual(fighter.proficiency,{before:3,after:4});
 assert.deepEqual(rogue.proficiency,fighter.proficiency);
 assert.equal(fighter.featChoice.id,'fighter:6:ability-score-improvement-or-feat');
 assert.equal(rogue.featChoice.id,'rogue:4:ability-score-improvement-or-feat');
 const rogueFive=plan([mixed[0],{...mixed[1],level:4}],9,raise('scout'));
 assert.equal(rogueFive.featChoice,null);
 assert.deepEqual(fighter.hitPoints,{
  method:'fixed',base:6,constitutionModifier:3,fromLevel:9,retroactive:8,maximumDelta:17,
 });
});

test('a late Fighter entry awards incremental hit points, not first-character-level maximum',()=>{
 const classes=[row('mage','wizard',3,'wizard-evocation')];
 const fighter=plan(classes,3,enter('fighter'));
 assert.deepEqual(fighter.classLevel,{before:0,after:1});
 assert.deepEqual(fighter.characterLevel,{before:3,after:4});
 assert.equal(fighter.classKey,null);
 assert.equal(fighter.hitPoints.maximumDelta,8);
 assert.equal(fighter.featChoice,null);
 assert.equal(fighter.spellcasting.before.classCircles.wizard,2);
 assert.deepEqual(fighter.spellcasting.after,fighter.spellcasting.before);
 assert.deepEqual(fighter.entry.training.fixed,['light-armor','medium-armor','shields','simple-weapons','martial-weapons']);
 assert.deepEqual(fighter.entry.warnings,[]);
 assert.equal(plan(classes,3,enter('fighter'),{hpMethod:'roll',hpRoll:1}).hitPoints.maximumDelta,3);
});

test('entry warnings preserve both the chosen target and facts for review',()=>{
 const classes=[row('artisan','artificer',3,'artificer-artillerist')];
 const review=plan(classes,3,enter('rogue'),{baseAbilityScores:{int:12,con:15,dex:13}});
 assert.equal(review.mode,'review');
 assert.deepEqual(review.entry.warnings,[{classId:'artificer',code:'below-minimum'}]);
 assert.deepEqual(review.entry.training.choices,[{kind:'skill',scope:'class'}]);
 assert.equal(review.hitPoints.maximumDelta,7);
 assert.deepEqual(review.spellcasting.after,review.spellcasting.before);
 assert.deepEqual(plan(classes,3,enter('artificer')),{mode:'manual',reason:'unsupported-entry'});
});

test('unconfirmed totals, rows, choices or missing Constitution do not produce guessed figures',()=>{
 assert.deepEqual(plan(pair,null,raise('mage')),{mode:'manual',reason:'character-level-unconfirmed'});
 assert.deepEqual(plan(pair,8,raise('mage')),{mode:'manual',reason:'character-level-unconfirmed'});
 assert.deepEqual(plan(pair,9,raise('wizard')),{mode:'manual',reason:'selected-class-unconfirmed'});
 assert.deepEqual(plan([row('mage','wizard',null)],6,raise('mage')),{mode:'manual',reason:'class-levels-unconfirmed'});
 assert.deepEqual(plan([pair[0],{...pair[1],key:'artisan'}],9,raise('artisan')),{mode:'manual',reason:'class-identities-ambiguous'});
 const unknownConstitution=plan(pair,9,raise('mage'),{baseAbilityScores:{...skills,con:null}});
 assert.equal(unknownConstitution.mode,'manual');
 assert.equal(unknownConstitution.reason,'constitution-unconfirmed');
 assert.equal(unknownConstitution.hitPoints,undefined);
 assert.equal(unknownConstitution.spellChoices.bookChoice.count,2);
 assert.equal(unknownConstitution.spellChoices.bookChoice.maximumCircle,4);
 assert.deepEqual(plan([row('mage','wizard',19),row('artisan','artificer',1)],20,raise('mage')),{mode:'manual',reason:'character-at-maximum'});
 const unverified=plan([row('soldier','fighter',2),row('mage','wizard',3)],5,raise('soldier'));
 assert.equal(unverified.mode,'review');
 assert.equal(unverified.spellcasting.before.classCircles.wizard,2);
 assert.equal(unverified.spellcasting.after,null);
 assert.equal(unverified.spellChoices,null);
});

test('Artificer feat milestones agree with every checked Tasha progression row',()=>{
 const source=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-artificer-start-and-progression.json',import.meta.url),'utf8'));
 const table=source.entries.find(entry=>entry.source.version.includes('таблица класса'));
 const lines=table.text.split('\n').filter(line=>/^\d+ \/ /u.test(line));
 assert.equal(lines.length,20);
 for(const line of lines){
  const level=Number(line.split(' / ')[0]);
  if(level<2)continue;
  const classes=[row('artisan','artificer',level-1,'artificer-armorer'),row('mage','wizard',1)];
  assert.equal(Boolean(plan(classes,level,raise('artisan')).featChoice),line.includes('Увеличение характеристик'),'Artificer '+level);
 }
});

test('the accepted ASI recalculates both class preparations and Constitution in the same version of the plan',()=>{
 const selected=plan(pair,9,raise('artisan'),{
  baseAbilityScores:{...skills,int:17},abilityIncreases:asi({int:1,con:1}),spellSources:[],
 });
 assert.deepEqual(selected.characterLevel,{before:9,after:10});
 assert.equal(selected.spellChoices.preparation.before.artificer.limit,4);
 assert.equal(selected.spellChoices.preparation.after.artificer.limit,6);
 assert.equal(selected.spellChoices.preparation.before.wizard.limit,9);
 assert.equal(selected.spellChoices.preparation.after.wizard.limit,10);
 assert.deepEqual(selected.hitPoints,{
  method:'fixed',base:5,constitutionModifier:3,fromLevel:8,retroactive:9,maximumDelta:17,
 });
});

test('preparation starts at Paladin two and an unknown casting ability leaves its own limit unknown',()=>{
 const classes=[row('paladin','paladin',1),row('cleric','cleric',4)];
 const ready=plan(classes,5,raise('paladin'),{spellSources:[],baseAbilityScores:{...skills,cha:null}});
 assert.deepEqual(Object.keys(ready.spellChoices.preparation.before),['cleric']);
 assert.equal(ready.spellChoices.preparation.after.cleric.limit,5);
 assert.equal(ready.spellChoices.preparation.after.paladin.limit,null);
 assert.equal(ready.spellChoices.preparation.after.paladin.overLimit,null);
 assert.equal(ready.spellChoices.preparation.after.paladin.ordinaryPrepared,0);
 assert.equal(plan(classes,5,raise('paladin'),{spellSources:[]}).spellChoices.preparation.after.paladin.limit,2);
});

test('class learning follows the new class’s own table from its first spellcasting level',()=>{
 const wizard=row('mage','wizard',5);
 const grouped=choice=>choice.spellChoices?.learning?.map(({kind,count,maximumCircle})=>[kind,count,maximumCircle]);
 assert.deepEqual(grouped(plan([wizard],5,enter('bard'))),[['cantrips',2,0],['known-spells',4,1]]);
 assert.deepEqual(grouped(plan([wizard],5,enter('sorcerer'))),[['cantrips',4,0],['known-spells',2,1]]);
 assert.deepEqual(grouped(plan([wizard],5,enter('cleric'))),[['cantrips',3,0]]);
 assert.deepEqual(grouped(plan([wizard],5,enter('druid'))),[['cantrips',2,0]]);
 assert.equal(grouped(plan([wizard],5,enter('ranger'))),undefined);
 assert.deepEqual(grouped(plan([wizard,row('hunter','ranger',1)],6,raise('hunter'))),[['known-spells',2,1]]);
 assert.deepEqual(grouped(plan([wizard,row('singer','bard',9)],14,raise('singer'))),[['cantrips',1,0]]);
 const manual=plan([wizard],5,enter('bard'),{baseAbilityScores:{...skills,con:null}});
 assert.equal(manual.mode,'manual');
 assert.deepEqual(grouped(manual),[['cantrips',2,0],['known-spells',4,1]]);
});

test('manual remains available with a complete snapshot and an unearned ASI never alters derived facts',()=>{
 assert.deepEqual(plan(pair,9,{kind:'manual'}),{mode:'manual',reason:'player-selected-manual'});
 assert.deepEqual(plan(pair,9,raise('mage'),{abilityIncreases:asi({con:2})}),{
  mode:'manual',reason:'step-has-no-ability-improvement',
 });
 assert.deepEqual(plan(pair,9,raise('artisan'),{abilityIncreases:asi({con:3})}),{
  mode:'manual',reason:'ability-improvement-unverified',
 });
});

test('multiclass preview publishes and enforces the hit die of each selected class',()=>{
 const options=[
  [raise('mage'),6],
  [raise('artisan'),8],
  [enter('paladin'),10],
  [enter('barbarian'),12],
 ];
 for(const [selection,hitDie] of options){
  const preview=plan(pair,9,selection);
  assert.equal(preview.hitDie,hitDie);
  const rolled=plan(pair,9,selection,{hpMethod:'roll',hpRoll:hitDie});
  assert.equal(rolled.hitDie,hitDie);
  assert.equal(rolled.hitPoints.base,hitDie);
  assert.throws(()=>plan(pair,9,selection,{hpMethod:'roll',hpRoll:hitDie+1}),new RegExp('до '+hitDie));
 }
});
