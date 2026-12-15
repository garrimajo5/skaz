import assert from 'node:assert/strict';
import test from 'node:test';
import { classResourceMaximums, resizeManagedResource } from '../server/class-progression.mjs';
import { previewSharedChannelDivinity, previewUnarmoredDefenseSource } from '../scripts/rehearse-multiclass-features-2014.mjs';

const channel=(clericLevel,paladinLevel)=>previewSharedChannelDivinity({clericLevel,paladinLevel});

test('one Channel Divinity pool retains effects from both classes',()=>{
 for(const [clericLevel,paladinLevel,maximum,effectClassIds] of [
  [1,2,0,[]],[2,2,1,['cleric']],[1,3,1,['paladin']],[2,3,1,['cleric','paladin']],
  [5,4,1,['cleric','paladin']],[6,4,2,['cleric','paladin']],[17,3,2,['cleric','paladin']],
  [18,2,3,['cleric']],
 ]){
  assert.deepEqual(channel(clericLevel,paladinLevel),{maximum,effectClassIds});
 }
 assert.equal(channel(null,3),null);
 assert.equal(channel(18,3),null);
});

test('existing single-class Channel Divinity maxima and recovery stay the same',()=>{
 const abilities={str:13,dex:13,con:13,int:13,wis:13,cha:13};
 for(const [classId,level,maximum] of [
  ['cleric',1,0],['cleric',2,1],['cleric',5,1],['cleric',6,2],['cleric',17,2],['cleric',18,3],
  ['paladin',2,0],['paladin',3,1],['paladin',20,1],
 ]){
  const resource=classResourceMaximums(classId,level,abilities).find(o=>o.id==='class-'+classId+'-channel');
  assert.equal(resource?.max??0,maximum,classId+' '+level);
  if(resource)assert.equal(resource.recovery,'short-rest');
  assert.equal(channel(classId==='cleric'?level:0,classId==='paladin'?level:0).maximum,maximum);
 }
});

test('Unarmored Defense keeps the first acquired class source in either order',()=>{
 for(const firstSource of ['barbarian','monk']){
  assert.deepEqual(previewUnarmoredDefenseSource({hasBarbarian:true,hasMonk:true,firstSource}),{
   state:'known',classId:firstSource,
  });
 }
 assert.deepEqual(previewUnarmoredDefenseSource({hasBarbarian:true,hasMonk:true}),{state:'unknown',classId:null});
 assert.deepEqual(previewUnarmoredDefenseSource({hasBarbarian:true,hasMonk:false}),{state:'known',classId:'barbarian'});
 assert.deepEqual(previewUnarmoredDefenseSource({hasBarbarian:false,hasMonk:false}),{state:'absent',classId:null});
});

test('adding a Channel Divinity effect preserves the spent use and cleric 6 raises only the maximum',()=>{
 const spent={current:0,max:1};
 const withPaladin=resizeManagedResource(spent,channel(5,3).maximum);
 assert.deepEqual(withPaladin,{current:0,max:1});
 assert.deepEqual(resizeManagedResource(withPaladin,channel(6,3).maximum),{current:1,max:2});
});
