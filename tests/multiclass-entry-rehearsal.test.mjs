import assert from 'node:assert/strict';
import test from 'node:test';
import { multiclassEntryRequirements, previewMulticlassEntry } from '../server/multiclass-entry.mjs';

const preview = (classIds,targetClassId,baseAbilityScores)=>previewMulticlassEntry({classIds,targetClassId,baseAbilityScores});

test('each of the 13 classes checks the required score at the 12/13 boundary',()=>{
 const full = {str:13,dex:13,int:13,wis:13,cha:13};
 for(const [classId,low] of [
  ['artificer',{int:12}],['barbarian',{str:12}],['bard',{cha:12}],
  ['cleric',{wis:12}],['druid',{wis:12}],['fighter',{str:12,dex:12}],
  ['monk',{dex:12}],['paladin',{cha:12}],['ranger',{wis:12}],
  ['rogue',{dex:12}],['sorcerer',{cha:12}],['warlock',{cha:12}],['wizard',{int:12}],
 ]){
  const current = classId==='wizard'?'bard':'wizard';
  assert.deepEqual(preview([current],classId,full).warnings,[],classId);
  assert.deepEqual(preview([current],classId,{...full,...low}).warnings
   .filter(row=>row.classId===classId),[{classId,code:'below-minimum'}],classId);
 }
});

test('a sufficient Fighter alternative resolves an unknown score',()=>{
 assert.deepEqual(preview(['wizard'],'fighter',{int:13,dex:13}).warnings,[]);
 assert.deepEqual(preview(['wizard'],'fighter',{int:13,str:13,dex:12}).warnings,[]);
 const result=preview(['wizard'],'fighter',{int:13,str:12,dex:null});
 assert.deepEqual(result.warnings,[{classId:'fighter',code:'unknown'}]);
 assert.deepEqual(result.prerequisites[1].alternatives,[
  [{ability:'str',minimum:13,score:12}],[{ability:'dex',minimum:13,score:null}],
 ]);
});

test('one known failure resolves an AND in both orders, and one unknown prevents claiming success',()=>{
 for(const scores of [{dex:12},{wis:12}]){
  assert.deepEqual(preview(['wizard'],'monk',{int:13,...scores}).warnings,[{classId:'monk',code:'below-minimum'}]);
 }
 assert.deepEqual(preview(['wizard'],'monk',{int:13,dex:13}).warnings,[{classId:'monk',code:'unknown'}]);
 assert.deepEqual(preview(['wizard'],'monk',{int:13,dex:13,wis:13}).warnings,[]);
 assert.deepEqual(preview(['wizard'],'paladin',{int:13,str:12,cha:13}).warnings,[{classId:'paladin',code:'below-minimum'}]);
 assert.deepEqual(preview(['wizard'],'ranger',{int:13,dex:12,wis:13}).warnings,[{classId:'ranger',code:'below-minimum'}]);
});

test('check each confirmed earlier class and the new one separately',()=>{
 assert.deepEqual(preview(['wizard','paladin'],'rogue',{int:12,str:13,cha:13,dex:14}).warnings,[
  {classId:'wizard',code:'below-minimum'},
 ]);
 assert.deepEqual(preview(['wizard','paladin'],'rogue',{int:13,str:13,dex:12}).warnings,[
  {classId:'paladin',code:'unknown'},{classId:'rogue',code:'below-minimum'},
 ]);
 for(const [previous,target] of [['wizard','artificer'],['artificer','wizard']]){
  assert.deepEqual(preview([previous],target,{int:12}).warnings,[
   {classId:previous,code:'below-minimum'},{classId:target,code:'below-minimum'},
  ]);
  assert.deepEqual(preview([previous],target,{int:13}).warnings,[]);
 }
});

test('warnings return only late-class training, without starting saves, skill picks or gear',()=>{
 const result=preview(['wizard'],'artificer',{int:12});
 assert.equal(result.warnings.length,2);
 assert.deepEqual(result.training,{
  fixed:['light-armor','medium-armor','shields','thieves-tools','tinkers-tools'],choices:[],notices:[],
 });
 assert.deepEqual(preview(['wizard'],'fighter',{int:13,str:13}).training.fixed,[
  'light-armor','medium-armor','shields','simple-weapons','martial-weapons',
 ]);
 assert.deepEqual(preview(['artificer'],'wizard',{int:13}).training,{fixed:[],choices:[],notices:[]});
 assert.deepEqual(preview(['wizard'],'sorcerer',{int:13,cha:13}).training,{fixed:[],choices:[],notices:[]});
});

test('preserves choice scope for Bard, Ranger and Rogue and the Druid notice',()=>{
 const scores={int:13,cha:13,wis:13,dex:13};
 assert.deepEqual(preview(['wizard'],'bard',scores).training,{
  fixed:['light-armor'],choices:[{kind:'skill',scope:'any'},{kind:'instrument',scope:'musical'}],notices:[],
 });
 for(const target of ['ranger','rogue']){
  assert.deepEqual(preview(['wizard'],target,scores).training.choices,[{kind:'skill',scope:'class'}]);
 }
 assert.deepEqual(preview(['wizard'],'druid',scores).training,{
  fixed:['light-armor','medium-armor','shields'],choices:[],notices:['druid-metal-armor-and-shields'],
 });
});

test('each remaining training record matches the late-class rules',()=>{
 const scores={int:13,str:13,dex:13,wis:13,cha:13};
 const examples = {
  barbarian:['shields','simple-weapons','martial-weapons'],
  cleric:['light-armor','medium-armor','shields'],
  monk:['simple-weapons','shortswords'],
  paladin:['light-armor','medium-armor','shields','simple-weapons','martial-weapons'],
  ranger:['light-armor','medium-armor','shields','simple-weapons','martial-weapons'],
  rogue:['light-armor','thieves-tools'],
  warlock:['light-armor','simple-weapons'],
 };
 for(const [target,fixed] of Object.entries(examples)){
  assert.deepEqual(preview(['wizard'],target,scores).training.fixed,fixed,target);
 }
});

test('unknown scores stay unknown, while malformed data and existing-class steps have no entry preview',()=>{
 assert.equal(preview(['wizard'],'bard').prerequisites[0].state,'unknown');
 for(const ids of [[],['wizard','wizard'],['custom'],[['wizard']],Array(1),['wizard','bard']]){
  assert.equal(preview(ids,'bard',{int:13,cha:13}),null);
 }
 assert.equal(preview(['wizard'],'toString',{int:13}),null);
 for(const dex of [0,31,12.5,'13']){
  assert.equal(preview(['wizard'],'rogue',{int:13,dex}),null);
 }
});

test('results can be edited without changing rules or the confirmed input',()=>{
 const ids=Object.freeze(['wizard']);
 const scores=Object.freeze({int:13,cha:13});
 const result=preview(ids,'bard',scores);
 result.prerequisites[0].alternatives[0][0].minimum=20;
 result.training.fixed.pop();
 result.training.choices[0].scope='class';
 const fresh=preview(ids,'bard',scores);
 assert.deepEqual(fresh.warnings,[]);
 assert.equal(fresh.prerequisites[0].alternatives[0][0].minimum,13);
 assert.deepEqual(fresh.training.fixed,['light-armor']);
 assert.equal(fresh.training.choices[0].scope,'any');
});
test('the chooser returns the same prerequisites as the selected entry plan',()=>{
 const rows=[{classId:'wizard',level:3,confirmed:1},{classId:'artificer',level:2,confirmed:1}];
 const scores={str:12,dex:13,int:13,wis:null,cha:12};
 const candidates=['wizard','fighter','monk','paladin'];
 const result=multiclassEntryRequirements(rows,5,scores,candidates);
 assert.deepEqual(Object.keys(result),['fighter','monk','paladin']);
 for(const [target,rows] of Object.entries(result)){
  assert.deepEqual(rows,preview(['wizard','artificer'],target,scores).prerequisites);
 }
 assert.deepEqual(multiclassEntryRequirements(rows,6,scores,candidates),{});
 assert.deepEqual(multiclassEntryRequirements([{...rows[0],confirmed:0},rows[1]],5,scores,candidates),{});
 assert.equal(multiclassEntryRequirements(rows,5,undefined,candidates).monk[2].state,'unknown');
});
