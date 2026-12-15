import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { previewClassSpellSourceStats } from '../scripts/rehearse-class-spell-origin-2014.mjs';
import { previewSpellcastingLevels } from '../scripts/rehearse-multiclass-spellcasting-2014.mjs';

const hold='srd51:2014:spell:hold-person';
const row=(classId,level,subclassId)=>Object.freeze({key:'origin-'+classId,classId,level,subclassId,confirmed:1});
const source=(key,classRow,state='prepared',extra={})=>Object.freeze({
 key,classKey:classRow.key,catalogId:hold,state,confirmed:1,...extra,
});
const wizard=row('wizard',3);
const warlock=row('warlock',3);
const scores=Object.freeze({int:18,wis:14,cha:12});
const known=Object.freeze([source('wizard-book',wizard),source('warlock-known',warlock,'known')]);
const plan=(sourceKey,extra={})=>previewClassSpellSourceStats({
 classes:[wizard,warlock],characterLevel:6,abilityScores:scores,sources:known,catalogId:hold,sourceKey,...extra,
});

test('one verified catalog spell can come from two classes with different DC and attack',()=>{
 const entries=JSON.parse(readFileSync(new URL('../catalog/srd51-class-spells.json',import.meta.url),'utf8')).classes;
 for(const classId of ['wizard','warlock']){
  assert.ok(entries[classId].some(item=>item.spellId===hold&&item.level===2));
 }
 const options=previewSpellcastingLevels([wizard,warlock]);
 assert.equal(options.shared.slots[1],2);
 assert.deepEqual(options.pact,{circle:2,count:2});
 assert.deepEqual(plan('wizard-book'),{
  sourceKey:'wizard-book',classKey:wizard.key,ability:'int',modifier:4,proficiency:3,
  dc:15,attack:7,manualDc:false,manualAttack:false,
 });
 assert.deepEqual(plan('warlock-known'),{
  sourceKey:'warlock-known',classKey:warlock.key,ability:'cha',modifier:1,proficiency:3,
  dc:12,attack:4,manualDc:false,manualAttack:false,
 });
 assert.equal(plan('warlock-known',{classes:[warlock,wizard],sources:[...known].reverse()}).dc,12);
});

test('class ability rules use the source subclass and the level that grants Spellcasting',()=>{
 const cases=[
  ['bard',1,null,'cha'],['cleric',1,null,'wis'],['druid',1,null,'wis'],
  ['paladin',2,null,'cha'],['ranger',2,null,'wis'],['sorcerer',1,null,'cha'],
  ['artificer',1,null,'int'],['fighter',3,'fighter-eldritch-knight','int'],
  ['rogue',3,'rogue-arcane-trickster','int'],
 ];
 for(const [classId,level,subclassId,ability] of cases){
  const origin=row(classId,level,subclassId);
  const extra={classes:[origin,wizard],characterLevel:3+level,sources:[source('test-source',origin)]};
  assert.equal(plan('test-source',extra)?.ability,ability,classId);
 }
 for(const [classId,level,subclassId] of [
  ['paladin',1,null],['ranger',1,null],['fighter',2,null],['rogue',3,'rogue-thief'],['fighter',3,null],
  ['monk',8,null],['barbarian',8,null],
 ]){
  const origin=row(classId,level,subclassId);
  const extra={classes:[origin,wizard],characterLevel:3+level,sources:[source('test-source',origin)]};
  assert.equal(plan('test-source',extra),null,classId);
 }
});

test('a zero manual DC belongs only to its own spell source and an unknown score is not zero',()=>{
 const inputs=[source('wizard-book',wizard,'prepared',{dcOverride:0}),known[1]];
 const saved=plan('wizard-book',{sources:inputs});
 assert.equal(saved.dc,0);
 assert.equal(saved.attack,7);
 assert.equal(saved.manualDc,true);
 assert.equal(plan('warlock-known',{sources:inputs}).dc,12);
 const unknown=plan('wizard-book',{sources:inputs,abilityScores:{int:null}});
 assert.equal(unknown.dc,0);
 assert.equal(unknown.attack,null);
 assert.equal(unknown.modifier,null);
 assert.equal(plan('warlock-known',{abilityScores:{cha:9}}).attack,2);
});

test('unverified sources, incompatible spell IDs, a library-only record and stale totals keep manual values',()=>{
 assert.equal(plan('unknown'),null);
 assert.equal(plan('wizard-book',{catalogId:'srd51:2014:spell:shield'}),null);
 assert.equal(plan('wizard-book',{sources:[...known,known[0]]}),null);
 assert.equal(plan('wizard-book',{sources:[{...known[0],classKey:null}]}),null);
 assert.equal(plan('wizard-book',{sources:[{...known[0],confirmed:0}]}),null);
 assert.equal(plan('wizard-book',{sources:[{...known[0],state:'book'}]}),null);
 assert.equal(plan('wizard-book',{sources:[{...known[0],dcOverride:'15'}]}),null);
 assert.equal(plan('wizard-book',{classes:[{...wizard,classId:['wizard']},warlock]}),null);
 assert.equal(plan('wizard-book',{characterLevel:5}),null);
});

test('source keys are unique per catalog card, as in the draft transfer', () => {
 const darkness='srd51:2014:spell:darkness';
 const secondCard={...known[1],catalogId:darkness};
 const bothCards=[...known,secondCard];
 assert.deepEqual(plan('warlock-known',{sources:bothCards}),plan('warlock-known'));
 assert.deepEqual(plan('warlock-known',{sources:bothCards,catalogId:darkness}),plan('warlock-known'));
 assert.equal(plan('warlock-known',{sources:[...bothCards,secondCard],catalogId:darkness}),null);
 assert.deepEqual(plan('warlock-known',{sources:[...bothCards,secondCard]}),plan('warlock-known'));
});
