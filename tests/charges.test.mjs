import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import chargeRules from '../client/item-charges.js';

test('Wand of Secrets can record a confirmed spend and recover only expended charges',()=>{
 const {wandOfSecrets:rule}=JSON.parse(readFileSync(new URL('../catalog/wand-bag-rule-evidence-2014.json',import.meta.url),'utf8'));
 const {entries}=JSON.parse(readFileSync(new URL('../catalog/srd51-wands.json',import.meta.url),'utf8'));
 const entry=entries.find(item=>item.id===rule.id);
 const item={entry,quantity:1};
 const balance=value=>chargeRules.balance({...item,chargeCounts:[value]},0);
 const unknown=balance(null);
 assert.deepEqual(unknown,{value:null,maximum:3});
 assert.deepEqual(chargeRules.project(unknown,'spend',rule.activation.charges),{error:'unknown'});
 assert.deepEqual(chargeRules.project(unknown,'recover',1),{error:'unknown'});
 assert.deepEqual(chargeRules.project(balance(1),'spend',rule.activation.charges),{next:0,warning:null});
 const current=balance(2);
 const expended=Math.min(3,current.maximum-current.value);
 assert.deepEqual(chargeRules.project(current,'recover',expended),{next:3,warning:null});
 assert.deepEqual(chargeRules.project(current,'set',4),{next:4,warning:{actual:4,maximum:3}});
});
const entry=JSON.parse(readFileSync(new URL('../catalog/srd51-wands.json',import.meta.url),'utf8')).entries[0];
// The independent fixture deliberately has no links; linked-source transfer is covered elsewhere.
const fixture={...entry,links:[]};
const cmd=(s,fields)=>({mutationId:randomUUID(),expectedRevision:s.read().revision,...fields});
const quantity=(s,n)=>cmd(s,{characterId:s.read().context.characterId,catalogId:entry.id,quantity:n});
const charge=(s,operation='set',amount=5,unit=0)=>cmd(s,{characterId:s.read().context.characterId,catalogId:entry.id,unit,operation,amount});
function setup(file=':memory:'){const s=openStore(file);s.catalog.importEntries({schemaVersion:1,entries:[fixture]},{apply:true});s.addInventory(quantity(s,2));return s;}
const counts=s=>s.inventory().entries[0]?.chargeCounts;
const undo=(s,id)=>s.undoInventory(cmd(s,{characterId:s.read().context.characterId,targetMutationId:id}));
test('inventory removal can be reversed after damage without reverting HP or duplicating the item',()=>{
 const s=setup();try{
  const removal=quantity(s,1);s.removeInventory(removal);const current=s.read();
  s.changeResource({mutationId:randomUUID(),expectedRevision:current.revision,context:current.context,resource:{kind:'hp'},delta:-3,before:current.state.hp,maximum:current.state.maxHp});
  const row=s.history().find(r=>r.mutationId===removal.mutationId);assert.equal(row.canUndo,true);assert.equal(row.undoKind,'inventory');assert.equal(row.changes[0].before,2);assert.equal(row.changes[0].after,1);
  undo(s,removal.mutationId);assert.equal(s.inventory().entries[0].quantity,2);assert.equal(s.read().state.hp,25);assert.throws(()=>undo(s,removal.mutationId),{status:409});
 }finally{s.close();}
});
test('addressed charge inverse restores only its copy after later health change',()=>{
 const s=setup();try{
  s.changeCharges(charge(s));const start=s.read(),request={mutationId:randomUUID(),expectedRevision:start.revision,context:start.context,resource:{kind:'charges',catalogId:entry.id,unit:0},delta:-2,before:5,maximum:7};s.changeResource(request);
  const now=s.read();s.changeResource({mutationId:randomUUID(),expectedRevision:now.revision,context:now.context,resource:{kind:'hp'},delta:-1,before:now.state.hp,maximum:now.state.maxHp});
  s.undoResource(cmd(s,{characterId:now.context.characterId,targetMutationId:request.mutationId}));assert.deepEqual(counts(s),[5,null]);assert.equal(s.read().state.hp,27);
 }finally{s.close();}
});
test('charges are unknown initially, independent per copy and never inferred from maximum',()=>{
 const s=setup();try{
 assert.equal(counts(s),undefined);assert.throws(()=>s.changeCharges(charge(s,'spend',1)),{status:422});
 s.changeCharges(charge(s));assert.deepEqual(counts(s),[5,null]);
 s.changeCharges(charge(s,'set',0,1));assert.deepEqual(counts(s),[5,0]);assert.equal(s.inventory().entries[0].quantity,2);
 s.changeCharges(charge(s,'spend',2));assert.deepEqual(counts(s),[3,0]);
 s.changeCharges(charge(s,'recover',4));assert.deepEqual(counts(s),[7,0]);
 s.changeCharges(charge(s,'unknown',null));assert.deepEqual(counts(s),[null,0]);
 s.changeCharges(charge(s,'unknown',null,1));assert.equal(counts(s),undefined);
 }finally{s.close();}
});
test('charges reject invalid commands atomically and replay exactly once',()=>{
 const s=setup();try{
 const request=charge(s);s.changeCharges(request);assert.equal(s.changeCharges(request).replayed,true);
 assert.throws(()=>s.changeCharges({...request,amount:4}),{status:409});
 assert.throws(()=>s.changeCharges({...request,mutationId:randomUUID()}),{status:409});
 const before=s.inventory(),history=s.history();
 for(const [operation,amount,unit] of [['set',10001,0],['set',-1,0],['set',1.5,0],['set','1',0],['spend',6,0],['recover',3,0],['spend',0,0],['unknown',0,0],['set',2,2],['set',2,-1],['set',2,0.5],['auto',1,0],['set',5,0]])assert.throws(()=>s.changeCharges(charge(s,operation,amount,unit)),{status:422});
 assert.throws(()=>s.changeCharges({...charge(s),extra:1}),{status:400});
 assert.throws(()=>s.changeCharges({...charge(s),characterId:'other'}),{status:409});
 assert.throws(()=>s.changeCharges({...charge(s),catalogId:'missing:item'}),{status:404});
 assert.deepEqual(s.inventory(),before);assert.deepEqual(s.history(),history);
 }finally{s.close();}
});
test('adding unknown copies, removing from the end and undo preserve charge balances',()=>{
 const s=setup();try{
 s.changeCharges(charge(s));const second=charge(s,'set',2,1);s.changeCharges(second);undo(s,second.mutationId);assert.deepEqual(counts(s),[5,null]);
 s.changeCharges(charge(s,'set',2,1));s.addInventory(quantity(s,1));assert.deepEqual(counts(s),[5,2,null]);
 const removal=quantity(s,2);s.removeInventory(removal);assert.deepEqual(counts(s),[5]);undo(s,removal.mutationId);assert.deepEqual(counts(s),[5,2,null]);
 const all=quantity(s,3);s.removeInventory(all);assert.equal(s.inventory().entries.length,0);undo(s,all.mutationId);assert.deepEqual(counts(s),[5,2,null]);
 }finally{s.close();}
});
test('v7 transfers known, empty and unknown balances; older versions refuse lossy export',()=>{
 const s=setup(),target=openStore(':memory:');try{
 s.addInventory(quantity(s,1));s.changeCharges(charge(s));s.changeCharges(charge(s,'set',0,1));
 for(let v=2;v<=6;v++)assert.throws(()=>s.exportActive(v),{status:409});
 const file=s.exportActive(7),request=cmd(target,{destination:'new-campaign',file});target.importActive(request);
 assert.deepEqual(target.inventory().entries,s.inventory().entries);assert.equal(target.importActive(request).replayed,true);
 for(const invalid of [[5],[-1,0,null],[8,0,null],['5',0,null],[5,0,false],null]){
 const bad=structuredClone(file);bad.inventory[0].chargeCounts=invalid;const before=target.read();
 assert.throws(()=>target.importActive(cmd(target,{destination:'new-campaign',file:bad})),{status:422});assert.deepEqual(target.read(),before);
 }
 const old=structuredClone(file);old.schemaVersion=6;assert.throws(()=>target.importActive(cmd(target,{destination:'new-campaign',file:old})),{status:422});
 }finally{s.close();target.close();}
});

test('manual overage and its optional agreement preserve zero and survive replay and v15 transfer',()=>{
 const s=setup(),target=openStore(':memory:');try{
  s.addInventory(quantity(s,1));
  s.changeCharges(charge(s,'set',0,1));
  const set=charge(s,'set',8,2);
  s.changeCharges(set);assert.equal(s.changeCharges(set).replayed,true);
  assert.deepEqual(counts(s),[null,0,8]);assert.equal(s.inventory().entries[0].chargeAgreements,undefined);
  const mark={...charge(s,'set',8,2),agreement:'Дополнительный заряд'};
  s.changeCharges(mark);assert.equal(s.changeCharges(mark).replayed,true);
  assert.throws(()=>s.changeCharges({...mark,agreement:'Изменённое объяснение'}),{status:409});
  const expected=[{unit:2,actual:8,maximum:7,note:'Дополнительный заряд'}];
  assert.deepEqual(s.inventory().entries[0].chargeAgreements,expected);
  assert.throws(()=>s.exportActive(14),{status:409});
  const file=s.exportActive(15);
  assert.deepEqual(file.inventory[0].chargeAgreements,expected);
  target.importActive(cmd(target,{destination:'new-campaign',file}));
  assert.deepEqual(target.inventory().entries,s.inventory().entries);
  const malformed=structuredClone(file);malformed.inventory[0].chargeAgreements[0].actual=9;
  assert.throws(()=>target.importActive(cmd(target,{destination:'new-campaign',file:malformed})),{status:422});
  const stale=structuredClone(file);stale.inventory[0].chargeAgreements[0].maximum=6;
  assert.throws(()=>target.importActive(cmd(target,{destination:'new-campaign',file:stale})),{status:422});
  const duplicate=structuredClone(file);duplicate.inventory[0].chargeAgreements.push(expected[0]);
  assert.throws(()=>target.importActive(cmd(target,{destination:'new-campaign',file:duplicate})),{status:422});

  const removal=quantity(s,1);s.removeInventory(removal);
  assert.deepEqual(counts(s),[null,0]);assert.equal(s.inventory().entries[0].chargeAgreements,undefined);
  undo(s,removal.mutationId);assert.deepEqual(s.inventory().entries[0].chargeAgreements,expected);
  s.addInventory(quantity(s,1));assert.deepEqual(counts(s),[null,0,8,null]);
  s.changeCharges({...charge(s,'set',9,2),agreement:null});
  assert.equal(s.inventory().entries[0].chargeAgreements,undefined);
  s.changeCharges(charge(s,'set',8,2));
  assert.equal(s.inventory().entries[0].chargeAgreements,undefined);
 }finally{s.close();target.close();}
});
test('v14 write migration rejects manual overage without changing saved inventory',()=>{
 const s=openStore(':memory:',{profileWriteFormat:14});try{
  s.catalog.importEntries({schemaVersion:1,entries:[fixture]},{apply:true});
  s.addInventory(quantity(s,1));s.changeCharges(charge(s,'set',7));
  const before=s.read(),inventory=s.inventory();
  assert.throws(()=>s.changeCharges(charge(s,'set',8)),{status:409});
  assert.deepEqual(s.read(),before);assert.deepEqual(s.inventory(),inventory);
 }finally{s.close();}
});
test('manual charge agreements are protected by role, context and grant revocation',()=>{
 const s=setup();try{
  const context=s.read().context,owner='charge-owner',player='charge-player';
  s.access.apply({action:'bootstrap-owner',userId:owner,displayName:'Owner',campaignId:context.campaignId,characterId:context.characterId});
  s.access.apply({action:'create-user',userId:player,displayName:'Player'});
  s.access.apply({action:'set-member',userId:player,campaignId:context.campaignId,role:'player'});
  s.access.apply({action:'grant-character',userId:player,campaignId:context.campaignId,characterId:context.characterId});
  const local=s.forUser(player,'charge-playing',{write:true}),other=s.forUser(owner,'charge-gm',{write:true});
  const request={...charge(local,'set',8),agreement:'Решение стола'};
  assert.throws(()=>s.forUser(player,'charge-reader').changeCharges(request),{status:403});
  local.changeCharges(request);
  assert.throws(()=>other.changeCharges(request),{status:404});
  s.access.apply({action:'revoke-character',userId:player,campaignId:context.campaignId,characterId:context.characterId});
  assert.throws(()=>local.changeCharges(request),{status:404});
 }finally{s.close();}
});
test('charge transaction rollback, reopen and backup preserve receipts and balances',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'skaz-charges-')),file=join(dir,'game.sqlite'),backup=join(dir,'backup.sqlite');let s=setup(file);const db=new DatabaseSync(file);
 try{
 const request=charge(s);db.exec("CREATE TRIGGER reject_charge BEFORE INSERT ON changes BEGIN SELECT RAISE(ABORT,'charge failure'); END");
 assert.throws(()=>s.changeCharges(request),/charge failure/);assert.equal(counts(s),undefined);assert.equal(s.read().revision,1);
 db.exec('DROP TRIGGER reject_charge');s.changeCharges(request);await s.backup(backup);s.close();s=openStore(file);assert.equal(s.changeCharges(request).replayed,true);assert.deepEqual(counts(s),[5,null]);
 const copy=openStore(backup);try{assert.deepEqual(copy.inventory(),s.inventory());}finally{copy.close();}
 }finally{db.close();s.close();}
});
test('charge HTTP writes use existing local guards and v7 is downloadable',async t=>{
 const s=setup(),app=createApp(s);await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>app.close(r));s.close();});
 const base=`http://127.0.0.1:${app.address().port}`,body=JSON.stringify(charge(s)),headers={'Content-Type':'application/json','X-Skaz-Client':'local-v1'};
 assert.equal((await fetch(base+'/api/inventory/charges',{method:'POST',body,headers:{'Content-Type':'application/json'}})).status,403);
 assert.equal((await fetch(base+'/api/inventory/charges',{method:'POST',body,headers:{...headers,Origin:'https://other.example'}})).status,403);
 const post=()=>fetch(base+'/api/inventory/charges',{method:'POST',body,headers});
 const saved=await post();
 assert.equal(saved.status,200);
 const snapshot=await saved.json();
 assert.deepEqual(snapshot.inventory[0].chargeCounts,[5,null]);
 assert.equal(snapshot.revision,s.read().revision);
 const replay=await (await post()).json();
 assert.equal(replay.replayed,true);
 assert.equal(replay.revision,snapshot.revision);
 assert.deepEqual(replay.inventory,snapshot.inventory);
 const script=await fetch(base+'/item-charges.js');assert.equal(script.status,200);assert.match(await script.text(),/SkazItemCharges/);
 const exported=await fetch(base+'/api/export/active-v7');assert.equal(exported.status,200);assert.match(exported.headers.get('content-disposition'),/v7/);assert.deepEqual((await exported.json()).inventory[0].chargeCounts,[5,null]);
});

test('charge summary numbers units and includes missing balances outside the preview',()=>{
 const item={entry:{artifact:{charges:{max:3}}},quantity:4,chargeCounts:[2,1,0]};
 const summary=chargeRules.summary(item);
 assert.deepEqual(summary,{maximum:3,unknown:true,remaining:1,units:[{number:1,value:2},{number:2,value:1},{number:3,value:0}]});
 assert.deepEqual(chargeRules.formatSummary(summary),{action:'Указать заряды',
  inventory:'№1 2/3 · №2 1/3 · №3 0/3 · ещё 1',full:'№1 2/3 · №2 1/3 · №3 0/3 · ещё 1',compact:'№1 2/3 · №2 1/3 · №3 0/3 +1'});
 item.quantity=1;
 assert.deepEqual(chargeRules.formatSummary(chargeRules.summary(item)),{action:'Заряды',inventory:'2/3',full:'2 из 3',compact:'2/3'});
});
