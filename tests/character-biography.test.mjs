import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';

const command=(view,fields)=>({
  mutationId:randomUUID(),expectedRevision:view.read().revision,characterId:view.read().context.characterId,...fields,
});

test('sheet blocks save once together, reject invalid siblings and preserve unrelated fields',()=>{
 const store=openStore(':memory:');
 try{
  store.saveCharacterBiography(command(store,{changes:{appearance:'Плащ',goals:'Башня'}}));
  const stats={abilities:{str:9,dex:15,con:12,int:31,wis:14,cha:12},armorClass:15,initiative:2,speed:30};
  const write=command(store,{changes:{goals:' ',backstory:' Мост '},stats});
  for(const invalid of [{changes:{}},{changes:{backstory:'a',bogus:'x'}},{changes:{goals:'',ideals:'а'.repeat(4001)}},
    {changes:{goals:''},stats:{...stats,speed:-1}},{changes:[],stats},{changes:{},stats:null}]){
   assert.throws(()=>store.saveCharacterBiography(command(store,invalid)),{status:422});
  }
  assert.equal(store.read().revision,write.expectedRevision);
  assert.equal(store.read().characterBiography.goals,'Башня');
  const result=store.saveCharacterBiography(write);
  assert.equal(result.revision,write.expectedRevision+1);
  assert.deepEqual(result.characterBiography,{appearance:'Плащ',backstory:'Мост'});
  assert.equal(result.characterStats.abilities.int,31);
  assert.equal(store.saveCharacterBiography(write).replayed,true);
  assert.throws(()=>store.saveCharacterBiography({...write,mutationId:randomUUID()}),{status:409});
  assert.throws(()=>store.saveCharacterBiography({...write,changes:{goals:'Башня'}}),{status:409});
 }finally{store.close();}
});

test('character biography survives resource writes and preserves an exact replay',()=>{
  const store=openStore(':memory:');
  try{
    const initial=store.read();
    const write=command(store,{field:'backstory',value:' Из башни.\r\nС новой строки. '});
    const first=store.saveCharacterBiography(write);
    assert.deepEqual(first.characterBiography,{backstory:'Из башни.\nС новой строки.'});
    assert.equal(first.revision,initial.revision+1);
    assert.deepEqual(first.state,initial.state,'biography does not alter other character or campaign state');
    assert.equal(store.saveCharacterBiography(write).replayed,true);
    assert.equal(store.read().revision,first.revision);
    assert.throws(()=>store.saveCharacterBiography({...write,value:'changed'}),{status:409});
    assert.throws(()=>store.saveCharacterBiography(command(store,{characterId:'different-hero',field:'goals',value:'Текст'})),{status:409});
    assert.throws(()=>store.saveCharacterBiography(command(store,{field:'constructor',value:'Текст'})),{status:422});
    assert.throws(()=>store.saveCharacterBiography(command(store,{field:'goals',value:'а'.repeat(4001)})),{status:422});
    const active=store.read();
    store.update({mutationId:randomUUID(),expectedRevision:active.revision,label:'Проверка хитов',state:{...active.state,hp:20}});
    assert.deepEqual(store.read().characterBiography,first.characterBiography);
    assert.throws(()=>store.exportActive(16),{status:409});
    const file=store.exportActive(17);
    store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file});
    assert.notEqual(store.read().context.characterId,initial.context.characterId);
    assert.deepEqual(store.read().characterBiography,first.characterBiography);
    assert.deepEqual(store.saveCharacterBiography(command(store,{field:'backstory',value:'  '})).characterBiography,{});
  }finally{store.close();}
});

test('a scoped biography uses the same write rights and transfers with multiclass history',()=>{
  const store=openStore(':memory:',{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
  try{
    const {campaignId,characterId}=store.read().context;
    store.access.apply({action:'bootstrap-owner',userId:'synthetic-bio',displayName:'Вымышленная проверка',campaignId,characterId});
    const viewer=store.forUser('synthetic-bio','bio-reviewer');
    const writer=store.forUser('synthetic-bio','bio-editor',{write:true});
    const write=command(writer,{field:'goals',value:'Восстановить мост'});
    assert.throws(()=>viewer.saveCharacterBiography(write),{status:403});
    writer.saveCharacterSheet(command(writer,{sheet:{ruleset:'5e-2014',ancestry:'',className:'Изобретатель 3 / Волшебник 6',subclass:'',level:9,counters:[]}}));
    writer.confirmMulticlass(command(writer,{version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:'artificer'}));
    writer.saveCharacterBiography(command(writer,{field:'goals',value:'Восстановить мост'}));
    const file=writer.exportActive('with-multiclass');
    assert.equal(file.game.schemaVersion,17);
    writer.importActive({mutationId:randomUUID(),expectedRevision:writer.read().revision,destination:'new-campaign',file});
    assert.deepEqual(writer.read().characterBiography,{goals:'Восстановить мост'});
    assert.deepEqual(writer.read().multiclassProfile.classes.map(row=>row.level).sort(),[3,6]);
    assert.equal(viewer.read().context.characterId,characterId);
  }finally{store.close();}
});

test('campaign memory v17 previews and restores textual character sections',()=>{
  const store=openStore(':memory:',{campaignPeople:true});
  try{
    store.saveCharacterBiography(command(store,{field:'alignment',value:'Нейтральное'}));
    const file=store.exportActive('campaign-memory');
    assert.equal(file.game.schemaVersion,17);
    const model=readFileSync(new URL('../client/campaign-people-model.js',import.meta.url),'utf8');
    const preview=vm.runInNewContext(model+'\nSkazCampaignModel.transferPreview(file)',{file});
    assert.equal(preview?.hero,file.game.state.profile.name);
    assert.equal(preview?.people,0);
    const result=store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file});
    assert.deepEqual(result.characterBiography,{alignment:'Нейтральное'});
  }finally{store.close();}
});
