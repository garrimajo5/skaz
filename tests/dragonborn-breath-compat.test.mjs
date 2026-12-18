import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { validateCharacterSheet } from '../server/character-sheet.mjs';
import { verifyFeatCounters } from '../server/class-feats.mjs';
import { openStore } from '../server/store.mjs';
import { validateTransfer } from '../server/transfer.mjs';

const counter = { id: 'my-original-breath', name: 'Выдох', current: 0, max: 1 };
const manual = { ruleset: '5e-2014', ancestry: 'Драконорождённый', className: 'Воин', subclass: '', level: 4, counters: [counter] };
const dragonbornBreath = { source: 'phb-2014-dragonborn', counterId: counter.id };
const bound = { ...manual, dragonbornBreath };
const command = store => {
  const { revision, context } = store.read();
  return { mutationId: randomUUID(), expectedRevision: revision, characterId: context.characterId };
};

test('an explicit source preserves the existing resource identity and rejects unknown or missing bindings', () => {
  assert.deepEqual(validateCharacterSheet(manual), manual);
  assert.deepEqual(validateCharacterSheet(bound), bound);
  assert.throws(() => validateCharacterSheet({ ...bound, dragonbornBreath: { ...dragonbornBreath, source: 'motm' } }), { status: 422 });
  assert.throws(() => validateCharacterSheet({ ...bound, counters: [] }), { status: 422 });
  assert.throws(() => verifyFeatCounters({ resources: [{ counterId: counter.id }] }, null, bound), { status: 422 });
  assert.throws(() => verifyFeatCounters(null, { slotBindings: [{ counterId: counter.id }] }, bound), { status: 422 });
});

test('an old sheet stays manual until the player binds its own counter and chooses both forms of rest', t => {
  const store=openStore(':memory:');
  t.after(()=>store.close());
  const unrelated={id:'other-manual-charge',name:'Талисман',max:2,current:1};
  store.saveCharacterSheet({...command(store),sheet:{...manual,counters:[counter,unrelated]}});
  assert.equal(store.read().featShortRestAvailable,undefined);
  const missing=store.read();
  assert.throws(()=>store.shortRestProfile(command(store)),{status:409});
  assert.deepEqual(store.read(),missing);

  const requested={...command(store),sheet:{...bound,counters:[counter,unrelated]}};
  assert.throws(()=>store.saveCharacterSheet({...requested,characterId:'wrong-hero-id'}),{status:409});
  assert.deepEqual(store.read(),missing);
  store.saveCharacterSheet(requested);
  assert.equal(store.saveCharacterSheet(requested).replayed,true);
  assert.equal(store.read().featShortRestAvailable,true);
  assert.deepEqual(store.read().characterSheet.counters,[counter,unrelated]);

  const short=command(store);
  store.shortRestProfile(short);
  assert.equal(store.shortRestProfile(short).replayed,true);
  assert.deepEqual(store.read().characterSheet.counters,[{...counter,current:1},unrelated]);

  const {context,revision}=store.read();
  const spend={mutationId:randomUUID(),expectedRevision:revision,context,
    resource:{kind:'counter',counterId:counter.id},delta:-1,before:1,maximum:1};
  store.changeResource(spend);
  assert.equal(store.changeResource(spend).replayed,true);
  assert.deepEqual(store.read().characterSheet.counters,[counter,unrelated]);

  const state=store.read().state;
  const rest={...command(store),label:'Длительный отдых',state:{...state,hp:state.maxHp,tempHp:0,concentration:null}};
  store.restProfile(rest);
  assert.equal(store.restProfile(rest).replayed,true);
  assert.deepEqual(store.read().characterSheet.counters,[{...counter,current:1},unrelated]);

  const unbound={...store.read().characterSheet,dragonbornBreath:null};
  store.saveCharacterSheet({...command(store),sheet:unbound});
  assert.equal(store.read().characterSheet.dragonbornBreath,undefined);
  assert.equal(store.read().featShortRestAvailable,undefined);
  assert.deepEqual(store.read().characterSheet.counters,[{...counter,current:1},unrelated]);
});

test('ordinary editing and v17 transfer preserve the explicit binding and spent state', t => {
  const store=openStore(':memory:'),receiver=openStore(':memory:');
  t.after(()=>{store.close();receiver.close();});
  store.saveCharacterSheet({...command(store),sheet:bound});
  const renamed={...manual,counters:[{...counter,name:'Медный выдох'}]};
  store.saveCharacterSheet({...command(store),sheet:renamed});
  assert.deepEqual(store.read().characterSheet,{...renamed,dragonbornBreath});
  assert.throws(()=>store.saveCharacterSheet({...command(store),sheet:{...renamed,counters:[]}}),{status:409});
  const file=store.exportActive(17);
  assert.deepEqual(validateTransfer(file).characterSheet,{...renamed,dragonbornBreath});
  assert.throws(()=>store.exportActive(16),{status:409});
  const older={...file,schemaVersion:16};
  delete older.characterBiography;
  assert.throws(()=>validateTransfer(older),{status:422});
  const {mutationId,expectedRevision}=command(receiver);
  const request={mutationId,expectedRevision,destination:'new-campaign',file};
  receiver.importActive(request);
  assert.equal(receiver.importActive(request).replayed,true);
  assert.deepEqual(receiver.read().characterSheet,{...renamed,dragonbornBreath});
  assert.equal(receiver.read().featShortRestAvailable,true);
});


test('the multiclass rest preview and command restore the same confirmed breath resource', t => {
  const store=openStore(':memory:',{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
  t.after(()=>store.close());
  const {campaignId,characterId}=store.read().context;
  store.access.apply({action:'bootstrap-owner',userId:'breath-test-owner',displayName:'Owner',campaignId,characterId});
  const owner=store.forUser('breath-test-owner','breath-test-view',{write:true});
  const other={id:'manual-second-breath',name:'Другое дыхание',current:0,max:2};
  owner.saveCharacterSheet({...command(owner),sheet:{...bound,className:'Воин / Волшебник',counters:[counter,other]}});
  owner.confirmMulticlass({...command(owner),version:1,classes:[{classId:'fighter',level:2},{classId:'wizard',level:2}],firstClassId:'fighter'});
  const rest={...command(owner),version:1,rest:'short-rest'};
  const wanted=[{counterId:counter.id,before:0,after:1}];
  const preview=owner.multiclassRestPlan(rest);
  assert.deepEqual(preview.featCharges,wanted);
  assert.deepEqual(owner.read().characterSheet.counters,[counter,other]);
  assert.deepEqual(owner.restMulticlass(rest).multiclassRest.changes,wanted);
  assert.equal(owner.restMulticlass(rest).replayed,true);
  assert.deepEqual(owner.read().characterSheet.counters,[{...counter,current:1},other]);
});
