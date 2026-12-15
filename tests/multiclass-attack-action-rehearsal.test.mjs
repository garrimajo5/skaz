import assert from 'node:assert/strict';
import test from 'node:test';
import { baseClassAttackActionMaximum } from '../server/class-progression.mjs';
import { previewAttackAction2014 } from '../scripts/rehearse-attack-action-2014.mjs';

const row=(classId,level,subclassId)=>({classId,level,confirmed:1,subclassId});
const plan=(classes,context={})=>previewAttackAction2014({classes,scope:'normal',...context});

test('each base grant uses class levels and Fighter progresses to four at class level 20',()=>{
 for(const classId of ['barbarian','monk','paladin','ranger']){
  assert.equal(baseClassAttackActionMaximum(classId,4),1);
  assert.equal(baseClassAttackActionMaximum(classId,5),2);
  assert.equal(baseClassAttackActionMaximum(classId,20),2);
 }
 const boundaries=[[4,1],[5,2],[10,2],[11,3],[19,3],[20,4]];
 for(const [level,maximum] of boundaries){
  assert.equal(plan([row('fighter',level)]).extraAttackLimit,maximum);
 }
 assert.equal(plan([row('fighter',4),row('rogue',7)]).extraAttackLimit,1);
});

test('grants are alternatives whose attack count never adds together',()=>{
 const classes=[row('fighter',11),row('ranger',5),row('paladin',4)];
 const result=plan(classes);
 assert.equal(result.extraAttackLimit,3);
 assert.deepEqual(result.options,[{source:'fighter',attacks:3},{source:'ranger',attacks:2}]);
 assert.deepEqual(plan([...classes].reverse()),result);
 assert.deepEqual(plan(classes,{scope:'one-weapon'}),{scope:'one-weapon',extraAttackLimit:1,options:[],unknown:[]});
 assert.equal(plan(classes,{scope:'reaction'}),null);
});

test('Thirsting Blade applies only to a qualifying pact weapon and never stacks with Extra Attack',()=>{
 const warlock=[row('warlock',5),row('fighter',4)];
 assert.deepEqual(plan(warlock,{pactWeapon:true,hasThirstingBlade:true}).options,[
  {source:'thirsting-blade',attacks:2,requiresPactWeapon:true},
 ]);
 assert.equal(plan(warlock,{pactWeapon:false,hasThirstingBlade:true}).extraAttackLimit,1);
 assert.equal(plan(warlock,{pactWeapon:true,hasThirstingBlade:false}).extraAttackLimit,1);
 assert.deepEqual(plan(warlock,{hasThirstingBlade:true}).unknown,[
  {classId:'warlock',code:'pact-weapon-unverified'},
 ]);
 assert.deepEqual(plan(warlock,{pactWeapon:true}).unknown,[
  {classId:'warlock',code:'invocation-unverified'},
 ]);
 assert.equal(plan(warlock,{pactWeapon:true}).extraAttackLimit,null);
 assert.equal(plan([row('warlock',4),row('fighter',5)],{pactWeapon:true,hasThirstingBlade:true}),null);
 for(const maximum of [2,3]){
  const fighter=maximum===2?5:11;
  assert.deepEqual(plan([row('warlock',5),row('fighter',fighter)],{hasThirstingBlade:true}),{
   scope:'normal',extraAttackLimit:maximum,options:[{source:'fighter',attacks:maximum}],unknown:[],
  });
 }
});

test('verified Bard and Artificer subclasses grant attacks at their own milestones',()=>{
 for(const [classId,level,subclassIds] of [
  ['bard',6,['bard-valor','bard-swords']],
  ['artificer',5,['artificer-armorer','artificer-battle-smith']],
 ]){
  for(const subclassId of subclassIds){
   assert.equal(plan([row(classId,level-1,subclassId),row('rogue',5)]).extraAttackLimit,1);
   assert.deepEqual(plan([row(classId,level,subclassId),row('rogue',5)]).options,[{source:subclassId,attacks:2}]);
  }
 }
 for(const subtype of ['artificer-artillerist','artificer-alchemist']){
  assert.equal(plan([row('artificer',5,subtype),row('rogue',5)]).extraAttackLimit,1);
 }
 assert.equal(plan([row('artificer',3,'artificer-artillerist'),row('wizard',6,'wizard-evocation')]).extraAttackLimit,1);
});

test('Bladesinging remains its own alternative with a cantrip replacement',()=>{
 const classes=[row('fighter',11),row('wizard',6,'wizard-bladesinging')];
 assert.equal(plan(classes).extraAttackLimit,3);
 assert.deepEqual(plan(classes).options,[
  {source:'fighter',attacks:3},
  {source:'wizard-bladesinging',attacks:2,replaceOneWithCantrip:true,sourceEdition:'TCE-2020-5e-2014'},
 ]);
 assert.deepEqual(plan(classes,{scope:'one-weapon'}).options,[]);
});

test('an unverified alternative cannot hide an equal or larger confirmed Extra Attack',()=>{
 assert.deepEqual(plan([row('fighter',5),row('wizard',6)]),{
  scope:'normal',extraAttackLimit:2,options:[{source:'fighter',attacks:2}],
  unknown:[{classId:'wizard',code:'subclass-unverified'}],
 });
 assert.deepEqual(plan([row('fighter',11),row('wizard',6)]),{
  scope:'normal',extraAttackLimit:3,options:[{source:'fighter',attacks:3}],
  unknown:[{classId:'wizard',code:'subclass-unverified'}],
 });
 assert.deepEqual(plan([row('fighter',4),row('wizard',6)]),{
  scope:'normal',extraAttackLimit:null,options:[],unknown:[{classId:'wizard',code:'subclass-unverified'}],
 });
});

test('unverified or contradictory class compositions preserve a manual decision',()=>{
 for(const classes of [[],Array(1),[row('custom',1)],[row('fighter',1),row('fighter',2)],
  [row('fighter',17),row('warlock',4)],[row('fighter',null)],[{...row('fighter',12),confirmed:0}]]){
  assert.equal(plan(classes),null);
 }
});

test('the Extra Attack limit excludes contextual attacks such as Dread Ambusher',()=>{
 const snapshot=plan([row('ranger',5,'ranger-gloom-stalker'),row('fighter',2)]);
 assert.deepEqual(snapshot,{
  scope:'normal',extraAttackLimit:2,options:[{source:'ranger',attacks:2}],unknown:[],
 });
 assert.equal(Object.hasOwn(snapshot,'maximum'),false);
});
