import { startupOptions } from '../server/startup.mjs';
import test from 'node:test';
import Rules from '../client/profile-rules.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { previewClassLevel } from '../server/class-progression.mjs';
import { advancementView } from '../server/class-advancement-view.mjs';
import { advancementFeatOptions, allocateFeatCounters, featCounterRecovery, multiclassFeatOptions, resizeFeatCounters } from '../server/class-feats.mjs';

const grapplerId = 'legacy:2014:mechanic:feat-grappler';
const luckyId = 'legacy:2014:mechanic:feat-lucky';
const fadeAwayId = 'legacy:2014:mechanic:feat-fade-away';
const woodElfMagicId = 'legacy:2014:mechanic:feat-wood-elf-magic';
const telepathicId = 'legacy:2014:mechanic:feat-telepathic';
const chromaticDragonId = 'legacy:2014:mechanic:feat-gift-of-chromatic-dragon';
const gemDragonId = 'legacy:2014:mechanic:feat-gift-of-gem-dragon';
const metallicDragonId = 'legacy:2014:mechanic:feat-gift-of-metallic-dragon';
const readPack = name => JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8'));
const featPack = readPack('legacy-2014-phb-feats-first.json');
const install = store => store.catalog.importEntries(featPack, { apply: true, withBundledLinks: true });
const header = store => ({ mutationId: randomUUID(), expectedRevision: store.read().revision, characterId: store.read().context.characterId });
const lookup = store => id => store.catalog.lookup(new URLSearchParams({ id })).entry;

function prepare(store) {
  store.saveCharacterStats({ ...header(store), stats: { ...templateStats, abilities: { ...templateStats.abilities, str: 10 } } });
  store.saveCharacterSheet({ ...header(store), sheet: { ruleset: '5e-2014', ancestry: '', className: 'fighter', subclass: '', level: 5, counters: [] } });
}

function advancement(store, selected) {
  const snapshot = store.read();
  const classId = snapshot.advancement?.classId || 'fighter';
  const fromLevel = snapshot.characterSheet.level;
  const toLevel = fromLevel + 1;
  const plan = previewClassLevel({ classId, fromLevel, toLevel, constitution: snapshot.characterStats.abilities.con });
  return { ...header(store), classId, fromLevel, hpMethod: 'fixed', hpRoll: null,
    choices: selected ? { [classId + ':' + toLevel + ':ability-score-improvement-or-feat']: selected } : {},
    reviewedFeatures: plan.requiresFeatureReview };
}

test('zero HP rest requires explicit intent, binds the chosen character and restores linked charges once',t=>{
  const store=openStore(':memory:',{classAdvancement:true,featWrites:true,featCounterWrites:true});
  t.after(()=>store.close());
  prepare(store);install(store);
  const saved=store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}}));
  const counter=saved.characterSheet.counters.find(c=>c.id===saved.classFeats[0].chargeCounterId);
  const manual={id:'manual-luck-points',name:'Удача игрока',current:1,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...saved.characterSheet,counters:[manual,{...counter,current:0}]}});
  const setHealth=(hp,status)=>{
    const {revision,state}=store.read();
    store.update({mutationId:randomUUID(),expectedRevision:revision,label:'Подготовка',state:{
      ...state,hp,tempHp:0,concentration:null,deathSaves:{successes:0,failures:status==='dead'?3:0,status}}});
  };
  const rest=()=>{
    const {state}=store.read();
    return {...header(store),zeroHpRest:true,label:'Длительный отдых',state:{
      ...state,hp:state.maxHp,tempHp:0,concentration:null,deathSaves:{successes:0,failures:0,status:'alive'}}};
  };
  const refuse=(cmd,code=409)=>{
    const before=store.read();
    assert.throws(()=>store.restProfile(cmd),err=>err.status===code);
    const after=store.read();
    assert.equal(after.revision,before.revision);
    assert.deepEqual(after.state,before.state);
    assert.deepEqual(after.characterSheet,before.characterSheet);
  };
  setHealth(1,'alive');
  refuse(rest());
  setHealth(0,'dead');
  refuse(rest());
  setHealth(0,'dying');
  const stale=rest();
  setHealth(0,'stable');
  refuse(stale);
  const command=rest();
  const {zeroHpRest,...ordinary}=command;
  refuse(ordinary);
  refuse({...command,zeroHpRest:false},422);
  refuse({...command,zeroHpRest:'true'},422);
  refuse({...command,characterId:randomUUID()});
  refuse({...command,state:{...command.state,hp:1}});
  const result=store.restProfile(command);
  assert.equal(result.state.hp,result.state.maxHp);
  assert.equal(result.state.deathSaves.status,'alive');
  assert.deepEqual(result.characterSheet.counters,[manual,{...counter,current:counter.max}]);
  assert.equal(store.restProfile(command).replayed,true);
  assert.equal(store.read().revision,command.expectedRevision+1);
  refuse(ordinary);
});

test('fixed feat maximum is advisory through replay, advancement, transfer and rest',t=>{
  const create=()=>openStore(':memory:',{classAdvancement:true,featWrites:true,featCounterWrites:true});
  const store=create(),receiver=create();
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  install(store);
  const saved=store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}}));
  const [{chargeCounterId:counterId}]=saved.classFeats;
  const manual={id:'manual-luck-points',name:'Удача игрока',current:1,max:2};
  const linked={...saved.characterSheet.counters.find(c=>c.id===counterId),name:'Мой запас',current:0,max:5};
  const update={...header(store),sheet:{...saved.characterSheet,counters:[manual,linked]}};
  store.saveCharacterSheet(update);
  assert.equal(store.saveCharacterSheet(update).replayed,true);
  store.advanceCharacter(advancement(store));
  const file=store.exportActive(17);
  const imported=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(imported.characterSheet.counters,[manual,linked]);
  assert.deepEqual(featCounterRecovery(imported,'short-rest'),[]);
  const rest={...header(receiver),label:'Длительный отдых',state:{...imported.state,hp:imported.state.maxHp,tempHp:0,concentration:null}};
  const rested=receiver.restProfile(rest);
  assert.deepEqual(rested.characterSheet.counters,[manual,{...linked,current:5}]);
  for(const view of [saved,store.read(),imported,rested]){
    assert.deepEqual(view.featCounterMaxima,[{counterId,maximum:3}]);
  }
});

test('acquiring Lucky creates one addressable balance without adopting a manual namesake', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true, featCounterWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true, featCounterWrites: true });
  t.after(() => { store.close(); receiver.close(); });
  prepare(store);
  install(store);
  const manual = { id: 'manual-luck-points', name: 'Очки удачи', current: 2, max: 3 };
  store.saveCharacterSheet({ ...header(store), sheet: { ...store.read().characterSheet, counters: [manual] } });

  const choice = { feat: { catalogId: luckyId } };
  const command = advancement(store, choice);
  const saved = store.advanceCharacter(command);
  const [{ chargeCounterId }] = saved.classFeats;
  const automatic = { id: chargeCounterId, name: 'Очки удачи · 2', current: 3, max: 3 };
  assert.match(chargeCounterId, /^feat-lucky-[a-f0-9]{32}$/u);
  assert.deepEqual(saved.characterSheet.counters, [manual, automatic]);
  assert.equal(store.advanceCharacter(command).replayed, true);
  assert.deepEqual(store.read().characterSheet.counters, [manual, automatic]);
  assert.throws(() => store.saveCharacterSheet({ ...header(store), sheet: {
    ...saved.characterSheet, counters: [manual],
  } }), { status: 409 });

  const spend = () => {
    const { context, revision } = store.read();
    return { mutationId: randomUUID(), expectedRevision: revision, context,
      resource: { kind: 'counter', counterId: chargeCounterId }, delta: -1, before: 3, maximum: 3 };
  };
  const use = spend();
  store.changeResource(use);
  assert.equal(store.changeResource(use).replayed, true);
  assert.deepEqual(store.read().characterSheet.counters, [manual, { ...automatic, current: 2 }]);
  const undo = { ...header(store), targetMutationId: use.mutationId };
  store.undoResource(undo);
  assert.deepEqual(store.read().characterSheet.counters, [manual, automatic]);
  assert.equal(store.undoResource(undo).replayed, true);
  assert.deepEqual(store.read().characterSheet.counters, [manual, automatic]);
  store.changeResource(spend());
  assert.deepEqual(featCounterRecovery(store.read(), 'short-rest'), []);
  assert.deepEqual(featCounterRecovery(store.read(), 'long-rest'),
    [{ counterId: chargeCounterId, before: 2, after: 3 }]);
  const withBalance = (current, max) => ({
    ...store.read(), characterSheet: {
      ...saved.characterSheet, counters: [manual, { ...automatic, current, max }],
    },
  });
  assert.deepEqual(featCounterRecovery(withBalance(2, null), 'long-rest'), []);
  assert.deepEqual(featCounterRecovery(withBalance(4, 3), 'long-rest'), []);
  assert.deepEqual(featCounterRecovery(withBalance(2, 5), 'long-rest'),
    [{ counterId: chargeCounterId, before: 2, after: 5 }]);

  store.advanceCharacter(advancement(store));
  const repeated = store.advanceCharacter(advancement(store, choice));
  assert.deepEqual(repeated.classFeats.map(row => row.chargeCounterId), [chargeCounterId, undefined]);
  assert.deepEqual(repeated.characterSheet.counters, [manual, { ...automatic, current: 2 }]);
  assert.throws(() => store.exportActive(16), { status: 409 });
  const file = store.exportActive(17);
  const imported = receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file });
  assert.deepEqual(imported.classFeats, repeated.classFeats);
  assert.deepEqual(imported.characterSheet.counters, repeated.characterSheet.counters);
  const rest = { ...header(receiver), label: 'Длительный отдых',
    state: { ...imported.state, hp: imported.state.maxHp, tempHp: 0, concentration: null } };
  assert.throws(() => receiver.restProfile({ ...rest, characterId: 'different-hero' }), { status: 409 });
  assert.throws(() => receiver.restProfile({ ...rest, state: { ...rest.state, maxHp: rest.state.maxHp + 1 } }), { status: 409 });
  assert.deepEqual(receiver.read().characterSheet.counters, repeated.characterSheet.counters);
  const rested = receiver.restProfile(rest);
  assert.deepEqual(rested.characterSheet.counters, [manual, automatic]);
  assert.equal(rested.state.hp, rest.state.maxHp);
  assert.equal(receiver.restProfile(rest).replayed, true);
  assert.equal(receiver.read().revision, rest.expectedRevision + 1);

  // A v17 transfer can still carry an older acquisition and a manual balance.
  const oldFile=structuredClone(file);
  for(const event of oldFile.advancement.events)if(event.feat)delete event.feat.chargeCounterId;
  oldFile.characterSheet.counters=[manual];
  const legacy=receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision,
    destination: 'new-campaign', file:oldFile });
  assert.deepEqual(legacy.characterSheet.counters,[manual]);
  assert.deepEqual(featCounterRecovery(legacy,'long-rest'),[]);
});

test('Fade Away and Lucky keep distinct balances through both rests and v17 transfer', t => {
  const base={classAdvancement:true,featWrites:true,featCounterWrites:true};
  const enabled={...base,fadeAwayCounterWrites:true};
  const store=openStore(':memory:',enabled);
  const receiver=openStore(':memory:',enabled);
  const compatible=openStore(':memory:',base);
  t.after(()=>{store.close();receiver.close();compatible.close();});
  const importCopy=(target,file)=>target.importActive({
    mutationId:randomUUID(),expectedRevision:target.read().revision,destination:'new-campaign',file,
  });
  const installFadeAway=target=>target.catalog.importEntries(readPack('legacy-2014-xgte-feats.json'),{apply:true,withBundledLinks:true});
  prepare(store);
  install(store);
  installFadeAway(store);
  const manual={id:'manual-fade-away',name:'Исчезновение',current:0,max:4};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,ancestry:'Гном',counters:[manual]}});
  const lucky=store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}})).classFeats[0].chargeCounterId;
  store.advanceCharacter(advancement(store));
  const choice=advancement(store,{feat:{catalogId:fadeAwayId}});
  const earned=store.advanceCharacter(choice);
  const fade=earned.classFeats.find(feat=>feat.catalogId===fadeAwayId).chargeCounterId;
  assert.match(fade,/^feat-fade-away-[a-f0-9]{32}$/u);
  assert.equal(store.advanceCharacter(choice).replayed,true);
  assert.equal(earned.featShortRestAvailable,true);

  const spend=(target,counterId)=>target.changeCharacterCounter({...header(target),counterId,delta:-1});
  const balance=target=>target.read().characterSheet.counters.map(({id,current,max})=>[id,current,max]);
  spend(store,lucky);
  spend(store,fade);
  const initial=[[manual.id,0,4],[lucky,2,3],[fade,0,1]];
  assert.deepEqual(balance(store),initial);
  const file=store.exportActive(17);
  const altered=structuredClone(file);
  altered.advancement.events.find(event=>event.feat?.catalogId===fadeAwayId).feat.chargeCounterId=lucky;
  assert.throws(()=>importCopy(receiver,altered),{status:422});
  assert.throws(()=>importCopy(compatible,file),{status:403});
  assert.deepEqual(importCopy(receiver,file).classFeats,earned.classFeats);
  assert.deepEqual(balance(receiver),initial);

  const command=header(receiver);
  const before=receiver.read().state;
  assert.throws(()=>receiver.shortRestProfile({...command,characterId:'wrong-hero-id'}),{status:409});
  assert.throws(()=>receiver.shortRestProfile({...command,state:before}),{status:422});
  const rested=receiver.shortRestProfile(command);
  assert.deepEqual(rested.state,before);
  assert.deepEqual(balance(receiver),[[manual.id,0,4],[lucky,2,3],[fade,1,1]]);
  assert.equal(receiver.shortRestProfile(command).replayed,true);
  spend(receiver,fade);
  assert.equal(receiver.shortRestProfile(command).replayed,true);
  assert.deepEqual(balance(receiver),initial);
  const long={...header(receiver),label:'Длительный отдых',
    state:{...before,hp:before.maxHp,tempHp:0,concentration:null}};
  assert.deepEqual(receiver.restProfile(long).characterSheet.counters.map(row=>row.current),[0,3,1]);

  prepare(compatible);
  install(compatible);
  installFadeAway(compatible);
  const withoutWrites=compatible.advanceCharacter(advancement(compatible,{feat:{catalogId:fadeAwayId}}));
  assert.equal(withoutWrites.classFeats[0].catalogId,fadeAwayId);
  assert.equal(withoutWrites.classFeats[0].chargeCounterId,undefined);
  assert.throws(()=>compatible.shortRestProfile(header(compatible)),{status:409});
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',
    fadeAwayCounterWrites:'1'}),/SKAZ_FADE_AWAY_COUNTER_WRITES/u);
});

test('Wood Elf Magic allocates both independent spell uses or neither on a full sheet',t=>{
  const base={classAdvancement:true,featWrites:true,featCounterWrites:true,fadeAwayCounterWrites:true};
  const enabled={...base,woodElfCounterWrites:true};
  const store=openStore(':memory:',enabled);
  const receiver=openStore(':memory:',enabled);
  const compatible=openStore(':memory:',base);
  t.after(()=>{store.close();receiver.close();compatible.close();});
  const installWood=target=>target.catalog.importEntries(readPack('legacy-2014-xgte-feats.json'),{apply:true,withBundledLinks:true});
  const copy=(target,file)=>target.importActive({
    mutationId:randomUUID(),expectedRevision:target.read().revision,destination:'new-campaign',file,
  });
  const manual={id:'manual-longstrider',name:'Скороход · без ячейки',current:0,max:4};
  prepare(store);
  installWood(store);
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,ancestry:'Лесной эльф',counters:[manual]}});
  const first=store.advanceCharacter(advancement(store,{feat:{catalogId:fadeAwayId,agreedWithGm:true}}));
  const fade=first.classFeats[0].chargeCounterId;
  store.advanceCharacter(advancement(store));
  const request=advancement(store,{feat:{catalogId:woodElfMagicId}});
  const earned=store.advanceCharacter(request);
  const {chargeCounters}=earned.classFeats.find(row=>row.catalogId===woodElfMagicId);
  const speed=chargeCounters['wood-elf-longstrider'],quiet=chargeCounters['wood-elf-pass-without-trace'];
  assert.match(speed,/^feat-wood-elf-longstrider-[a-f0-9]{32}$/u);
  assert.match(quiet,/^feat-wood-elf-pass-without-trace-[a-f0-9]{32}$/u);
  assert.notEqual(speed,quiet);
  assert.equal(store.advanceCharacter(request).replayed,true);
  assert.equal(earned.characterSheet.counters.find(row=>row.id===speed).name,manual.name+' · 2');
  const spend=(target,counterId)=>target.changeCharacterCounter({...header(target),counterId,delta:-1});
  const values=target=>target.read().characterSheet.counters.map(row=>row.current);
  spend(store,speed);
  assert.deepEqual(values(store),[0,1,0,1]);
  spend(store,fade);
  store.shortRestProfile(header(store));
  assert.deepEqual(values(store),[0,1,0,1]);
  const file=store.exportActive(17);
  assert.throws(()=>store.exportActive(16),{status:409});
  const broken=structuredClone(file);
  const wrong=broken.advancement.events.find(row=>row.feat?.catalogId===woodElfMagicId).feat.chargeCounters;
  wrong['wood-elf-pass-without-trace']=speed;
  assert.throws(()=>copy(receiver,broken),{status:422});
  assert.throws(()=>copy(compatible,file),{status:403});
  assert.deepEqual(copy(receiver,file).classFeats,earned.classFeats);
  spend(receiver,quiet);
  assert.deepEqual(values(receiver),[0,1,0,0]);
  const before=receiver.read();
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...before.state,hp:before.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(values(receiver),[0,1,1,1]);

  const full=openStore(':memory:',enabled);
  t.after(()=>full.close());
  prepare(full);
  installWood(full);
  const existing=Array.from({length:19},(_,index)=>({id:'manual-limit-'+index,name:'Запас '+index,current:0,max:1}));
  full.saveCharacterSheet({...header(full),sheet:{...full.read().characterSheet,counters:existing}});
  const preview=advancementView(full.read(),'fighter',lookup(full));
  assert.match(preview.featOptions.find(row=>row.id===woodElfMagicId).warnings.join(' '),/20 счётчиков/u);
  const recorded=full.advanceCharacter(advancement(full,{feat:{catalogId:woodElfMagicId}}));
  assert.equal(recorded.classFeats[0].catalogId,woodElfMagicId);
  assert.equal(recorded.classFeats[0].chargeCounters,undefined);
  assert.deepEqual(recorded.characterSheet.counters,existing);
});

test('Telepathic tracks one slot-free use separately from a recorded spell and from short-rest counters',t=>{
  const base={classAdvancement:true,featWrites:true,featCounterWrites:true,fadeAwayCounterWrites:true};
  const enabled={...base,telepathicCounterWrites:true};
  const store=openStore(':memory:',enabled);
  const compatible=openStore(':memory:',base);
  const receiver=openStore(':memory:',enabled);
  t.after(()=>{store.close();compatible.close();receiver.close();});
  const prepareCatalog=target=>{
    target.catalog.installBundled({version:target.catalog.previewBundled().version});
    target.catalog.importEntries(readPack('legacy-2014-tasha-feats.json'),{apply:true,withBundledLinks:true});
    target.catalog.importEntries(readPack('legacy-2014-xgte-feats.json'),{apply:true,withBundledLinks:true});
  };
  prepare(store);
  prepareCatalog(store);
  const spell='srd51:2014:spell:detect-thoughts';
  store.setSpell({...header(store),catalogId:spell,status:'prepared'});
  const known=store.read().spellbook;
  const shortCounter=store.advanceCharacter(advancement(store,{feat:{catalogId:fadeAwayId}})).classFeats[0].chargeCounterId;
  store.advanceCharacter(advancement(store));
  const choice=advancement(store,{feat:{catalogId:telepathicId}});
  const saved=store.advanceCharacter(choice);
  const [{chargeCounterId:counterId}]=saved.classFeats.filter(row=>row.catalogId===telepathicId);
  assert.match(counterId,/^feat-telepathic-detect-thoughts-[a-f0-9]{32}$/u);
  assert.deepEqual(saved.spellbook,known);
  assert.equal(store.advanceCharacter(choice).replayed,true);
  const spend=id=>store.changeCharacterCounter({...header(store),counterId:id,delta:-1});
  spend(shortCounter);
  spend(counterId);
  const balance=(target,id)=>target.read().characterSheet.counters.find(row=>row.id===id).current;
  const slots=store.read().state.slots;
  assert.equal(balance(store,counterId),0);
  store.shortRestProfile(header(store));
  assert.equal(balance(store,shortCounter),1);
  assert.equal(balance(store,counterId),0);
  assert.deepEqual(store.read().state.slots,slots);
  const file=store.exportActive(17);
  const command=target=>({mutationId:randomUUID(),expectedRevision:target.read().revision,destination:'new-campaign',file});
  assert.throws(()=>compatible.importActive(command(compatible)),{status:403});
  const imported=receiver.importActive(command(receiver));
  assert.equal(balance(receiver,counterId),0);
  assert.deepEqual(imported.classFeats,saved.classFeats);
  const rest={...header(receiver),label:'Длительный отдых',
    state:{...imported.state,hp:imported.state.maxHp,tempHp:0,concentration:null}};
  receiver.restProfile(rest);
  assert.equal(balance(receiver,counterId),1);
  assert.deepEqual(receiver.read().state.slots,slots);
  assert.deepEqual(receiver.read().spellbook,imported.spellbook);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',telepathicCounterWrites:'1'}),
    /SKAZ_TELEPATHIC_COUNTER_WRITES/u);
});

test('Rune Shaper projects known runes and tracks Comprehend Languages through rest and v17',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,runeShaperCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-bigby-feats.json'),{apply:true,withBundledLinks:true});
  const spellId='srd51:2014:spell:comprehend-languages';
  const catalogId='legacy:2014:mechanic:feat-rune-shaper';
  store.setSpell({...header(store),catalogId:spellId,status:'known'});
  const before=store.read(),known=level=>multiclassFeatOptions(before,lookup(store),level).find(row=>row.id===catalogId);
  assert.equal(advancementView(before,'fighter',lookup(store)).featOptions.find(row=>row.id===catalogId).runeKnowledgeMaximum,1);
  assert.deepEqual([8,9,16,17,null,21].map(level=>known(level).runeKnowledgeMaximum),[1,2,2,3,null,null]);
  assert.deepEqual(known(6).chargeRules,[{
    resourceId:'rune-shaper-comprehend-languages',spellId,maximum:1,recovery:['long-rest'],
  }]);
  const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
  const obtained=store.advanceCharacter(command);
  const id=obtained.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
  const current=view=>view.read().characterSheet.counters.find(row=>row.id===id).current;
  assert.match(id,/^feat-rune-shaper-comprehend-languages-[a-f0-9]{32}$/u);
  assert.equal(store.advanceCharacter(command).replayed,true);
  store.changeCharacterCounter({...header(store),counterId:id,delta:-1});
  assert.throws(()=>store.shortRestProfile(header(store)),{status:409});
  assert.equal(current(store),0);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:store.exportActive(17)});
  assert.equal(current(receiver),0);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...saved.state,hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.equal(current(receiver),1);
  assert.deepEqual(receiver.read().spellbook,before.spellbook);
  assert.deepEqual(receiver.read().state.slots,before.state.slots);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',runeShaperCounterWrites:'1'}),
    /SKAZ_RUNE_SHAPER_COUNTER_WRITES/u);
});

test('Rune Shaper keeps confirmed inscriptions and spent balances separate from known spells',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,runeShaperCounterWrites:true,runeLoadoutWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  const selection={ability:'wis',known:['dragon','cloud'],inscribed:['dragon','cloud']};
  assert.throws(()=>store.configureRuneShaper({...header(store),...selection}),{status:409});
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-bigby-feats.json'),{apply:true,withBundledLinks:true});
  const catalogId='legacy:2014:mechanic:feat-rune-shaper';
  store.advanceCharacter(advancement(store,{feat:{catalogId,agreedWithGm:true}}));
  const before=store.read();
  const configure=(v,changes)=>v.configureRuneShaper({...header(v),...selection,...changes});
  const counter=(v,rune)=>v.read().characterSheet.counters.find(row=>row.id.startsWith('rune-shaper-inscribed-'+rune+'-'));
  assert.throws(()=>configure(store,{inscribed:['frost']}),{status:422});
  assert.throws(()=>configure(store,{known:['cloud','cloud']}),{status:422});
  assert.throws(()=>store.configureRuneShaper({...header(store),characterId:'foreign-hero',...selection}),{status:409});
  assert.throws(()=>store.configureRuneShaper({...header(store),expectedRevision:0,...selection}),{status:409});
  const saved=configure(store);
  assert.equal(saved.runeShaper.maximum,1);
  assert.deepEqual(saved.runeShaper.known,['cloud','dragon']);
  assert.deepEqual(saved.runeShaper.choices.find(row=>row.id==='dragon').spellId,'phb:2014:spell:chromatic-orb');
  const cloud=counter(store,'cloud'),dragon=counter(store,'dragon');
  const spend={mutationId:randomUUID(),expectedRevision:saved.revision,context:saved.context,
    resource:{kind:'counter',counterId:cloud.id},before:1,maximum:1,delta:-1};
  store.changeResource(spend);
  assert.equal(store.changeResource(spend).replayed,true);
  assert.equal(counter(store,'cloud').current,0);
  assert.equal(counter(store,'dragon').current,1);
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,
    counters:store.read().characterSheet.counters.map(row=>row.id===dragon.id
      ?{...row,name:'Руна дракона · правило стола',current:2,max:3}:row)}});
  const raised=store.advanceCharacter(advancement(store));
  assert.equal(raised.characterSheet.level,7);
  assert.deepEqual(raised.runeShaper.inscribed,['cloud','dragon']);
  assert.equal(counter(store,'cloud').current,0);
  configure(store,{known:[],inscribed:[]});
  assert.equal(counter(store,'cloud'),undefined);
  assert.deepEqual(store.read().characterSheet.runeShaper.inactive.map(({current,max})=>[current,max]),[[0,1],[2,3]]);
  assert.throws(()=>store.exportActive(16),{status:409});
  const file=store.exportActive(17);
  const loaded=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file});
  const {runeShaper,...ordinarySheet}=loaded.characterSheet;
  receiver.saveCharacterSheet({...header(receiver),sheet:ordinarySheet});
  assert.deepEqual(receiver.read().characterSheet.runeShaper,runeShaper);
  configure(receiver);
  assert.equal(counter(receiver,'cloud').current,0);
  assert.deepEqual(counter(receiver,'dragon'),{...dragon,name:'Руна дракона · правило стола',current:2,max:3});
  assert.throws(()=>receiver.saveCharacterSheet({...header(receiver),sheet:{...receiver.read().characterSheet,
    counters:receiver.read().characterSheet.counters.filter(row=>row.id!==dragon.id)}}),{status:409});
  const rest={...receiver.read().state,hp:loaded.state.maxHp,tempHp:0,concentration:null};
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:rest});
  assert.equal(counter(receiver,'cloud'),undefined);
  assert.deepEqual(receiver.read().runeShaper.known,['cloud','dragon']);
  assert.equal(receiver.read().runeShaper.ability,'wis');
  assert.deepEqual(receiver.read().runeShaper.inscribed,[]);
  configure(receiver);
  assert.equal(counter(receiver,'cloud').current,1);
  assert.deepEqual(counter(receiver,'dragon'),{...dragon,name:'Руна дракона · правило стола',current:3,max:3});
  assert.deepEqual(receiver.read().spellbook,before.spellbook);
  assert.deepEqual(receiver.read().state.slots,before.state.slots);
});

test('High Sorcery spends two chosen spells independently and retains manual balances through v17',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,highSorceryWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('phb-2014-low-circle-summaries.json'),{apply:true,withBundledLinks:true});
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  const spellId=slug=>'srd51:2014:spell:'+slug;
  const shield=spellId('shield'),whispers='phb:2014:spell:dissonant-whispers',fog=spellId('fog-cloud');
  store.setSpell({...header(store),catalogId:shield,status:'prepared'});
  const initial={moon:'solinari',ability:'cha',spells:[shield,whispers],agreedWithGm:true};
  const configure=(view,changes)=>view.configureHighSorcery({...header(view),...initial,...changes});
  assert.throws(()=>configure(store),{status:409});
  const catalogId='legacy:2014:mechanic:feat-initiate-of-high-sorcery';
  const learned=store.advanceCharacter(advancement(store,{feat:{catalogId,agreedWithGm:true}}));
  assert.deepEqual(learned.highSorcery.counterIds,[]);
  assert.deepEqual(learned.highSorcery.spells,[null,null]);
  assert.deepEqual(learned.highSorcery.moons.map(moon=>moon.spells.length),[4,4,4]);
  for(const {spells} of learned.highSorcery.moons){
    for(const spell of spells)assert.equal(lookup(store)(spell.id).spell.level,1);
  }
  assert.throws(()=>configure(store,{spells:[shield,shield]}),{status:422});
  assert.throws(()=>configure(store,{spells:[shield,fog]}),{status:422});
  assert.throws(()=>configure(store,{expectedRevision:0}),{status:409});
  assert.throws(()=>configure(store,{characterId:'another-character'}),{status:409});
  const configuration={...header(store),...initial,agreedWithGm:false};
  const saved=store.configureHighSorcery(configuration);
  assert.equal(store.configureHighSorcery(configuration).replayed,true);
  assert.deepEqual(saved.highSorcery.outsideMoon,[whispers]);
  assert.equal(saved.highSorcery.agreedWithGm,false);
  const [first,second]=saved.highSorcery.counterIds;
  const find=(view,id)=>view.read().characterSheet.counters.find(row=>row.id===id);
  const remaining=view=>[find(view,first)?.current,find(view,second)?.current];
  assert.match(first,/^feat-high-sorcery-first-[a-f0-9]{20}$/u);
  assert.deepEqual(remaining(store),[1,1]);
  const spend={mutationId:randomUUID(),expectedRevision:saved.revision,context:saved.context,
    resource:{kind:'counter',counterId:first},before:1,maximum:1,delta:-1};
  store.changeResource(spend);
  assert.equal(store.changeResource(spend).replayed,true);
  assert.deepEqual(remaining(store),[0,1]);
  const named={...find(store,second),name:'Защита от добра и зла · Высшее волшебство',current:2,max:3};
  const {characterSheet}=store.read();
  store.saveCharacterSheet({...header(store),sheet:{...characterSheet,counters:
    characterSheet.counters.map(row=>row.id===second?named:row)}});
  configure(store,{spells:[null,null]});
  assert.deepEqual(remaining(store),[undefined,undefined]);
  assert.throws(()=>store.exportActive(16),{status:409});
  const transferred=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:store.exportActive(17)});
  assert.deepEqual(transferred.highSorcery.spells,[null,null]);
  const {highSorcery,...manualCopy}=transferred.characterSheet;
  receiver.saveCharacterSheet({...header(receiver),sheet:manualCopy});
  assert.deepEqual(receiver.read().characterSheet.highSorcery,highSorcery);
  configure(receiver,{moon:'lunitari',spells:[spellId('disguise-self'),whispers]});
  assert.deepEqual(remaining(receiver),[0,2]);
  assert.match(find(receiver,first).name,/Маскировка/u);
  assert.deepEqual(find(receiver,second),named);
  assert.throws(()=>receiver.saveCharacterSheet({...header(receiver),sheet:{...receiver.read().characterSheet,
    counters:receiver.read().characterSheet.counters.filter(row=>row.id!==first)}}),{status:409});
  const raised=receiver.advanceCharacter(advancement(receiver));
  assert.equal(raised.characterSheet.level,7);
  assert.deepEqual(remaining(receiver),[0,2]);
  assert.throws(()=>receiver.shortRestProfile(header(receiver)),{status:409});
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...raised.state,hp:raised.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(remaining(receiver),[1,3]);
  assert.deepEqual(receiver.read().highSorcery.outsideMoon,[whispers]);
  assert.equal(receiver.read().highSorcery.agreedWithGm,true);
  assert.deepEqual(receiver.read().spellbook,learned.spellbook);
  assert.deepEqual(receiver.read().state.slots,learned.state.slots);
  assert.throws(()=>startupOptions({database:':memory:',highSorceryWrites:'1'}),/SKAZ_HIGH_SORCERY_WRITES/u);
});

test('Dragonlance adepts use the total-level and recorded lunar prerequisites as warnings in both wizards',t=>{
  const store=openStore(':memory:',{classAdvancement:true,featWrites:true,featCounterWrites:true,
    dragonlanceMagicCounterWrites:true,highSorceryWrites:true});
  t.after(()=>store.close());
  prepare(store);
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  const key=slug=>'legacy:2014:mechanic:feat-'+slug;
  const candidates=['black','red','white'].map(colour=>key('adept-of-the-'+colour+'-robes'));
  const required=['nuitari','lunitari','solinari'];
  const preview=(id,level)=>multiclassFeatOptions(store.read(),lookup(store),level).find(row=>row.id===id).warnings;
  const ordinary=(id,level)=>advancementFeatOptions(store.read(),lookup(store),level).find(row=>row.id===id).warnings;
  for(const id of candidates){
    const warnings=preview(id,3);
    assert.deepEqual(warnings.map(row=>row.code),['high-sorcery-adept-level','high-sorcery-adept-initiate']);
    assert.deepEqual(warnings.map(row=>row.message),ordinary(id,3));
    assert.equal(warnings[0].level,3);
    assert.match(warnings[0].message,/4-го общего уровня/u);
    assert.deepEqual(preview(id,4).map(row=>row.code),['high-sorcery-adept-initiate']);
    const unknown=preview(id,null).map(row=>row.code);
    assert.deepEqual(unknown,id===candidates[1]?
      ['high-sorcery-adept-initiate','feat-counter-unknown-maximum']:['high-sorcery-adept-initiate']);
  }
  const initiate=key('initiate-of-high-sorcery');
  store.advanceCharacter(advancement(store,{feat:{catalogId:initiate}}));
  assert.deepEqual(candidates.map(id=>preview(id,6)[0].requiredMoon),required);
  for(const id of candidates)assert.deepEqual(preview(id,6).map(row=>row.code),['high-sorcery-adept-moon-unknown']);
  for(const moon of required){
    store.configureHighSorcery({...header(store),moon,ability:'cha',spells:[null,null],agreedWithGm:false});
    for(const [index,id] of candidates.entries()){
      const warnings=preview(id,6);
      if(required[index]===moon)assert.deepEqual(warnings,[]);
      else{
        assert.deepEqual(warnings.map(row=>row.code),['high-sorcery-adept-moon-mismatch']);
        assert.equal(warnings[0].moon,moon);
        assert.equal(warnings[0].requiredMoon,required[index]);
        assert.deepEqual(warnings.map(row=>row.message),ordinary(id,6));
      }
    }
  }
  store.advanceCharacter(advancement(store));
  const accepted=store.advanceCharacter(advancement(store,{feat:{catalogId:candidates[1]}}));
  const red=accepted.classFeats.find(row=>row.catalogId===candidates[1]);
  assert.equal(red.agreedWithGm,false);
  assert.match(red.chargeCounters['red-robes-selected-spell'],/^feat-red-robes-selected-spell-[a-f0-9]{32}$/u);
  assert.equal(accepted.highSorcery.moon,'solinari');
  assert.deepEqual(accepted.highSorcery.spells,[null,null]);
});

test('an adept spell selection keeps its existing spent counter and transfers the reviewed reference',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,dragonlanceMagicCounterWrites:true,adeptSpellWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  const key=name=>'legacy:2014:mechanic:feat-adept-of-the-'+name+'-robes';
  const choose=(view,featId,spellId,agreedWithGm=false)=>view.configureAdeptSpell({
    ...header(view),featId,spellId,agreedWithGm,
  });
  const mirror='srd51:2014:spell:mirror-image',shield='srd51:2014:spell:shield';
  const featId=key('red');
  assert.throws(()=>choose(store,featId,mirror),{status:409});
  const gained=store.advanceCharacter(advancement(store,{feat:{catalogId:featId}}));
  const counterId=gained.adeptSpells[0].counterId;
  assert.match(counterId,/^feat-red-robes-selected-spell-[a-f0-9]{32}$/u);
  assert.throws(()=>choose(store,key('black'),mirror),{status:409});
  assert.throws(()=>choose(store,featId,'srd51:2014:spell:missing-adept-spell'),{status:404});
  const request={...header(store),featId,spellId:mirror,agreedWithGm:false};
  const named=store.configureAdeptSpell(request);
  assert.deepEqual(named.adeptSpells[0].choice.warnings,[]);
  assert.equal(store.configureAdeptSpell(request).replayed,true);
  assert.deepEqual(named.characterSheet.counters,gained.characterSheet.counters);
  store.changeCharacterCounter({...header(store),counterId,delta:-1});
  const outside=choose(store,featId,shield,true);
  assert.deepEqual(outside.adeptSpells[0].choice.warnings,['level','school']);
  assert.equal(outside.adeptSpells[0].choice.agreedWithGm,true);
  assert.equal(outside.adeptSpells[0].counterId,counterId);
  assert.equal(outside.characterSheet.counters.find(row=>row.id===counterId).current,0);
  assert.throws(()=>store.exportActive(16),{status:409});
  const file=store.exportActive(17);
  assert.ok(file.catalog.entries.some(entry=>entry.id===shield));
  const incomplete={...file,catalog:{...file.catalog,entries:file.catalog.entries.filter(entry=>entry.id!==shield)}};
  assert.throws(()=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:incomplete}),{status:422});
  const imported=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file});
  assert.deepEqual(imported.adeptSpells[0].choice,outside.adeptSpells[0].choice);
  assert.equal(imported.characterSheet.counters.find(row=>row.id===counterId).current,0);
  const {adeptSpells,...sheet}=imported.characterSheet;
  receiver.saveCharacterSheet({...header(receiver),sheet});
  assert.deepEqual(receiver.read().characterSheet.adeptSpells,adeptSpells);
  assert.throws(()=>receiver.saveCharacterSheet({...header(receiver),sheet:{...sheet,
    adeptSpells:[{featId,spellId:mirror,agreedWithGm:false}]}}),{status:409});
  const removed=choose(receiver,featId,null);
  assert.equal(removed.adeptSpells[0].choice,undefined);
  assert.equal(removed.characterSheet.adeptSpells,undefined);
  assert.equal(removed.characterSheet.counters.find(row=>row.id===counterId).current,0);
  assert.deepEqual(removed.spellbook,gained.spellbook);
  assert.deepEqual(removed.state.slots,gained.state.slots);
  assert.throws(()=>startupOptions({database:':memory:',adeptSpellWrites:'1'}),/SKAZ_ADEPT_SPELL_WRITES/u);
});

test('Touched spells attach to existing free uses and preserve manual counters through transfer',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,spellFeatCounterWrites:true,touchedSpellWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-tasha-feats.json'),{apply:true,withBundledLinks:true});
  const fey='legacy:2014:mechanic:feat-fey-touched',shadow='legacy:2014:mechanic:feat-shadow-touched';
  const bless='srd51:2014:spell:bless',disguise='srd51:2014:spell:disguise-self';
  const prepareChoice=(view,featId,spellId,ability=null,agreedWithGm=false)=>({
    ...header(view),featId,spellId,agreedWithGm,ability,
  });
  const choose=(view,...args)=>view.configureTouchedSpell(prepareChoice(view,...args));
  assert.throws(()=>choose(store,fey,bless,'wis'),{status:409});
  const abilityScores=store.read().characterStats.abilities;
  store.advanceCharacter(advancement(store,{feat:{catalogId:fey}}));
  store.advanceCharacter(advancement(store));
  const advanced=store.advanceCharacter(advancement(store,{feat:{catalogId:shadow}}));
  assert.deepEqual(advanced.characterStats.abilities,abilityScores);
  const [feyRow,shadowRow]=advanced.touchedSpells;
  assert.equal(feyRow.fixedSpell.id,'srd51:2014:spell:misty-step');
  assert.equal(shadowRow.fixedSpell.id,'srd51:2014:spell:invisibility');
  assert.equal(new Set([feyRow.counterId,shadowRow.counterId,feyRow.fixedSpell.counterId,shadowRow.fixedSpell.counterId]).size,4);
  assert.throws(()=>choose(store,shadow,disguise,'con'),{status:422});
  assert.throws(()=>choose(store,fey,'srd51:2014:spell:unknown-touched-choice','int'),{status:404});
  const request=prepareChoice(store,fey,bless,'wis');
  const confirmed=store.configureTouchedSpell(request);
  assert.deepEqual(confirmed.touchedSpells[0].choice.warnings,[]);
  assert.equal(confirmed.touchedSpells[0].ability,'wis');
  assert.equal(store.configureTouchedSpell(request).replayed,true);
  assert.equal(store.read().revision,confirmed.revision);
  assert.throws(()=>store.configureTouchedSpell({...request,ability:'cha'}),{status:409});
  const {characterSheet,spellbook,state:{slots}}=store.read();
  store.saveCharacterSheet({...header(store),sheet:{...characterSheet,counters:characterSheet.counters.map(row=>
    row.id===feyRow.counterId?{...row,name:'Личная отметка',max:3,current:2}:row)}});
  store.changeCharacterCounter({...header(store),counterId:feyRow.counterId,delta:-1});
  const edited=choose(store,fey,'srd51:2014:spell:shield','int',false);
  assert.deepEqual(edited.touchedSpells[0].choice.warnings,['school']);
  assert.equal(edited.touchedSpells[0].choice.agreedWithGm,false);
  assert.deepEqual(edited.characterSheet.counters.find(row=>row.id===feyRow.counterId),
    {id:feyRow.counterId,name:'Личная отметка',max:3,current:1});
  assert.equal(edited.characterSheet.counters.find(row=>row.id===feyRow.fixedSpell.counterId).current,1);
  const outside=choose(store,shadow,'srd51:2014:spell:mirror-image','cha',true);
  assert.deepEqual(outside.touchedSpells[1].choice.warnings,['level']);
  assert.equal(outside.touchedSpells[1].choice.agreedWithGm,true);
  assert.deepEqual(outside.characterSheet.counters,edited.characterSheet.counters);
  assert.deepEqual(outside.characterStats.abilities,abilityScores);
  assert.deepEqual(outside.spellbook,spellbook);
  assert.deepEqual(outside.state.slots,slots);
  const cleared=choose(store,fey,null,'int');
  assert.equal(cleared.touchedSpells[0].choice,undefined);
  assert.equal(cleared.touchedSpells[0].ability,'int');
  assert.equal(cleared.characterSheet.counters.find(row=>row.id===feyRow.counterId).current,1);
  choose(store,fey,bless,'wis');
  assert.throws(()=>store.exportActive(16),{status:409});
  const file=store.exportActive(17);
  const importFile=value=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:value});
  const partial={...file,catalog:{...file.catalog,entries:file.catalog.entries.filter(row=>row.id!==bless)}};
  assert.throws(()=>importFile(partial),{status:422});
  const imported=importFile(file);
  assert.deepEqual(imported.characterSheet.touchedSpells,store.read().characterSheet.touchedSpells);
  assert.deepEqual(imported.touchedSpells,store.read().touchedSpells);
  const {touchedSpells,...manualSheet}=imported.characterSheet;
  receiver.saveCharacterSheet({...header(receiver),sheet:manualSheet});
  assert.deepEqual(receiver.read().characterSheet.touchedSpells,touchedSpells);
  assert.throws(()=>receiver.saveCharacterSheet({...header(receiver),sheet:{...manualSheet,touchedSpells:[
    {featId:shadow,ability:'int',spellId:disguise,agreedWithGm:false},
  ]}}),{status:409});
  const current=receiver.read().state;
  assert.throws(()=>receiver.shortRestProfile(header(receiver)),{status:409});
  assert.equal(receiver.read().characterSheet.counters.find(row=>row.id===feyRow.counterId).current,1);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...current,hp:current.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(receiver.read().characterSheet.counters.find(row=>row.id===feyRow.counterId),
    {id:feyRow.counterId,name:'Личная отметка',max:3,current:3});
  assert.deepEqual(receiver.read().characterSheet.touchedSpells,touchedSpells);
  assert.throws(()=>startupOptions({database:':memory:',touchedSpellWrites:'1'}),/SKAZ_TOUCHED_SPELL_WRITES/u);
});

test('Initiate class warnings and choices preserve the free-use counter and transfer closure',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,spellFeatCounterWrites:true,initiateSpellWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of ['legacy-2014-phb-feats-remaining.json','legacy-2014-tasha-feats.json'])
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  const magic='legacy:2014:mechanic:feat-magic-initiate',artificer='legacy:2014:mechanic:feat-artificer-initiate';
  const shield='srd51:2014:spell:shield',cure='srd51:2014:spell:cure-wounds',fireball='srd51:2014:spell:fireball';
  const command=(featId,spellId,classId,agreedWithGm=false)=>({...header(store),featId,spellId,classId,agreedWithGm});
  const row=(view,featId)=>view.initiateSpells.find(item=>item.featId===featId);
  const preview=(featId,spellId,classId)=>store.initiateSpellPreview(new URLSearchParams({featId,spellId,classId})).warnings;
  assert.throws(()=>store.configureInitiateSpell(command(magic,shield,'wizard')),{status:409});
  store.advanceCharacter(advancement(store,{feat:{catalogId:magic}}));
  store.advanceCharacter(advancement(store));
  const advanced=store.advanceCharacter(advancement(store,{feat:{catalogId:artificer}}));
  const {counterId}=row(advanced,magic);
  assert.notEqual(counterId,row(advanced,artificer).counterId);
  assert.deepEqual(preview(magic,shield,'wizard'),[]);
  assert.deepEqual(preview(magic,shield,''),['unknown-class']);
  assert.deepEqual(preview(magic,shield,'fighter'),['class','spell-list']);
  assert.throws(()=>store.configureInitiateSpell(command(artificer,cure,'wizard')),{status:422});
  assert.deepEqual(preview(artificer,cure,'artificer'),[]);
  const request=command(magic,shield,'wizard');
  const confirmed=store.configureInitiateSpell(request);
  assert.equal(row(confirmed,magic).ability,'int');
  assert.equal(store.configureInitiateSpell(request).replayed,true);
  assert.throws(()=>store.configureInitiateSpell({...request,classId:'cleric'}),{status:409});
  store.changeCharacterCounter({...header(store),counterId,delta:-1});
  const edited=store.configureInitiateSpell(command(magic,shield,'cleric',true));
  assert.equal(row(edited,magic).ability,'wis');
  assert.deepEqual(row(edited,magic).choice.warnings,['spell-list']);
  assert.equal(row(edited,magic).choice.agreedWithGm,true);
  assert.equal(edited.characterSheet.counters.find(item=>item.id===counterId).current,0);
  const outside=store.configureInitiateSpell(command(artificer,fireball,'artificer'));
  assert.equal(row(outside,artificer).ability,'int');
  assert.deepEqual(row(outside,artificer).choice.warnings,['level','spell-list']);
  assert.deepEqual(outside.characterSheet.counters,edited.characterSheet.counters);
  assert.deepEqual(outside.characterStats,advanced.characterStats);
  assert.deepEqual(outside.spellbook,advanced.spellbook);
  assert.deepEqual(outside.state.slots,advanced.state.slots);
  assert.throws(()=>store.exportActive(16),{status:409});
  const file=store.exportActive(17);
  const receive=value=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:value});
  assert.throws(()=>receive({...file,catalog:{...file.catalog,entries:file.catalog.entries.filter(entry=>entry.id!==shield)}}),{status:422});
  const imported=receive(file);
  assert.deepEqual(imported.characterSheet.initiateSpells,outside.characterSheet.initiateSpells);
  const {initiateSpells,...manualSheet}=imported.characterSheet;
  receiver.saveCharacterSheet({...header(receiver),sheet:manualSheet});
  assert.deepEqual(receiver.read().characterSheet.initiateSpells,initiateSpells);
  const cleared=store.configureInitiateSpell(command(magic,null,'cleric'));
  assert.equal(row(cleared,magic).choice,undefined);
  assert.equal(row(cleared,magic).initiate.classId,'cleric');
  assert.equal(cleared.characterSheet.counters.find(item=>item.id===counterId).current,0);
  assert.throws(()=>startupOptions({database:':memory:',initiateSpellWrites:'1'}),/SKAZ_INITIATE_SPELL_WRITES/u);
});

test('Aberrant Dragonmark uses Constitution and restores its own chosen spell on a short rest',t=>{
  const flags={classAdvancement:true,featWrites:true,featCounterWrites:true,spellFeatCounterWrites:true,dragonmarkSpellWrites:true};
  const store=openStore(':memory:',flags),reader=openStore(':memory:',{...flags,dragonmarkSpellWrites:false,initiateSpellWrites:true});
  t.after(()=>{store.close();reader.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of ['legacy-2014-phb-feats-remaining.json','legacy-2014-setting-feats.json'])
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  const mark='legacy:2014:mechanic:feat-aberrant-dragonmark',magic='legacy:2014:mechanic:feat-magic-initiate';
  const shield='srd51:2014:spell:shield',bless='srd51:2014:spell:bless';
  store.advanceCharacter(advancement(store,{feat:{catalogId:mark}}));
  store.advanceCharacter(advancement(store));
  const advanced=store.advanceCharacter(advancement(store,{feat:{catalogId:magic}}));
  const row=(result,id)=>result.initiateSpells.find(choice=>choice.featId===id);
  const markCounter=row(advanced,mark).counterId,magicCounter=row(advanced,magic).counterId;
  const command=(featId,spellId,classId,agreedWithGm=false)=>({...header(store),featId,spellId,classId,agreedWithGm});
  const balance=(result,counterId)=>result.characterSheet.counters.find(counter=>counter.id===counterId).current;
  assert.equal(row(advanced,mark).ability,'con');
  assert.deepEqual(row(advanced,mark).recovery,['short-rest','long-rest']);
  assert.equal(row(advanced,magic).writable,false);
  assert.throws(()=>store.configureInitiateSpell(command(magic,shield,'wizard')),{status:403});
  assert.throws(()=>store.configureInitiateSpell(command(mark,shield,'wizard')),{status:422});
  const confirmed=store.configureInitiateSpell(command(mark,shield,'sorcerer'));
  assert.deepEqual(row(confirmed,mark).choice.warnings,[]);
  store.changeCharacterCounter({...header(store),counterId:markCounter,delta:-1});
  store.changeCharacterCounter({...header(store),counterId:magicCounter,delta:-1});
  const outside=store.configureInitiateSpell(command(mark,bless,'sorcerer',true));
  assert.deepEqual(row(outside,mark).choice.warnings,['spell-list']);
  assert.equal(row(outside,mark).choice.agreedWithGm,true);
  assert.equal(balance(outside,markCounter),0);
  const file=store.exportActive(17);
  assert.ok(file.catalog.entries.some(entry=>entry.id===bless));
  assert.throws(()=>reader.importActive({mutationId:randomUUID(),expectedRevision:reader.read().revision,
    destination:'new-campaign',file}),{status:403});
  const restored=store.shortRestProfile(header(store));
  assert.equal(balance(restored,markCounter),1);
  assert.equal(balance(restored,magicCounter),0);
  assert.deepEqual(row(restored,mark).choice,row(outside,mark).choice);
  assert.deepEqual(restored.characterStats,advanced.characterStats);
  assert.deepEqual(restored.spellbook,advanced.spellbook);
  assert.deepEqual(restored.state.slots,advanced.state.slots);
  assert.throws(()=>startupOptions({database:':memory:',dragonmarkSpellWrites:'1'}),/SKAZ_DRAGONMARK_SPELL_WRITES/u);
});

test('Strixhaven uses both lists of each college and preserves a spent first-circle use',t=>{
  const flags={classAdvancement:true,featWrites:true,featCounterWrites:true,spellFeatCounterWrites:true,
    strixhavenSpellWrites:true,dragonmarkSpellWrites:true};
  const store=openStore(':memory:',flags),receiver=openStore(':memory:',flags);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-setting-feats.json'),{apply:true,withBundledLinks:true});
  const feat='legacy:2014:mechanic:feat-strixhaven-initiate',mark='legacy:2014:mechanic:feat-aberrant-dragonmark';
  const spell=slug=>'srd51:2014:spell:'+slug;
  const request=(id,college,ability,agreedWithGm=false)=>({...header(store),featId:feat,spellId:id,college,ability,agreedWithGm});
  const preview=(slug,college)=>store.initiateSpellPreview(new URLSearchParams({featId:feat,spellId:spell(slug),college})).warnings;
  assert.throws(()=>store.configureInitiateSpell(request(spell('bless'),'lorehold','cha')),{status:409});
  store.advanceCharacter(advancement(store,{feat:{catalogId:feat}}));
  store.advanceCharacter(advancement(store));
  const gained=store.advanceCharacter(advancement(store,{feat:{catalogId:mark}}));
  const row=(result,id)=>result.initiateSpells.find(value=>value.featId===id);
  const counterId=row(gained,feat).counterId,markCounter=row(gained,mark).counterId;
  assert.deepEqual(row(gained,feat).recovery,['long-rest']);
  const cases=[
    ['lorehold','bless','shield','goodberry'],['prismari','heroism','shield','goodberry'],
    ['quandrix','goodberry','shield','bless'],['silverquill','heroism','bless','shield'],
    ['witherbloom','goodberry','shield','bless'],
  ];
  for(const [college,first,second,outside] of cases){
    assert.deepEqual(preview(first,college),[],college+' first list');
    assert.deepEqual(preview(second,college),[],college+' second list');
    assert.deepEqual(preview(outside,college),['college-list'],college+' outside');
  }
  assert.deepEqual(preview('bless',''),['unknown-college']);
  assert.throws(()=>preview('bless','lost-college'),{status:422});
  assert.throws(()=>store.configureInitiateSpell({...request(spell('bless'),'lorehold','wis'),classId:'cleric'}),{status:422});
  assert.throws(()=>store.configureInitiateSpell(request(spell('bless'),'lorehold','con')),{status:422});
  const choice=request(spell('bless'),'lorehold','cha');
  const confirmed=store.configureInitiateSpell(choice);
  assert.equal(row(confirmed,feat).ability,'cha');
  assert.equal(row(confirmed,feat).initiate.collegeId,'lorehold');
  assert.equal(store.configureInitiateSpell(choice).replayed,true);
  assert.throws(()=>store.configureInitiateSpell({...choice,ability:'wis'}),{status:409});
  const {characterSheet}=store.read();
  store.saveCharacterSheet({...header(store),sheet:{...characterSheet,counters:characterSheet.counters.map(counter=>
    counter.id===counterId?{...counter,name:'Ручное имя',max:3,current:1}:counter)}});
  for(const id of [counterId,markCounter])store.changeCharacterCounter({...header(store),counterId:id,delta:-1});
  const changed=store.configureInitiateSpell(request(spell('bless'),'prismari','int',true));
  assert.deepEqual(row(changed,feat).choice.warnings,['college-list']);
  assert.equal(row(changed,feat).choice.agreedWithGm,true);
  assert.equal(row(changed,feat).ability,'int');
  const balance=(result,id)=>result.characterSheet.counters.find(counter=>counter.id===id);
  assert.deepEqual(balance(changed,counterId),{id:counterId,name:'Ручное имя',max:3,current:0});
  assert.deepEqual(changed.spellbook,gained.spellbook);
  assert.deepEqual(changed.characterStats,gained.characterStats);
  assert.deepEqual(changed.state.slots,gained.state.slots);
  const file=store.exportActive(17);
  assert.throws(()=>store.exportActive(16),{status:409});
  const importFile=value=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:value});
  assert.throws(()=>importFile({...file,catalog:{...file.catalog,entries:file.catalog.entries.filter(entry=>entry.id!==spell('bless'))}}),{status:422});
  const imported=importFile(file);
  assert.deepEqual(row(imported,feat),row(changed,feat));
  const short=store.shortRestProfile(header(store));
  assert.equal(balance(short,counterId).current,0);
  assert.equal(balance(short,markCounter).current,1);
  const cleared=store.configureInitiateSpell(request(null,'prismari','int'));
  assert.equal(row(cleared,feat).choice,undefined);
  assert.equal(row(cleared,feat).initiate.collegeId,'prismari');
  assert.equal(row(cleared,feat).ability,'int');
  const current=store.read().state;
  const long=store.restProfile({...header(store),label:'Длительный отдых',state:{...current,hp:current.maxHp,tempHp:0,concentration:null}});
  assert.equal(balance(long,counterId).current,3);
  assert.throws(()=>startupOptions({database:':memory:',strixhavenSpellWrites:'1'}),/SKAZ_STRIXHAVEN_SPELL_WRITES/u);
});

test('Divinely Favored shares one chosen ability while preserving two independent uses',t=>{
  const flags={classAdvancement:true,featWrites:true,featCounterWrites:true,dragonlanceMagicCounterWrites:true,divinelyFavoredSpellWrites:true};
  const store=openStore(':memory:',flags),receiver=openStore(':memory:',flags);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  const featId='legacy:2014:mechanic:feat-divinely-favored',spell=slug=>'srd51:2014:spell:'+slug;
  const request=(spellId,alignment,ability,agreedWithGm=false)=>({...header(store),featId,spellId,alignment,ability,agreedWithGm});
  const choose=(...details)=>store.configureInitiateSpell(request(...details));
  const preview=(slug,alignment)=>store.initiateSpellPreview(new URLSearchParams({featId,spellId:spell(slug),alignment})).warnings;
  assert.throws(()=>choose(spell('bless'),'good','int'),{status:409});
  const gained=store.advanceCharacter(advancement(store,{feat:{catalogId:featId}}));
  const [source]=gained.initiateSpells;
  const fixed=source.fixedSpell.counterId,selected=source.counterId;
  assert.equal(source.fixedSpell.id,spell('augury'));
  assert.deepEqual(source.recovery,['long-rest']);
  assert.deepEqual(source.fixedSpell.recovery,['long-rest']);
  assert.notEqual(fixed,selected);
  for(const [alignment,allowed,other] of [['good','bless','goodberry'],['neutral','goodberry','hellish-rebuke'],
    ['evil','hellish-rebuke','bless']]){
    assert.deepEqual(preview(allowed,alignment),[]);
    assert.deepEqual(preview(other,alignment),['alignment-list']);
  }
  assert.deepEqual(preview('bless',''),['unknown-alignment']);
  assert.throws(()=>preview('bless','lawful-good'),{status:422});
  const savedRequest=request(spell('bless'),'good','cha');
  const saved=store.configureInitiateSpell(savedRequest);
  assert.equal(saved.initiateSpells[0].ability,'cha');
  assert.equal(store.configureInitiateSpell(savedRequest).replayed,true);
  assert.throws(()=>store.configureInitiateSpell({...savedRequest,alignment:'evil'}),{status:409});
  const balance=(result,id)=>result.characterSheet.counters.find(row=>row.id===id).current;
  const spent=store.changeCharacterCounter({...header(store),counterId:selected,delta:-1});
  assert.equal(balance(spent,selected),0);
  assert.equal(balance(spent,fixed),1);
  store.changeCharacterCounter({...header(store),counterId:fixed,delta:-1});
  const changed=choose(spell('bless'),'neutral','wis',true);
  assert.equal(changed.initiateSpells[0].ability,'wis');
  assert.deepEqual(changed.initiateSpells[0].choice.warnings,['alignment-list']);
  assert.equal(changed.initiateSpells[0].choice.agreedWithGm,true);
  assert.equal(balance(changed,fixed),0);
  assert.equal(balance(changed,selected),0);
  assert.deepEqual(changed.spellbook,gained.spellbook);
  assert.deepEqual(changed.state.slots,gained.state.slots);
  const file=store.exportActive(17);
  for(const id of [spell('bless'),spell('augury')])assert.ok(file.catalog.entries.some(row=>row.id===id));
  const missingAugury={...file,catalog:{...file.catalog,entries:file.catalog.entries.filter(row=>row.id!==spell('augury'))}};
  assert.throws(()=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file:missingAugury}),{status:422});
  const imported=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(imported.initiateSpells,changed.initiateSpells);
  assert.equal(balance(imported,selected),0);
  assert.equal(balance(imported,fixed),0);
  assert.throws(()=>receiver.shortRestProfile(header(receiver)),{status:409});
  const current=receiver.read().state;
  const long=receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...current,hp:current.maxHp,tempHp:0,concentration:null}});
  assert.equal(balance(long,selected),1);
  assert.equal(balance(long,fixed),1);
  const cleared=choose(null,'neutral','wis');
  assert.equal(cleared.initiateSpells[0].choice,undefined);
  assert.equal(cleared.initiateSpells[0].fixedSpell.id,spell('augury'));
  assert.equal(cleared.initiateSpells[0].ability,'wis');
  assert.equal(balance(cleared,fixed),0);
  assert.throws(()=>startupOptions({database:':memory:',divinelyFavoredSpellWrites:'1'}),/SKAZ_DIVINELY_FAVORED_SPELL_WRITES/u);
});

test('feat ability counters preserve different dice sources and their own rest rules',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,abilityFeatCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  for(const pack of ['legacy-2014-phb-feats-remaining.json','legacy-2014-tasha-feats.json',
    'legacy-2014-xgte-feats.json','legacy-2014-setting-feats.json']){
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  }
  const manual={id:'manual-superiority',name:'Кость превосходства к6 · Воинский адепт',current:3,max:4};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,counters:[manual]}});
  const before=store.read();
  const cases=[
    [6,'martial-adept','martial-adept-superiority-die',1,['short-rest','long-rest']],
    [8,'metamagic-adept','metamagic-adept-points',2,['long-rest']],
    [12,'orcish-fury','orcish-fury-hit',1,['short-rest','long-rest']],
    [14,'strixhaven-mascot','strixhaven-mascot-swap',1,['long-rest']],
  ];
  const ids=[];
  const find=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  for(const [level,slug,resourceId,maximum,recovery] of cases){
    while(store.read().characterSheet.level<level-1)store.advanceCharacter(advancement(store));
    const catalogId='legacy:2014:mechanic:feat-'+slug;
    assert.deepEqual(multiclassFeatOptions(store.read(),lookup(store),level)
      .find(row=>row.id===catalogId).chargeRules,[{resourceId,maximum,recovery}]);
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const result=store.advanceCharacter(command);
    assert.equal(store.advanceCharacter(command).replayed,true);
    ids.push(result.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId);
  }
  assert.equal(new Set(ids).size,4);
  assert.equal(find(store,ids[0]).name,manual.name+' · 2');
  const balances=view=>ids.map(id=>[find(view,id).current,find(view,id).max]);
  assert.deepEqual(balances(store),[[1,1],[2,2],[1,1],[1,1]]);
  const state=store.read().state;
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  assert.deepEqual(store.read().state,state);
  store.shortRestProfile(header(store));
  assert.deepEqual(balances(store),[[1,1],[1,2],[1,1],[0,1]]);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:store.exportActive(17)});
  assert.deepEqual(balances(receiver),[[1,1],[1,2],[1,1],[0,1]]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...saved.state,hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[[1,1],[2,2],[1,1],[1,1]]);
  assert.deepEqual(find(receiver,manual.id),manual);
  assert.deepEqual(receiver.read().spellbook,before.spellbook);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',abilityFeatCounterWrites:'1'}),
    /SKAZ_ABILITY_FEAT_COUNTER_WRITES/u);
});

test('spell feats track one use per source and only the dragonmark recovers on a short rest',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,spellFeatCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of ['legacy-2014-phb-feats-remaining.json','legacy-2014-tasha-feats.json','legacy-2014-setting-feats.json']){
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  }
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,level:3}});
  for(const spell of ['misty-step','invisibility'])store.setSpell({...header(store),catalogId:'srd51:2014:spell:'+spell,status:'known'});
  const before=store.read();
  const rows=[
    [4,'magic-initiate',['magic-initiate-selected-spell']],
    [6,'artificer-initiate',['artificer-initiate-selected-spell']],
    [8,'strixhaven-initiate',['strixhaven-initiate-selected-spell']],
    [12,'aberrant-dragonmark',['aberrant-dragonmark-selected-spell']],
    [14,'fey-touched',['fey-touched-misty-step','fey-touched-selected-spell'],'srd51:2014:spell:misty-step'],
    [16,'shadow-touched',['shadow-touched-invisibility','shadow-touched-selected-spell'],'srd51:2014:spell:invisibility'],
  ];
  const ids=[];
  let mark;
  for(const [level,slug,resourceIds,spellId] of rows){
    const catalogId='legacy:2014:mechanic:feat-'+slug;
    while(store.read().characterSheet.level<level-1)store.advanceCharacter(advancement(store));
    const option=multiclassFeatOptions(store.read(),lookup(store),level).find(row=>row.id===catalogId);
    const recovery=slug==='aberrant-dragonmark'?['short-rest','long-rest']:['long-rest'];
    assert.deepEqual(option.chargeRules,resourceIds.map((resourceId,index)=>({
      resourceId,...(index===0&&spellId?{spellId}:{}),maximum:1,recovery,
    })));
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const result=store.advanceCharacter(command);
    const feat=result.classFeats.find(row=>row.catalogId===catalogId);
    assert.equal(store.advanceCharacter(command).replayed,true);
    ids.push(...(feat.chargeCounterId?[feat.chargeCounterId]:Object.values(feat.chargeCounters)));
    if(slug==='aberrant-dragonmark')mark=feat.chargeCounterId;
  }
  assert.equal(new Set(ids).size,8);
  assert.equal(store.read().proficiencyFeatCounterIds,undefined);
  const balance=view=>ids.map(id=>view.read().characterSheet.counters.find(counter=>counter.id===id).current);
  assert.deepEqual(balance(store),ids.map(()=>1));
  const state=store.read().state;
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  assert.deepEqual(store.read().state,state);
  store.shortRestProfile(header(store));
  const afterShort=ids.map(id=>Number(id===mark));
  assert.deepEqual(balance(store),afterShort);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:store.exportActive(17)});
  assert.deepEqual(balance(receiver),afterShort);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...saved.state,hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balance(receiver),ids.map(()=>1));
  assert.deepEqual(receiver.read().spellbook,before.spellbook);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',spellFeatCounterWrites:'1'}),
    /SKAZ_SPELL_FEAT_COUNTER_WRITES/u);
});

test('Dragonlance magic keeps selected spells, Augury and Magical Balance in separate reserves',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,dragonlanceMagicCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,level:3}});
  const auguryId='srd51:2014:spell:augury';
  store.setSpell({...header(store),catalogId:auguryId,status:'known'});
  const before=store.read();
  const cases=[
    [4,'divinely-favored',['divinely-favored-augury','divinely-favored-selected-spell']],
    [6,'adept-of-the-black-robes',['black-robes-selected-spell']],
    [8,'adept-of-the-red-robes',['red-robes-selected-spell','red-robes-magical-balance']],
    [12,'adept-of-the-white-robes',['white-robes-selected-spell']],
  ];
  const ids=[];
  const bookOf=view=>view.read().spellbook;
  const find=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  let balanceId;
  for(const [level,slug,resources] of cases){
    const catalogId='legacy:2014:mechanic:feat-'+slug;
    while(store.read().characterSheet.level<level-1)store.advanceCharacter(advancement(store));
    const preview=multiclassFeatOptions(store.read(),lookup(store),level).find(row=>row.id===catalogId);
    assert.deepEqual(preview.chargeRules.map(rule=>rule.resourceId),resources);
    assert.deepEqual(preview.chargeRules.flatMap(rule=>rule.spellId?[rule.spellId]:[]),slug==='divinely-favored'?[auguryId]:[]);
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const saved=store.advanceCharacter(command);
    const acquired=saved.classFeats.find(row=>row.catalogId===catalogId);
    const byResource=acquired.chargeCounters??{[resources[0]]:acquired.chargeCounterId};
    assert.equal(store.advanceCharacter(command).replayed,true);
    assert.deepEqual(Object.keys(byResource),resources);
    for(const id of Object.values(byResource))ids.push(id);
    if(slug==='adept-of-the-red-robes')balanceId=byResource['red-robes-magical-balance'];
  }
  const values=view=>ids.map(id=>[find(view,id).current,find(view,id).max]);
  const expected=(fixed,balance,maximum)=>ids.map(id=>id===balanceId?[balance,maximum]:[fixed,1]);
  assert.equal(new Set(ids).size,6);
  assert.deepEqual(store.read().proficiencyFeatCounterIds,[balanceId]);
  assert.deepEqual(store.read().featCounterMaxima.map(({counterId,maximum})=>[counterId,maximum]).sort(),
    ids.map(id=>[id,id===balanceId?4:1]).sort());
  assert.deepEqual(values(store),expected(1,4,4));
  const state=store.read().state;
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  assert.deepEqual(store.read().state,state);
  store.advanceCharacter(advancement(store));
  assert.throws(()=>store.shortRestProfile(header(store)),{status:409});
  assert.deepEqual(values(store),expected(0,4,5));
  assert.deepEqual(bookOf(store),before.spellbook);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,
    destination:'new-campaign',file:store.exportActive(17)});
  assert.deepEqual(values(receiver),expected(0,4,5));
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(values(receiver),expected(1,5,5));
  assert.deepEqual(bookOf(receiver),before.spellbook);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',dragonlanceMagicCounterWrites:'1'}),
    /SKAZ_DRAGONLANCE_MAGIC_COUNTER_WRITES/u);
});

test('Outlands and Portal Sense keep their limits separate from the other Misty Step',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,
    ancestryMagicCounterWrites:true,planarUtilityCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const name of ['legacy-2014-planar-feats.json','legacy-2014-xgte-feats.json']){
    store.catalog.importEntries(readPack(name),{apply:true,withBundledLinks:true});
  }
  for(const spell of ['misty-step','tongues']){
    store.setSpell({...header(store),catalogId:'srd51:2014:spell:'+spell,status:'known'});
  }
  const before=store.read();
  const acquire=slug=>{
    const catalogId='legacy:2014:mechanic:feat-'+slug;
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const saved=store.advanceCharacter(command);
    assert.equal(store.advanceCharacter(command).replayed,true);
    return saved.classFeats.find(row=>row.catalogId===catalogId);
  };
  const envoy=acquire('outlands-envoy').chargeCounters;
  store.advanceCharacter(advancement(store));
  const fey=acquire('fey-teleportation').chargeCounterId;
  for(let level=9;level<=11;level++)store.advanceCharacter(advancement(store));
  const sense=acquire('planar-wanderer').chargeCounterId;
  assert.deepEqual(Object.keys(envoy),['outlands-envoy-misty-step','outlands-envoy-tongues']);
  const [mist,tongues]=Object.values(envoy);
  const ids=[mist,tongues,fey,sense];
  const row=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=view=>ids.map(id=>row(view,id).current);
  assert.equal(new Set(ids).size,4);
  assert.match(row(store,mist).name,/Посол Внешних земель/u);
  assert.match(row(store,sense).name,/при обнаружении/u);
  store.changeCharacterCounter({...header(store),counterId:mist,delta:-1});
  assert.deepEqual(balances(store),[0,1,1,1]);
  for(const counterId of [tongues,fey,sense])store.changeCharacterCounter({...header(store),counterId,delta:-1});
  store.shortRestProfile(header(store));
  assert.deepEqual(balances(store),[0,0,1,0]);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const copy=source=>receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file:source});
  const invalid=structuredClone(file);
  invalid.advancement.events.find(row=>row.feat?.catalogId.endsWith(':feat-outlands-envoy'))
    .feat.chargeCounters['outlands-envoy-misty-step']=fey;
  assert.throws(()=>copy(invalid),{status:422});
  const saved=copy(file);
  assert.deepEqual(balances(receiver),[0,0,1,0]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...saved.state,hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[1,1,1,1]);
  assert.deepEqual(receiver.read().spellbook,before.spellbook);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',planarUtilityCounterWrites:'1'}),
    /SKAZ_PLANAR_UTILITY_COUNTER_WRITES/u);
});

test('Bigby feat counters retain individual spent uses through proficiency, rest and transfer',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,bigbyCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.importEntries(readPack('legacy-2014-bigby-feats.json'),{apply:true,withBundledLinks:true});
  const manual={id:'manual-stone',name:'Бросок камня',current:1,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,level:3,counters:[manual]}});
  const before=store.read();
  const optionsById=()=>new Map(multiclassFeatOptions(store.read(),lookup(store),17).map(row=>[row.id,row]));
  const initialOptions=optionsById();
  const cases=[
    [4,'strike-of-the-giants','giant-strike',2],
    [6,'guile-of-the-cloud-giant','giant-cloud-escape',3],
    [8,'ember-of-the-fire-giant','giant-searing-ignition',3],
    [12,'fury-of-the-frost-giant','giant-frigid-retaliation',4],
    [14,'keenness-of-the-stone-giant','giant-stone-throw',5],
    [16,'soul-of-the-storm-giant','giant-maelstrom-aura',5],
  ];
  const ids=[];
  const find=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=view=>ids.map(id=>[find(view,id).current,find(view,id).max]);
  for(const [level,slug,resourceId,maximum] of cases){
    const catalogId='legacy:2014:mechanic:feat-'+slug;
    const option=initialOptions.get(catalogId);
    assert.match(option.requirement,/^Требование:/u);
    assert.deepEqual(option.chargeRules,[{resourceId,maximum:6,maximumBasis:'proficiency-bonus',recovery:['long-rest']}]);
    while(store.read().characterSheet.level<level-1)store.advanceCharacter(advancement(store));
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const result=store.advanceCharacter(command);
    const origin=result.classFeats.find(row=>row.catalogId===catalogId);
    assert.equal(origin.agreedWithGm,true);
    assert.ok(origin.chargeCounterId.startsWith('feat-'+resourceId+'-'));
    assert.equal(store.advanceCharacter(command).replayed,true);
    assert.deepEqual([find(store,origin.chargeCounterId).current,find(store,origin.chargeCounterId).max],[maximum,maximum]);
    if(slug==='keenness-of-the-stone-giant')assert.equal(find(store,origin.chargeCounterId).name,manual.name+' · 2');
    ids.push(origin.chargeCounterId);
  }
  assert.equal(initialOptions.get('legacy:2014:mechanic:feat-vigor-of-the-hill-giant').chargeRules,undefined);
  assert.deepEqual(initialOptions.get('legacy:2014:mechanic:feat-rune-shaper').chargeRules,[{
    resourceId:'rune-shaper-comprehend-languages',spellId:'srd51:2014:spell:comprehend-languages',
    maximum:1,recovery:['long-rest'],
  }]);
  assert.equal(new Set(ids).size,cases.length);
  assert.deepEqual(store.read().proficiencyFeatCounterIds,ids);
  const effectState=store.read().state;
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  assert.deepEqual(store.read().state,effectState);
  store.advanceCharacter(advancement(store));
  assert.deepEqual(balances(store),ids.map(()=>[5,6]));
  assert.throws(()=>store.shortRestProfile(header(store)),{status:409});
  assert.deepEqual(balances(store),ids.map(()=>[5,6]));
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(balances(receiver),ids.map(()=>[5,6]));
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),ids.map(()=>[6,6]));
  assert.deepEqual(find(receiver,manual.id),manual);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',bigbyCounterWrites:'1'}),
    /SKAZ_BIGBY_COUNTER_WRITES/u);
});

test('Solamnia feat uses scale with total proficiency and recover only on a long rest',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,solamniaCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.importEntries(readPack('legacy-2014-dragonlance-feats.json'),{apply:true,withBundledLinks:true});
  const manual={id:'manual-command',name:'Командный клич',current:1,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,level:3,counters:[manual]}});
  const before=store.read();
  const choice=name=>({feat:{catalogId:'legacy:2014:mechanic:feat-'+name,agreedWithGm:true}});
  const acquire=name=>{
    const selected=choice(name);
    const command=advancement(store,selected);
    const result=store.advanceCharacter(command);
    assert.equal(store.advanceCharacter(command).replayed,true);
    return result.classFeats.find(feat=>feat.catalogId===selected.feat.catalogId).chargeCounterId;
  };
  const squire=acquire('squire-of-solamnia');
  store.advanceCharacter(advancement(store));
  const crown=acquire('knight-of-the-crown');
  store.advanceCharacter(advancement(store));
  const rose=acquire('knight-of-the-rose');
  for(let level=9;level<=11;level++)store.advanceCharacter(advancement(store));
  const sword=acquire('knight-of-the-sword');
  const ids=[squire,crown,rose,sword];
  const find=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=view=>ids.map(id=>[find(view,id).current,find(view,id).max]);
  assert.equal(new Set(ids).size,4);
  assert.equal(find(store,crown).name,manual.name+' · 2');
  assert.deepEqual(store.read().proficiencyFeatCounterIds,ids);
  assert.deepEqual(balances(store),[[4,4],[4,4],[4,4],[4,4]]);
  const effectsBefore=store.read().state;
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  assert.deepEqual(store.read().state,effectsBefore);
  store.advanceCharacter(advancement(store));
  assert.deepEqual(balances(store),[[4,5],[4,5],[4,5],[4,5]]);
  assert.throws(()=>store.shortRestProfile(header(store)),{status:409});
  assert.deepEqual(balances(store),[[4,5],[4,5],[4,5],[4,5]]);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(balances(receiver),[[4,5],[4,5],[4,5],[4,5]]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[[5,5],[5,5],[5,5],[5,5]]);
  assert.deepEqual(find(receiver,manual.id),manual);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',solamniaCounterWrites:'1'}),
    /SKAZ_SOLAMNIA_COUNTER_WRITES/u);
});

test('Planescape feat uses scale with total proficiency and recover only on a long rest',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,planarFeatCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.importEntries(readPack('legacy-2014-planar-feats.json'),{apply:true,withBundledLinks:true});
  const manual={id:'manual-stasis',name:'Стазисный удар',current:1,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,counters:[manual]}});
  const before=store.read();
  const choice=name=>({feat:{catalogId:'legacy:2014:mechanic:feat-'+name,agreedWithGm:true}});
  const acquire=name=>{
    const selected=choice(name);
    const command=advancement(store,selected);
    const result=store.advanceCharacter(command);
    assert.equal(store.advanceCharacter(command).replayed,true);
    return result.classFeats.find(feat=>feat.catalogId===selected.feat.catalogId).chargeCounterId;
  };
  const order=acquire('agent-of-order');
  store.advanceCharacter(advancement(store));
  const avarice=acquire('baleful-scion');
  for(let level=9;level<=11;level++)store.advanceCharacter(advancement(store));
  const pain=acquire('righteous-heritor');
  const ids=[order,avarice,pain];
  const find=(view,id)=>view.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=view=>ids.map(id=>[find(view,id).current,find(view,id).max]);
  assert.equal(new Set(ids).size,3);
  assert.equal(find(store,order).name,manual.name+' · 2');
  assert.deepEqual(store.read().proficiencyFeatCounterIds,ids);
  assert.deepEqual(balances(store),[[4,4],[4,4],[4,4]]);
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  store.advanceCharacter(advancement(store));
  assert.deepEqual(balances(store),[[4,5],[4,5],[4,5]]);
  assert.throws(()=>store.shortRestProfile(header(store)),{status:409});
  assert.deepEqual(balances(store),[[4,5],[4,5],[4,5]]);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(balances(receiver),[[4,5],[4,5],[4,5]]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[[5,5],[5,5],[5,5]]);
  assert.deepEqual(find(receiver,manual.id),manual);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',planarFeatCounterWrites:'1'}),
    /SKAZ_PLANAR_FEAT_COUNTER_WRITES/u);
});

test('ancestry magic tracks fixed free uses independently across both rests and preserves the prepared book',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,ancestryMagicCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of ['legacy-2014-setting-feats.json','legacy-2014-xgte-feats.json']){
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  }
  const manual={id:'manual-drow-levitate',name:'Левитация · без ячейки',current:0,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,ancestry:'Дроу',counters:[manual]}});
  for(const spell of ['levitate','disguise-self','misty-step']){
    store.setSpell({...header(store),catalogId:'srd51:2014:spell:'+spell,status:'prepared'});
  }
  const before=store.read();
  const source=name=>'legacy:2014:mechanic:feat-'+name;
  const acquire=name=>{
    const catalogId=source(name);
    const command=advancement(store,{feat:{catalogId,agreedWithGm:true}});
    const result=store.advanceCharacter(command);
    assert.equal(store.advanceCharacter(command).replayed,true);
    return result.classFeats.find(row=>row.catalogId===catalogId);
  };
  const drow=acquire('drow-high-magic').chargeCounters;
  store.advanceCharacter(advancement(store));
  const gnome=acquire('svirfneblin-magic').chargeCounters;
  for(let level=9;level<=11;level++)store.advanceCharacter(advancement(store));
  const teleport=acquire('fey-teleportation').chargeCounterId;
  assert.deepEqual(Object.keys(drow),['drow-levitate','drow-dispel-magic']);
  assert.deepEqual(Object.keys(gnome),['svirfneblin-blindness-deafness','svirfneblin-blur','svirfneblin-disguise-self']);
  assert.match(teleport,/^feat-fey-teleportation-misty-step-[a-f0-9]{32}$/u);
  const ids=[...Object.values(drow),...Object.values(gnome),teleport];
  const row=(target,id)=>target.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=target=>ids.map(id=>row(target,id).current);
  assert.equal(new Set(ids).size,6);
  assert.deepEqual(new Set(store.read().characterSheet.counters
    .filter(counter=>counter.id.startsWith('feat-')).map(counter=>counter.id)),new Set(ids));
  assert.equal(row(store,drow['drow-levitate']).name,manual.name+' · 2');
  for(const counterId of ids)store.changeCharacterCounter({...header(store),counterId,delta:-1});
  store.shortRestProfile(header(store));
  assert.deepEqual(balances(store),[0,0,0,0,0,1]);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(balances(receiver),[0,0,0,0,0,1]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[1,1,1,1,1,1]);
  assert.deepEqual(row(receiver,manual.id),manual);
  assert.deepEqual(receiver.read().spellbook,before.spellbook);

  const full=openStore(':memory:',options);
  t.after(()=>full.close());
  prepare(full);
  full.catalog.importEntries(readPack('legacy-2014-setting-feats.json'),{apply:true,withBundledLinks:true});
  const existing=Array.from({length:18},(_,index)=>({id:'manual-limit-'+index,name:'Запас '+index,current:0,max:1}));
  full.saveCharacterSheet({...header(full),sheet:{...full.read().characterSheet,counters:existing}});
  const savedWithoutPools=full.advanceCharacter(advancement(full,{feat:{catalogId:source('svirfneblin-magic')}}));
  assert.equal(savedWithoutPools.classFeats[0].catalogId,source('svirfneblin-magic'));
  assert.equal(savedWithoutPools.classFeats[0].chargeCounters,undefined);
  assert.deepEqual(savedWithoutPools.characterSheet.counters,existing);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',ancestryMagicCounterWrites:'1'}),
    /SKAZ_ANCESTRY_MAGIC_COUNTER_WRITES/u);
});

test('Gem and Metallic Dragon gains scale two reactions while retaining the independent healing use',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,
    dragonGiftCounterWrites:true,fadeAwayCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for(const pack of ['legacy-2014-setting-feats.json','legacy-2014-xgte-feats.json']){
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  }
  const manual={id:'manual-gem-retaliation',name:'Телекинетическое возмездие',current:0,max:5};
  const cure='srd51:2014:spell:cure-wounds';
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,counters:[manual]}});
  store.setSpell({...header(store),catalogId:cure,status:'prepared'});
  const before=store.read();
  const acquired=store.advanceCharacter(advancement(store,{feat:{catalogId:gemDragonId}}));
  const gem=acquired.classFeats.find(row=>row.catalogId===gemDragonId).chargeCounterId;
  assert.match(gem,/^feat-gem-dragon-retaliation-[a-f0-9]{32}$/u);
  store.advanceCharacter(advancement(store));
  const request=advancement(store,{feat:{catalogId:metallicDragonId}});
  const granted=store.advanceCharacter(request);
  const metallic=granted.classFeats.find(row=>row.catalogId===metallicDragonId).chargeCounters;
  const heal=metallic['metallic-dragon-healing'],wings=metallic['metallic-dragon-wings'];
  assert.equal(store.advanceCharacter(request).replayed,true);
  assert.equal(new Set([gem,heal,wings]).size,3);
  assert.deepEqual(granted.proficiencyFeatCounterIds,[gem,wings]);
  const row=(target,id)=>target.read().characterSheet.counters.find(counter=>counter.id===id);
  const balances=target=>[gem,heal,wings].map(id=>[row(target,id).current,row(target,id).max]);
  assert.deepEqual(balances(store),[[3,3],[1,1],[3,3]]);
  assert.equal(row(store,gem).name,manual.name+' · 2');
  for(const counterId of [gem,heal,wings]){
    store.changeCharacterCounter({...header(store),counterId,delta:-1});
  }
  assert.deepEqual(balances(store),[[2,3],[0,1],[2,3]]);
  store.advanceCharacter(advancement(store));
  assert.deepEqual(balances(store),[[3,4],[0,1],[3,4]]);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  assert.deepEqual(store.read().spellbook,before.spellbook);
  const file=store.exportActive(17);
  const copy=source=>receiver.importActive({
    mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file:source,
  });
  const duplicate=structuredClone(file);
  duplicate.advancement.events.find(event=>event.feat?.catalogId===metallicDragonId).feat.chargeCounters['metallic-dragon-wings']=gem;
  assert.throws(()=>copy(duplicate),{status:422});
  const saved=copy(file);
  assert.deepEqual(balances(receiver),[[3,4],[0,1],[3,4]]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...saved.state,hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(balances(receiver),[[4,4],[1,1],[4,4]]);
  assert.deepEqual(row(receiver,manual.id),manual);
  assert.deepEqual(receiver.read().spellbook,before.spellbook);

  const full=openStore(':memory:',options);
  t.after(()=>full.close());
  prepare(full);
  full.catalog.importEntries(readPack('legacy-2014-setting-feats.json'),{apply:true,withBundledLinks:true});
  const existing=Array.from({length:19},(_,index)=>({id:'manual-limit-'+index,name:'Запас '+index,current:0,max:1}));
  full.saveCharacterSheet({...header(full),sheet:{...full.read().characterSheet,counters:existing}});
  const result=full.advanceCharacter(advancement(full,{feat:{catalogId:metallicDragonId}}));
  assert.equal(result.classFeats[0].catalogId,metallicDragonId);
  assert.equal(result.classFeats[0].chargeCounters,undefined);
  assert.deepEqual(result.characterSheet.counters,existing);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',dragonGiftCounterWrites:'1'}),
    /SKAZ_DRAGON_GIFT_COUNTER_WRITES/u);
});

test('Chromatic Dragon keeps two pools, spent uses across proficiency changes and a transferred manual maximum',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,
    fadeAwayCounterWrites:true,chromaticDragonCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  for(const pack of ['legacy-2014-setting-feats.json','legacy-2014-xgte-feats.json']){
    store.catalog.importEntries(readPack(pack),{apply:true,withBundledLinks:true});
  }
  const fixed={id:'manual-dragon-resistance',name:'Мгновенное сопротивление',current:0,max:5};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,counters:[fixed]}});
  const request=advancement(store,{feat:{catalogId:chromaticDragonId}});
  const acquired=store.advanceCharacter(request);
  const {chargeCounters}=acquired.classFeats.find(row=>row.catalogId===chromaticDragonId);
  const infusion=chargeCounters['chromatic-dragon-infusion'];
  const resistance=chargeCounters['chromatic-dragon-resistance'];
  const row=(target,id)=>target.read().characterSheet.counters.find(counter=>counter.id===id);
  const uses=(target,id)=>[row(target,id).current,row(target,id).max];
  const spend=(target,counterId)=>target.changeCharacterCounter({...header(target),counterId,delta:-1});
  assert.deepEqual(uses(store,infusion),[1,1]);
  assert.deepEqual(uses(store,resistance),[3,3]);
  assert.deepEqual(acquired.proficiencyFeatCounterIds,[resistance]);
  assert.equal(row(store,resistance).name,fixed.name+' · 2');
  assert.equal(store.advanceCharacter(request).replayed,true);
  spend(store,resistance);
  spend(store,infusion);
  store.advanceCharacter(advancement(store));
  const rested=store.advanceCharacter(advancement(store,{feat:{catalogId:fadeAwayId,agreedWithGm:true}}));
  const fade=rested.classFeats.find(row=>row.catalogId===fadeAwayId).chargeCounterId;
  spend(store,fade);
  store.shortRestProfile(header(store));
  assert.deepEqual(uses(store,fade),[1,1]);
  assert.deepEqual(uses(store,infusion),[0,1]);
  assert.deepEqual(uses(store,resistance),[2,3]);
  store.advanceCharacter(advancement(store));
  assert.deepEqual(uses(store,resistance),[3,4]);
  assert.deepEqual(uses(store,infusion),[0,1]);
  const manualCap=target=>({...target.read().characterSheet,counters:target.read().characterSheet.counters
    .map(counter=>counter.id===resistance?{...counter,max:5}:counter)});
  store.saveCharacterSheet({...header(store),sheet:manualCap(store)});
  const unmarked={...store.read().characterSheet,counters:store.read().characterSheet.counters
    .map(({maximumOverridden,...counter})=>counter)};
  store.saveCharacterSheet({...header(store),sheet:unmarked});
  assert.equal(row(store,resistance).maximumOverridden,true);
  const file=store.exportActive(17);
  const receive=file=>receiver.importActive({
    mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file,
  });
  const orphaned=structuredClone(file);
  orphaned.characterSheet.counters.find(counter=>counter.id===fixed.id).maximumOverridden=true;
  assert.throws(()=>receive(orphaned),{status:422});
  const transferred=receive(file);
  assert.deepEqual(transferred.characterSheet,store.read().characterSheet);
  assert.deepEqual(uses(receiver,resistance),[3,5]);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',
    state:{...transferred.state,hp:transferred.state.maxHp,tempHp:0,concentration:null}});
  assert.deepEqual(uses(receiver,resistance),[5,5]);
  assert.deepEqual(uses(receiver,infusion),[1,1]);
  assert.deepEqual(row(receiver,fixed.id),fixed);
  assert.equal(row(receiver,resistance).maximumOverridden,true);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',chromaticDragonCounterWrites:'1'}),
    /SKAZ_CHROMATIC_DRAGON_COUNTER_WRITES/u);
});

test('Chromatic Dragon skips both grants without a known maximum and retains explicit manual limits',()=>{
  const snapshot={advancementFeatCounterWritesEnabled:true,advancementChromaticDragonCounterWritesEnabled:true};
  const feat={catalogId:chromaticDragonId,agreedWithGm:false};
  const event=randomUUID();
  assert.deepEqual(allocateFeatCounters(snapshot,feat,[],event,21),{unavailable:'unknown-maximum'});
  const grant=allocateFeatCounters(snapshot,feat,[],event,12);
  const [infusion,resistance]=grant.counters;
  const spent={...resistance,current:1};
  const custom={...spent,maximumOverridden:true};
  assert.deepEqual(resizeFeatCounters([infusion,spent],[grant.feat],12,13),[infusion,{...spent,max:5,current:2}]);
  assert.deepEqual(resizeFeatCounters([infusion,custom],[grant.feat],12,13),[infusion,custom]);
  const exceptional={...resistance,current:7};
  assert.deepEqual(resizeFeatCounters([exceptional],[grant.feat],12,13),[{...exceptional,max:5}]);
  assert.deepEqual(resizeFeatCounters([spent],[grant.feat],12,21),[spent]);
});

test('Second Chance restores on explicit initiative or rest and keeps other pools and game state',t=>{
  const options={classAdvancement:true,featWrites:true,featCounterWrites:true,secondChanceCounterWrites:true};
  const store=openStore(':memory:',options),receiver=openStore(':memory:',options);
  t.after(()=>{store.close();receiver.close();});
  prepare(store);
  install(store);
  store.catalog.importEntries(readPack('legacy-2014-xgte-feats.json'),{apply:true,withBundledLinks:true});
  const manual={id:'manual-second-chance',name:'Второй шанс',current:0,max:2};
  store.saveCharacterSheet({...header(store),sheet:{...store.read().characterSheet,ancestry:'Полурослик',counters:[manual]}});
  const acquisition=advancement(store,{feat:{catalogId:'legacy:2014:mechanic:feat-second-chance'}});
  const learned=store.advanceCharacter(acquisition);
  const use=learned.classFeats[0].chargeCounterId;
  assert.match(use,/^feat-second-chance-[a-f0-9]{32}$/u);
  assert.equal(store.advanceCharacter(acquisition).replayed,true);
  store.advanceCharacter(advancement(store));
  store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}}));
  const lucky=store.read().classFeats.find(row=>row.catalogId===luckyId).chargeCounterId;
  const spend=(target,counterId)=>target.changeCharacterCounter({...header(target),counterId,delta:-1});
  const remaining=(target,id)=>target.read().characterSheet.counters.find(row=>row.id===id).current;
  const initiative=target=>({...header(target),sessionId:target.read().context.sessionId});
  assert.throws(()=>store.confirmProfileInitiative(initiative(store)),{status:409});
  spend(store,use);
  spend(store,lucky);
  const before=store.read(),mark=initiative(store);
  assert.deepEqual(before.initiativeFeatCounterIds,[use]);
  assert.throws(()=>store.confirmProfileInitiative({...mark,sessionId:'wrong-session'}),{status:409});
  assert.throws(()=>store.confirmProfileInitiative({...mark,rolled:true}),{status:422});
  assert.deepEqual(store.read(),before);
  const restored=store.confirmProfileInitiative(mark);
  assert.deepEqual(restored.state,before.state);
  assert.equal(remaining(store,use),1);
  assert.equal(remaining(store,lucky),2);
  spend(store,use);
  assert.equal(store.confirmProfileInitiative(mark).replayed,true);
  assert.equal(remaining(store,use),0);
  store.shortRestProfile(header(store));
  assert.equal(remaining(store,use),1);
  assert.equal(remaining(store,lucky),2);
  spend(store,use);
  const file=store.exportActive(17);
  const saved=receiver.importActive({mutationId:randomUUID(),expectedRevision:receiver.read().revision,destination:'new-campaign',file});
  assert.deepEqual(saved.initiativeFeatCounterIds,[use]);
  assert.equal(remaining(receiver,use),0);
  receiver.restProfile({...header(receiver),label:'Длительный отдых',state:{...saved.state,
    hp:saved.state.maxHp,tempHp:0,concentration:null}});
  assert.equal(remaining(receiver,use),1);
  assert.equal(remaining(receiver,lucky),3);
  assert.deepEqual(receiver.read().characterSheet.counters.find(row=>row.id===manual.id),manual);
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',secondChanceCounterWrites:'1'}),
    /SKAZ_SECOND_CHANCE_COUNTER_WRITES/u);
});

test('compatibility mode reads and restores published balances while pausing new bindings', t => {
  const directory=mkdtempSync(join(tmpdir(),'skaz-lucky-compatible-'));
  const file=join(directory,'character.sqlite');
  const base={classAdvancement:true,featWrites:true};
  const writer=openStore(file,{...base,featCounterWrites:true});
  try{
    prepare(writer);
    install(writer);
    writer.advanceCharacter(advancement(writer,{feat:{catalogId:luckyId}}));
  }finally{writer.close();}
  const reader=openStore(file,base);
  const baseline=openStore(':memory:',base);
  t.after(()=>{
    reader.close();
    baseline.close();
    for(const suffix of ['','-wal','-shm','-journal'])rmSync(file+suffix,{force:true});
    rmdirSync(directory);
  });
  const current=reader.read();
  const [{chargeCounterId}]=current.classFeats;
  assert.equal(current.advancementFeatCounterWritesEnabled,undefined);
  const exported=reader.exportActive(17);
  assert.equal(exported.characterSheet.counters.find(row=>row.id===chargeCounterId).current,3);
  reader.changeCharacterCounter({...header(reader),counterId:chargeCounterId,delta:-1});
  assert.equal(featCounterRecovery(reader.read(),'long-rest').length,1);
  assert.throws(()=>baseline.importActive({mutationId:randomUUID(),expectedRevision:baseline.read().revision,
    destination:'new-campaign',file:exported}),{status:403});
  prepare(baseline);
  install(baseline);
  const saved=baseline.advanceCharacter(advancement(baseline,{feat:{catalogId:luckyId}}));
  assert.equal(saved.classFeats[0].catalogId,luckyId);
  assert.equal(saved.classFeats[0].chargeCounterId,undefined);
  assert.deepEqual(saved.characterSheet.counters,[]);
  assert.throws(()=>openStore(':memory:',{classAdvancement:true,featCounterWrites:true}),{status:422});
  assert.throws(()=>startupOptions({database:':memory:',classAdvancement:'1',featCounterWrites:'1'}),/SKAZ_FEAT_COUNTER_WRITES/u);
  assert.equal(startupOptions({database:':memory:',classAdvancement:'1',featWrites:'1',featCounterWrites:'1'}).featCounterWrites,true);
});

test('Lucky preserves a full sheet and records an advisory without creating an unbound balance', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true, featCounterWrites: true });
  t.after(() => store.close());
  prepare(store);
  install(store);
  const counters = Array.from({ length: 20 }, (_, index) => ({
    id: 'manual-row-' + index, name: 'Ручной запас ' + index, current: 1, max: 2,
  }));
  store.saveCharacterSheet({ ...header(store), sheet: { ...store.read().characterSheet, counters } });
  const view = advancementView(store.read(), 'fighter', lookup(store));
  assert.match(view.featOptions.find(row => row.id === luckyId).warnings.join(' '), /20 счётчиков/u);
  const saved = store.advanceCharacter(advancement(store, { feat: { catalogId: luckyId } }));
  assert.equal(saved.characterSheet.level, 6);
  assert.equal(saved.classFeats[0].catalogId, luckyId);
  assert.equal(saved.classFeats[0].chargeCounterId, undefined);
  assert.deepEqual(saved.characterSheet.counters, counters);
});

test('Fighter level six selects a reviewed feat with an unmet prerequisite, persists once, and preserves it on later levels', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => { store.close(); receiver.close(); });
  prepare(store);
  install(store);
  const former = store.read();
  const view = advancementView(former, 'fighter', lookup(store));
  assert.equal(view.featOptions.length, 8);
  assert.match(view.featOptions.find(feat => feat.id === grapplerId).warnings[0], /Сила 13/);
  const command = advancement(store, { feat: { catalogId: grapplerId } });
  const saved = store.advanceCharacter(command);
  assert.equal(saved.characterSheet.level, 6);
  assert.deepEqual(saved.characterStats.abilities, former.characterStats.abilities);
  assert.equal(saved.state.maxHp, former.state.maxHp + 8);
  assert.deepEqual(saved.classFeats, [{ classId: 'fighter', classLevel: 6, name: 'Борец', catalogId: grapplerId, agreedWithGm: false }]);
  assert.equal(store.advanceCharacter(command).replayed, true);
  assert.throws(() => store.advanceCharacter({ ...command, mutationId: randomUUID() }), { status: 409 });

  const seven = advancementView(store.read(), 'fighter', lookup(store));
  assert.equal(seven.featOptions, undefined);
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId } })), { status: 422 });
  assert.deepEqual(store.advanceCharacter(advancement(store)).classFeats, saved.classFeats);
  const eight = advancementView(store.read(), 'fighter', lookup(store));
  assert.match(eight.featOptions.find(feat => feat.id === grapplerId).warnings.join(' '), /повторно/);
  const repeat = store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId, agreedWithGm: true } }));
  assert.equal(repeat.classFeats.length, 2);
  assert.equal(repeat.classFeats[1].agreedWithGm, true);
  assert.throws(() => store.exportActive(12), { status: 409 });
  for (const version of [13, 14, 15, 16]) {
    const file = store.exportActive(version);
    const expected = lookup(store)(grapplerId);
    assert.deepEqual(file.catalog.entries.filter(entry => entry.id === grapplerId), [expected]);
    assert.ok(expected.links.length > 0);
    for (const id of expected.links) assert.ok(file.catalog.entries.some(entry => entry.id === id));
    const imported = receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file });
    assert.deepEqual(imported.classFeats, repeat.classFeats);
    assert.deepEqual(receiver.catalog.lookup(new URLSearchParams({id:grapplerId})).entry, expected);
    assert.deepEqual(imported.advancement, repeat.advancement);
    assert.deepEqual(receiver.exportActive(version).advancement, file.advancement);
  }
  const bad = store.exportActive(15);
  bad.advancement.events.find(event => event.level === 7).feat = { catalogId: grapplerId, agreedWithGm: false };
  const before = receiver.read();
  assert.throws(() => receiver.importActive({ mutationId: randomUUID(), expectedRevision: before.revision, destination: 'new-campaign', file: bad }), { status: 422 });
  assert.deepEqual(receiver.read(), before);
});

test('v16 rejects an edited feat snapshot but still imports older files with only the recorded feat ID', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => { store.close(); receiver.close(); });
  prepare(store);
  install(store);
  const original = store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId } }));
  const file = store.exportActive(16);
  const change = structuredClone(file);
  const record = change.catalog.entries.find(entry => entry.id === grapplerId);
  assert.ok(record);
  record.text = 'Вымышленная локальная правка.';
  const before = receiver.read();
  const importFile = file => receiver.importActive({mutationId:randomUUID(), expectedRevision:receiver.read().revision, destination:'new-campaign', file});
  assert.throws(() => importFile(change), { status: 422 });
  assert.deepEqual(receiver.read(), before);
  assert.throws(() => lookup(receiver)(grapplerId), { status: 404 });

  const previous = {...file,catalog:{schemaVersion:1,entries:[]}};
  const restored = importFile(previous);
  assert.deepEqual(restored.classFeats, original.classFeats);
  assert.deepEqual(receiver.exportActive(16).catalog.entries, []);

  receiver.catalog.importEntries({schemaVersion:1,entries:[{...record,links:[]}]},{apply:true});
  const withLocalCard = receiver.read();
  assert.throws(() => importFile(file), {status:409});
  assert.deepEqual(receiver.read(),withLocalCard);
  assert.equal(lookup(receiver)(grapplerId).text,record.text);
  assert.deepEqual(receiver.exportActive(16).catalog.entries,[]);
});


test('an installed personal dependency does not make an exported acquired feat unverifiable', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-export-dependency-'));
  const filename = join(directory, 'fixture.sqlite');
  const source = openStore(filename, { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const db = new DatabaseSync(filename);
  t.after(() => { db.close(); source.close(); receiver.close(); rmSync(directory, { recursive: true, force: true }); });
  const alertId = 'legacy:2014:mechanic:feat-alert';
  prepare(source);
  install(source);
  source.advanceCharacter(advancement(source, { feat: { catalogId: grapplerId, agreedWithGm: true } }));
  source.advanceCharacter(advancement(source));
  const saved = source.advanceCharacter(advancement(source, { feat: { catalogId: alertId } }));
  const [directRuleId] = lookup(source)(grapplerId).links;
  const [linkedId] = lookup(source)(directRuleId).links;
  const linked = lookup(source)(linkedId);
  const former = source.exportActive(16);
  const snapshot = former.catalog.entries.find(entry => entry.id === linkedId);
  assert.deepEqual(snapshot, linked);
  const altered = { ...linked, text: 'Personal replacement of a linked rule.' };
  snapshot.text = altered.text;
  const receiverBefore = receiver.read();
  assert.throws(() => receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiverBefore.revision, destination: 'new-campaign', file: former }), { status: 422 });
  assert.deepEqual(receiver.read(), receiverBefore);
  assert.throws(() => lookup(receiver)(linkedId), { status: 404 });

  const replace = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  replace.run(JSON.stringify(altered), linkedId);
  const readBeforeExport = source.read();
  for (const version of [13, 14, 15, 16]) {
    const file = source.exportActive(version);
    assert.deepEqual(file.advancement, saved.advancement);
    assert.deepEqual(file.catalog.entries.map(entry => entry.id), [alertId]);
    const imported = receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file });
    assert.deepEqual(imported.classFeats, saved.classFeats);
    assert.equal(lookup(receiver)(alertId).id, alertId);
    assert.throws(() => lookup(receiver)(grapplerId), { status: 404 });
  }
  db.prepare('DELETE FROM catalog_entries WHERE id=?').run(linkedId);
  assert.deepEqual(source.exportActive(16).catalog.entries.map(entry => entry.id), [alertId]);
  assert.deepEqual(source.read(), readBeforeExport);

  const [base] = readPack('srd51-items.json').entries;
  const item = { ...base, id: 'test:item:feat-reference', links: [grapplerId] };
  db.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)').run(linkedId, JSON.stringify(altered));
  source.catalog.importEntries({ schemaVersion: 1, entries: [item] }, { apply: true });
  source.addInventory({ ...header(source), catalogId: item.id, quantity: 1 });
  const inventoryRead = source.read();
  assert.throws(() => source.exportActive(16), { status: 409, message: 'Связанная карточка приобретённой черты не прошла проверку: ' + grapplerId });
  assert.deepEqual(source.read(), inventoryRead);
  replace.run(JSON.stringify(linked), linkedId);
  const repaired = source.exportActive(16);
  assert.deepEqual(repaired.inventory, [{ catalogId: item.id, quantity: 1 }]);
  assert.ok(repaired.catalog.entries.some(entry => entry.id === grapplerId));
});

test('missing and personal same-ID cards fail the canonical command but the manual choice is available', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => store.close());
  prepare(store);
  const change = advancement(store, { feat: { catalogId: grapplerId } });
  const before = store.read();
  assert.throws(() => store.advanceCharacter(change), { status: 409 });
  const privateCard = { ...featPack.entries.find(entry => entry.id === grapplerId), links: [], text: 'Тестовое правило ведущего.' };
  store.catalog.importEntries({ schemaVersion: 1, entries: [privateCard] }, { apply: true });
  assert.deepEqual(advancementView(store.read(), 'fighter', lookup(store)).featOptions, []);
  assert.throws(() => store.advanceCharacter(change), { status: 409 });
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { catalogId: 'legacy:2014:mechanic:feat-unknown' } })), { status: 422 });
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { name: 'Вручную' }, increases: {} })), { status: 422 });
  assert.deepEqual(store.read().state, before.state);
  assert.equal(store.read().characterSheet.level, 5);
  const manual = store.advanceCharacter(advancement(store, { feat: { name: ' '.repeat(120) + 'Знак ветра  ', agreedWithGm: true } }));
  assert.deepEqual(manual.classFeats, [{ classId: 'fighter', classLevel: 6, name: 'Знак ветра', catalogId: null, agreedWithGm: true }]);
});

test('one transaction protects feat history, schema capability, receipt and rollback on a late failure', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-history-'));
  const filename = join(directory, 'fixture.sqlite');
  const store = openStore(filename, { classAdvancement: true, featWrites: true });
  const db = new DatabaseSync(filename);
  t.after(() => { db.close(); store.close(); rmSync(directory, { recursive: true, force: true }); });
  prepare(store);
  install(store);
  const before = store.read();
  const command = advancement(store, { feat: { catalogId: grapplerId } });
  db.exec("CREATE TRIGGER fail_feat_audit BEFORE INSERT ON advancement_changes BEGIN SELECT RAISE(ABORT,'late feat audit'); END");
  assert.throws(() => store.advanceCharacter(command), /late feat audit/);
  assert.deepEqual(store.read(), before);
  const marker = other => other.prepare('SELECT version FROM class_advancement_schema').get().version;
  assert.equal(marker(db), 1);
  db.exec('DROP TRIGGER fail_feat_audit');
  assert.equal(store.advanceCharacter(command).classFeats.length, 1);
  assert.equal(marker(db), 17);
  const backupPath = join(directory, 'backup.sqlite');
  await store.backup(backupPath);
  const restored = openStore(backupPath, { classAdvancement: true, featWrites: true });
  try {
    assert.deepEqual(restored.read(), store.read());
    assert.equal(restored.advanceCharacter(command).replayed, true);
  } finally { restored.close(); }
  const oldMarker = new DatabaseSync(backupPath);
  oldMarker.exec('UPDATE class_advancement_schema SET version=16');
  oldMarker.close();
  assert.throws(() => openStore(backupPath, { classAdvancement: true, featWrites: true }), { status: 409 });
});

test('the compatibility release reads existing feat history with acquisition paused', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-paused-'));
  const filename = join(directory, 'fixture.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const writer = openStore(filename, { classAdvancement: true, featWrites: true });
  let first, saved, transfer;
  try {
    prepare(writer);
    install(writer);
    first = advancement(writer, { feat: { catalogId: grapplerId } });
    saved = writer.advanceCharacter(first);
    transfer = writer.exportActive(15);
  } finally { writer.close(); }
  const paused = openStore(filename, { classAdvancement: true });
  try {
    assert.equal(paused.read().advancementFeatsEnabled, undefined);
    assert.deepEqual(paused.read().classFeats, saved.classFeats);
    assert.deepEqual(paused.exportActive(15).advancement, transfer.advancement);
    assert.equal(paused.advanceCharacter(first).replayed, true);
    assert.throws(() => paused.importActive({ mutationId: randomUUID(), expectedRevision: paused.read().revision, destination: 'new-campaign', file: transfer }), { status: 403 });
    paused.advanceCharacter(advancement(paused));
    assert.equal(advancementView(paused.read(), 'fighter', lookup(paused)).featOptions, undefined);
    const before = paused.read();
    assert.throws(() => paused.advanceCharacter(advancement(paused, { feat: { name: 'Пробный выбор' } })), { status: 403 });
    assert.deepEqual(paused.read(), before);
    const gains = { str: 2, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    assert.deepEqual(paused.advanceCharacter(advancement(paused, { increases: gains })).classFeats, saved.classFeats);
  } finally { paused.close(); }
});

test('server startup accepts feat acquisition only with class advancement explicitly enabled', () => {
  assert.equal(startupOptions({ database: ':memory:' }).featWrites, undefined);
  assert.equal(startupOptions({ database: ':memory:', classAdvancement: '1', featWrites: '1' }).featWrites, true);
  assert.throws(() => startupOptions({ database: ':memory:', featWrites: '1' }), /SKAZ_ADVANCEMENT_FEATS/);
  assert.throws(() => startupOptions({ database: ':memory:', classAdvancement: '1', featWrites: 'yes' }), /SKAZ_ADVANCEMENT_FEATS/);
});

test('pausing acquisition still allows replay of a previously accepted feat transfer', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-import-replay-'));
  const filename = join(directory, 'fixture.sqlite');
  const source = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(filename, { classAdvancement: true, featWrites: true });
  t.after(() => { source.close(); rmSync(directory, { recursive: true, force: true }); });
  let command, saved;
  try {
    prepare(source);
    install(source);
    source.advanceCharacter(advancement(source, { feat: { catalogId: grapplerId } }));
    command = { mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file: source.exportActive(15) };
    saved = receiver.importActive(command);
  } finally { receiver.close(); }
  const paused = openStore(filename, { classAdvancement: true });
  try {
    const replay = paused.importActive(command);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.advancement, saved.advancement);
    assert.equal(replay.revision, saved.revision);
    const before = paused.read();
    assert.throws(() => paused.importActive({ ...command, mutationId: randomUUID(), expectedRevision: before.revision }), { status: 403 });
    assert.deepEqual(paused.read(), before);
  } finally { paused.close(); }
});

test('protected v16 import preserves both manual feat choices and only the owner can replay while acquisition is paused', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-manual-feat-protected-import-'));
  const filename = join(directory, 'restored.sqlite');
  const source = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(filename, { classAdvancement: true, featWrites: true });
  const ownerId = 'synthetic-manual-feat-owner';
  const otherId = 'synthetic-manual-feat-neighbor';
  const viewId = 'manual-feat-import-window';
  t.after(() => { source.close(); rmSync(directory, { recursive: true, force: true }); });

  let request, saved, otherBefore;
  const manualChoices = [
    { name: 'Страж мостов', agreedWithGm: false },
    { name: 'Знак ветра', agreedWithGm: true },
  ];
  try {
    prepare(source);
    source.advanceCharacter(advancement(source, { feat: manualChoices[0] }));
    source.advanceCharacter(advancement(source));
    source.advanceCharacter(advancement(source, { feat: manualChoices[1] }));
    const file = source.exportActive(16);
    assert.deepEqual(file.advancement.events.filter(event => event.feat).map(({feat}) => feat), manualChoices);
    assert.equal(file.catalog.entries.length, 0);

    const first = receiver.read();
    receiver.access.apply({ action: 'bootstrap-owner', userId: ownerId, displayName: 'Synthetic owner',
      campaignId: first.context.campaignId, characterId: first.context.characterId });
    const second = receiver.createCampaign({ mutationId: randomUUID(), expectedRevision: first.revision,
      state: { ...first.state, profile: { ...first.state.profile, name: 'Вымышленный сосед' } } });
    receiver.access.apply({ action: 'bootstrap-owner', userId: otherId, displayName: 'Synthetic neighbor',
      campaignId: second.context.campaignId, characterId: second.context.characterId });

    const owner = receiver.forUser(ownerId, viewId, { write: true });
    const other = receiver.forUser(otherId, viewId, { write: true });
    otherBefore = other.read();
    request = { mutationId: randomUUID(), expectedRevision: owner.read().revision, destination: 'new-campaign', file };
    saved = owner.importActive(request);
    assert.equal(saved.revision, request.expectedRevision + 1);
    assert.deepEqual(saved.classFeats, manualChoices.map((feat, index) => ({
      ...feat, classId: 'fighter', classLevel: index === 0 ? 6 : 8, catalogId: null,
    })));
    assert.deepEqual(other.read().context, otherBefore.context);
    assert.deepEqual(other.read().state, otherBefore.state);
  } finally { receiver.close(); }

  const paused = openStore(filename, { classAdvancement: true });
  try {
    const owner = paused.forUser(ownerId, viewId, { write: true });
    assert.equal(owner.read().advancementFeatsEnabled, undefined);
    const replay = owner.importActive(request);
    assert.equal(replay.replayed, true);
    assert.equal(replay.revision, saved.revision);
    assert.deepEqual(replay.affectedContext, saved.affectedContext);
    assert.deepEqual(replay.classFeats, saved.classFeats);
    assert.deepEqual(owner.exportActive(16).advancement, request.file.advancement);
    assert.equal(owner.history().filter(row => row.mutationId === request.mutationId).length, 1);

    const changed = structuredClone(request);
    changed.file.advancement.events.find(event => event.feat).feat.agreedWithGm = true;
    const before = owner.read();
    assert.throws(() => owner.importActive(changed), { status: 409 });
    assert.throws(() => owner.importActive({
      ...request, mutationId: randomUUID(), expectedRevision: before.revision,
    }), { status: 403 });
    assert.throws(() => paused.forUser(ownerId, 'manual-feat-other-window', { write: true }).importActive(request), { status: 409 });
    assert.throws(() => paused.forUser(ownerId, viewId).importActive(request), { status: 403 });

    const other = paused.forUser(otherId, viewId, { write: true });
    assert.throws(() => other.importActive(request), { status: 404 });
    assert.throws(() => other.selectContext({
      mutationId: randomUUID(), expectedRevision: other.read().revision, context: saved.context,
    }), { status: 404 });
    assert.deepEqual(other.read().context, otherBefore.context);
    assert.deepEqual(other.read().state, otherBefore.state);
    assert.deepEqual(owner.read(), before);
  } finally { paused.close(); }
});

test('campaign and ancestry prerequisites are displayed from the checked reference, and elemental repeat stays available', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => store.close());
  prepare(store);
  const elemental = 'legacy:2014:mechanic:feat-elemental-adept';
  const scion = 'legacy:2014:mechanic:feat-scion-of-the-outer-planes';
  const dragon = 'legacy:2014:mechanic:feat-dragon-fear';
  const normal = 'legacy:2014:mechanic:feat-lucky';
  const packs = ['phb-feats-first','phb-feats-remaining','planar-feats','xgte-feats'];
  const ids = new Set([elemental, scion, dragon, normal]);
  const entries = packs.flatMap(name => readPack('legacy-2014-' + name + '.json').entries).filter(card => ids.has(card.id));
  store.catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });

  const options = () => new Map(advancementView(store.read(), 'fighter', lookup(store)).featOptions.map(feat => [feat.id, feat]));
  const first = options();
  assert.equal(first.get(scion).requirement, 'Требование: кампания Planescape.');
  assert.equal(first.get(dragon).requirement, 'Требование: драконорождённый.');
  assert.ok(first.get(scion).text.startsWith(first.get(scion).requirement + ' Выбери тип плана.'));
  assert.deepEqual(first.get(scion).warnings, []);
  assert.equal(first.get(normal).requirement, undefined);
  assert.deepEqual(first.get(elemental).warnings, []);

  store.advanceCharacter(advancement(store, { feat: { catalogId: elemental } }));
  store.advanceCharacter(advancement(store));
  assert.match(options().get(elemental).warnings[0], /повторно для другого типа урона/);
  const command = advancement(store, { feat: { catalogId: elemental } });
  const result = store.advanceCharacter(command);
  assert.deepEqual(result.classFeats.map(feat => [feat.catalogId, feat.agreedWithGm]), [[elemental, false], [elemental, false]]);
  assert.equal(store.advanceCharacter(command).replayed, true);
});

test('both advancement plans use checked feat limits and separate the sources within a feat', t => {
  const store = openStore(':memory:', {classAdvancement:true, featWrites:true});
  t.after(() => store.close());
  prepare(store);
  install(store);
  const snapshot=store.read();
  const reader=lookup(store);
  for(const file of ['legacy-2014-tasha-feats.json','legacy-2014-xgte-feats.json','legacy-2014-setting-feats.json']){
    store.catalog.importEntries(readPack(file),{apply:true,withBundledLinks:true});
  }
  const id=name=>'legacy:2014:mechanic:feat-'+name;
  const expected={
    [id('lucky')]:[{resourceId:'luck-points',maximum:3,recovery:['long-rest']}],
    [id('telepathic')]:[{resourceId:'telepathic-detect-thoughts',spellId:'srd51:2014:spell:detect-thoughts',maximum:1,recovery:['long-rest']}],
    [id('wood-elf-magic')]:[
      {resourceId:'wood-elf-longstrider',spellId:'srd51:2014:spell:longstrider',maximum:1,recovery:['long-rest']},
      {resourceId:'wood-elf-pass-without-trace',spellId:'srd51:2014:spell:pass-without-trace',maximum:1,recovery:['long-rest']},
    ],
    [id('fade-away')]:[{resourceId:'fade-away-invisibility',maximum:1,recovery:['short-rest','long-rest']}],
    [id('second-chance')]:[{resourceId:'second-chance-reroll',maximum:1,recovery:['short-rest','long-rest','initiative']}],
    [id('drow-high-magic')]:[
      {resourceId:'drow-levitate',spellId:'srd51:2014:spell:levitate',maximum:1,recovery:['long-rest']},
      {resourceId:'drow-dispel-magic',spellId:'srd51:2014:spell:dispel-magic',maximum:1,recovery:['long-rest']},
    ],
    [id('svirfneblin-magic')]:[
      {resourceId:'svirfneblin-blindness-deafness',spellId:'srd51:2014:spell:blindness-deafness',maximum:1,recovery:['long-rest']},
      {resourceId:'svirfneblin-blur',spellId:'srd51:2014:spell:blur',maximum:1,recovery:['long-rest']},
      {resourceId:'svirfneblin-disguise-self',spellId:'srd51:2014:spell:disguise-self',maximum:1,recovery:['long-rest']},
    ],
    [id('fey-teleportation')]:[
      {resourceId:'fey-teleportation-misty-step',spellId:'srd51:2014:spell:misty-step',maximum:1,recovery:['short-rest','long-rest']},
    ],
    [id('gift-of-gem-dragon')]:[
      {resourceId:'gem-dragon-retaliation',maximum:3,maximumBasis:'proficiency-bonus',recovery:['long-rest']},
    ],
    [id('gift-of-metallic-dragon')]:[
      {resourceId:'metallic-dragon-healing',spellId:'srd51:2014:spell:cure-wounds',maximum:1,recovery:['long-rest']},
      {resourceId:'metallic-dragon-wings',maximum:3,maximumBasis:'proficiency-bonus',recovery:['long-rest']},
    ],
    [id('gift-of-chromatic-dragon')]:[
      {resourceId:'chromatic-dragon-infusion',maximum:1,recovery:['long-rest']},
      {resourceId:'chromatic-dragon-resistance',maximum:3,maximumBasis:'proficiency-bonus',recovery:['long-rest']},
    ],
  };
  const options=reader=>[
    advancementView(snapshot,'fighter',reader).featOptions,
    multiclassFeatOptions(snapshot,reader,6),
  ];
  for(const rows of options(reader)){
    for(const [id,rules] of Object.entries(expected))assert.deepEqual(rows.find(row=>row.id===id)?.chargeRules,rules);
    assert.equal(rows.find(row=>row.id===grapplerId).chargeRules,undefined);
    assert.equal(rows.find(row=>row.id===id('healer')).chargeRules,undefined);
  }
  const chromatic=rows=>rows.find(row=>row.id===id('gift-of-chromatic-dragon')).chargeRules[1];
  assert.equal(chromatic(multiclassFeatOptions(snapshot,reader,8)).maximum,3);
  assert.equal(chromatic(multiclassFeatOptions(snapshot,reader,9)).maximum,4);
  assert.equal(chromatic(multiclassFeatOptions(snapshot,reader,null)).maximum,null);
  const changed=key=>Object.hasOwn(expected,key)?{...reader(key),text:'Вымышленная версия той же карточки.'}:reader(key);
  for(const rows of options(changed))assert.ok(rows.every(row=>!Object.hasOwn(expected,row.id)));
  assert.deepEqual(store.read(),snapshot);
});

test('feat limit rollout protects rollback, balance edits, replay, advancement and v17',t=>{
  const create=(path,featLimitWrites)=>openStore(path,{classAdvancement:true,featWrites:true,featCounterWrites:true,featLimitWrites});
  const dir=mkdtempSync(join(tmpdir(),'feat-limit-'));
  const path=join(dir,'game.sqlite');
  let store=create(path,false);
  const receiver=create(':memory:',true);
  t.after(()=>{store.close();receiver.close();rmSync(dir,{recursive:true,force:true});});
  prepare(store);
  install(store);
  const saved=store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}}));
  const [{chargeCounterId:id}]=saved.classFeats;
  const linked={...saved.characterSheet.counters.find(c=>c.id===id),current:7,max:5};
  const manual={id:'synthetic-manual',name:'Другой запас',current:1,max:5};
  const sheet={...saved.characterSheet,counters:[manual,linked]};
  const warnings=Rules.warnings({sheet,featCounterMaxima:saved.featCounterMaxima});
  const [balance,limit]=warnings.map(item=>Rules.acknowledge(item,item.key));
  sheet.ruleAcknowledgements=[balance,limit];
  const change={...header(store),sheet};
  const before=store.read();
  assert.throws(()=>store.saveCharacterSheet(change),{status:409});
  assert.deepEqual(store.read(),before);
  store.close();
  store=create(path,true);
  const forged=Rules.warnings({sheet,featCounterMaxima:[{counterId:manual.id,maximum:3}]}).at(0);
  assert.throws(()=>store.saveCharacterSheet({...header(store),sheet:{...sheet,ruleAcknowledgements:[Rules.acknowledge(forged)]}}),{status:409});
  const stale=Rules.warnings({sheet,featCounterMaxima:[{counterId:id,maximum:4}]}).at(-1);
  assert.throws(()=>store.saveCharacterSheet({...header(store),sheet:{...sheet,ruleAcknowledgements:[Rules.acknowledge(stale)]}}),{status:409});
  store.saveCharacterSheet(change);
  assert.equal(store.saveCharacterSheet(change).replayed,true);
  store.close();
  store=create(path,false);
  assert.throws(()=>store.saveCharacterSheet({...header(store),sheet:{...sheet,ruleAcknowledgements:[balance]}}),{status:409});
  store.saveCharacterSheet({...header(store),sheet:{...sheet,ancestry:'Человек'}});
  assert.deepEqual(store.read().characterSheet.ruleAcknowledgements,[balance,limit]);
  const spend={...header(store),counterId:id,delta:-1};
  store.changeCharacterCounter(spend);
  assert.equal(store.changeCharacterCounter(spend).replayed,true);
  assert.deepEqual(store.read().characterSheet.ruleAcknowledgements,[limit]);
  store.advanceCharacter(advancement(store));
  assert.deepEqual(store.read().characterSheet.ruleAcknowledgements,[limit]);
  const file=store.exportActive(17);
  const transfer=s=>({mutationId:randomUUID(),expectedRevision:s.read().revision,destination:'new-campaign',file});
  assert.throws(()=>store.importActive(transfer(store)),{status:409});
  const imported=receiver.importActive(transfer(receiver));
  assert.deepEqual(imported.characterSheet.ruleAcknowledgements,[limit]);
  assert.deepEqual(imported.characterSheet.counters,[manual,{...linked,current:6}]);
  const rest={...header(receiver),label:'Длительный отдых',state:{...imported.state,hp:imported.state.maxHp,tempHp:0,concentration:null}};
  assert.deepEqual(receiver.restProfile(rest).characterSheet.ruleAcknowledgements,[limit]);
});

test('a new proficiency invalidates only the affected approval, not the manual limits or notes',t=>{
  const store=openStore(':memory:',{classAdvancement:true,featWrites:true,featCounterWrites:true,chromaticDragonCounterWrites:true});
  t.after(()=>store.close());
  prepare(store);
  install(store);
  store.catalog.importEntries(readPack('legacy-2014-setting-feats.json'),{apply:true,withBundledLinks:true});
  const acquired=store.advanceCharacter(advancement(store,{feat:{catalogId:chromaticDragonId}}));
  assert.equal(acquired.featLimitWritesEnabled,true);
  const ids=acquired.classFeats[0].chargeCounters;
  const fixed=ids['chromatic-dragon-infusion'],flex=ids['chromatic-dragon-resistance'];
  const sheet=acquired.characterSheet;
  sheet.counters=sheet.counters.map(c=>({...c,max:5}));
  sheet.ruleAcknowledgements=Rules.warnings({sheet,featCounterMaxima:acquired.featCounterMaxima})
    .map(item=>Rules.acknowledge(item,item.key));
  assert.equal(sheet.ruleAcknowledgements.length,2);
  store.saveCharacterSheet({...header(store),sheet});
  store.advanceCharacter(advancement(store));
  store.advanceCharacter(advancement(store,{feat:{catalogId:luckyId}}));
  const advanced=store.advanceCharacter(advancement(store));
  assert.equal(advanced.characterSheet.level,9);
  assert.deepEqual(advanced.characterSheet.ruleAcknowledgements,sheet.ruleAcknowledgements);
  const find=id=>advanced.profileRuleWarnings.find(item=>item.key==='feat-limit:'+id);
  assert.equal(find(fixed).acknowledged,true);
  assert.equal(find(flex).maximum,4);
  assert.equal(find(flex).actual,5);
  assert.equal(find(flex).acknowledged,false);
  const revised=advanced.characterSheet;
  revised.ruleAcknowledgements=revised.ruleAcknowledgements.map(row=>row.key===find(flex).key?
    Rules.acknowledge(find(flex),'После повышения'):row);
  const result=store.saveCharacterSheet({...header(store),sheet:revised});
  assert.equal(result.profileRuleWarnings.find(item=>item.key===find(flex).key).note,'После повышения');
});
