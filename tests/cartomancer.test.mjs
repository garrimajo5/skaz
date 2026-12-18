import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {startupOptions} from '../server/startup.mjs';
import {previewClassLevel} from '../server/class-progression.mjs';
import {templateStats} from '../server/character-stats.mjs';
import {cartomancerFeatId} from '../server/cartomancer.mjs';

const command=(store,extra)=>({
  mutationId:randomUUID(),expectedRevision:store.read().revision,
  characterId:store.read().context.characterId,...extra,
});

function confirmRest(store){
  const {state}=store.read();
  const request=command(store,{label:'Длительный отдых',state:{...state,hp:state.maxHp,tempHp:0,concentration:null}});
  const response=store.restProfile(request);
  assert.equal(response.cartomancer.restId,request.mutationId);
  assert.equal(store.restProfile(request).replayed,true);
  return response.cartomancer.restId;
}

test('Cartomancer uses only one card for a confirmed rest and carries expended state into v17',t=>{
  const store=openStore(':memory:',{classAdvancement:true,featWrites:true,cartomancerWrites:true});
  t.after(()=>store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const feats=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
  store.catalog.importEntries(feats,{apply:true,withBundledLinks:true});
  store.saveCharacterSheet(command(store,{sheet:{ruleset:'5e-2014',ancestry:'',className:'wizard',
    subclass:'',level:3,counters:[]}}));
  store.saveCharacterStats(command(store,{stats:templateStats}));
  const plan=previewClassLevel({classId:'wizard',fromLevel:3,toLevel:4,constitution:13});
  const choices={'wizard:4:ability-score-improvement-or-feat':{feat:{catalogId:cartomancerFeatId,agreedWithGm:false}}};
  choices['wizard:4:spellbook-spells']=['srd51:2014:spell:misty-step','srd51:2014:spell:mirror-image'];
  choices['wizard:4:cantrips']=['srd51:2014:spell:light'];
  store.advanceCharacter(command(store,{classId:'wizard',fromLevel:3,hpMethod:'fixed',hpRoll:null,choices,
    reviewedFeatures:plan.requiresFeatureReview}));
  const open=(action,restId,extra)=>store.changeCartomancer(command(store,{action,restId,...extra}));
  const pick=(restId,spellId,extra)=>open('prepare',restId,{classId:'wizard',spellId,
    agreedWithGm:false,replaceActive:false,...extra});
  const suggestion='srd51:2014:spell:suggestion';
  const shield='srd51:2014:spell:shield';
  assert.equal(store.read().cartomancer.restId,null);
  assert.throws(()=>pick(randomUUID(),suggestion),{status:409});
  store.update(command(store,{label:'Длительный отдых',state:store.read().state}));
  assert.equal(store.read().cartomancer.canPrepare,false);

  const firstRest=confirmRest(store);
  assert.deepEqual(pick(firstRest,suggestion).cartomancer.card.warnings,[]);
  assert.deepEqual(store.cartomancerPreview(new URLSearchParams({classId:'wizard',spellId:shield})).warnings,['casting-time']);
  const balance=store.read().state.slots;
  const book=store.read().spellbook;
  const cast=command(store,{action:'use',restId:firstRest});
  assert.equal(store.changeCartomancer(cast).cartomancer.card.status,'used');
  assert.equal(store.changeCartomancer(cast).replayed,true);
  assert.throws(()=>open('use',firstRest),{status:409});
  assert.throws(()=>pick(firstRest,shield),{status:409});
  assert.deepEqual(store.read().state.slots,balance);
  assert.deepEqual(store.read().spellbook,book);

  const transfer=file=>store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file});
  let exported=store.exportActive(17);
  assert.ok(exported.catalog.entries.some(row=>row.id===suggestion));
  assert.throws(()=>transfer({...exported,characterSheet:{...exported.characterSheet,cartomancer:{
      ...exported.characterSheet.cartomancer,origin:randomUUID()}}}),{status:422});
  assert.throws(()=>transfer({...exported,catalog:{...exported.catalog,entries:exported.catalog.entries.filter(row=>row.id!==suggestion)}}),{status:422});
  const original=store.read().context.characterId;
  const copy=transfer(exported);
  assert.notEqual(copy.context.characterId,original);
  assert.equal(copy.cartomancer.card.status,'used');
  assert.equal(copy.cartomancer.canPrepare,false);
  assert.equal(open('undo',firstRest).cartomancer.card.status,'ready');

  const secondRest=confirmRest(store);
  assert.equal(store.read().cartomancer.card.restId,firstRest);
  assert.throws(()=>pick(secondRest,shield),{status:409});
  const replacement=pick(secondRest,shield,{replaceActive:true,agreedWithGm:true});
  assert.deepEqual(replacement.cartomancer.card.warnings,['casting-time']);
  assert.equal(replacement.cartomancer.card.agreedWithGm,true);
  assert.equal(open('expire',secondRest).cartomancer.card.status,'expired');
  assert.throws(()=>open('use',secondRest),{status:409});
  assert.equal(open('undo',secondRest).cartomancer.card.status,'ready');
  assert.equal(open('expire',secondRest).cartomancer.card.status,'expired');
  exported=store.exportActive(17);
  assert.equal(exported.characterSheet.cartomancer.card.status,'expired');
  assert.throws(()=>store.exportActive(16),{status:409});
});

test('Cartomancer configuration requires saved feat and profile support',()=>{
  assert.throws(()=>startupOptions({database:':memory:',cartomancerWrites:'1'}),/SKAZ_CARTOMANCER_WRITES/u);
  assert.equal(startupOptions({database:':memory:',cartomancerWrites:'1',featWrites:'1',
    classAdvancement:'1'}).cartomancerWrites,true);
  const store=openStore(':memory:',{classAdvancement:true,featWrites:true});
  try{
    assert.throws(()=>store.changeCartomancer(command(store,{action:'use',restId:randomUUID()})),{status:403});
  }finally{store.close();}
});
