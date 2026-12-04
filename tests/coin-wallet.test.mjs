import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import Wallet from '../client/coin-wallet.js';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';
import {validateTransfer} from '../server/transfer.mjs';

const coins = {cp: 3, sp: 4, ep: 1, pp: 2};
const zero = {cp: 0, sp: 0, ep: 0, pp: 0};
const command = (store, fields) => ({mutationId: randomUUID(), expectedRevision: store.read().revision, ...fields});
const update = (store, change) => command(store, {label: 'Кошелёк QA', state: {...store.read().state, ...change}});
const importGame = (store, file) => store.importActive(command(store, {destination:'new-campaign', file}));

function noMutation(store, action, error) {
  const before = store.read();
  const history = store.history();
  assert.throws(action, error);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), history);
}

test('all official 2014 denominations compute a whole copper total and preserve the gold balance', () => {
  assert.deepEqual(Wallet.balance(7, coins), {
    counts: {gp: 7, ...coins}, present: ['cp','sp','ep','gp','pp'], totalCopper: 2793,
  });
  assert.deepEqual(Wallet.balance(0), {counts: {gp:0,...zero}, present: [], totalCopper: 0});
  const max = Wallet.maximum;
  assert.equal(Wallet.balance(max, {cp:max,sp:max,ep:max,pp:max}).totalCopper, 1161000000000);
  for (const bad of [null, [], {cp:0}, {...coins,gp:4}, {...coins,sp:'2'},
    {...coins,ep:-1}, {...coins,pp:1.5}, {...coins,cp:max+1}]) {
    assert.throws(() => Wallet.validateExtra(bad));
  }
});


test('the browser wallet starts without Array.prototype.toReversed', async () => {
  const script = await readFile(new URL('../client/coin-wallet.js',import.meta.url), 'utf8');
  const result = runInNewContext(`
    delete Array.prototype.toReversed;
    ${script}
    JSON.stringify(SkazCoinWallet.operation(1,{cp:0,sp:2,ep:0,pp:0},{coin:'sp',kind:'spend',amount:3}));
  `);
  assert.deepEqual(JSON.parse(result), {counts:{gp:0,...zero,ep:1,sp:4}, totalCopper:90, changeCopper:90});
});

test('wallet presentation groups whole coins without changing the amount in gold',async()=>{
  const script=await readFile(new URL('../client/play-presentation.js',import.meta.url),'utf8');
  const presentation=runInNewContext(script+'\nSkazPlayPresentation');
  assert.equal(presentation.coinCount(0),'0');
  assert.equal(presentation.coinCount(999),'999');
  assert.equal(presentation.coinCount(1000),'1 000');
  assert.equal(presentation.coinCount(999999999),'999 999 999');
  assert.equal(presentation.coinCount(1000000000),'1 000 000 000');
  assert.equal(presentation.coinGold(2793),'27,93 зм');
  assert.equal(presentation.coinGold(1110898792717),'11 108 987 927,17 зм');
});
test('wallet changes preserve exact copper, use the selected coin first and return deterministic change', () => {
  const receive = (coin, amount) => Wallet.operation(7, coins, {coin, kind:'receive', amount});
  const spend = (gold, extra, coin, amount) => Wallet.operation(gold, extra, {coin, kind:'spend', amount});

  assert.deepEqual(receive('ep', 3), {counts:{gp:7,...coins,ep:4}, totalCopper:2943, changeCopper:0});
  assert.deepEqual(spend(7, coins, 'sp', 4), {counts:{gp:7,...coins,sp:0}, totalCopper:2753, changeCopper:0});
  assert.deepEqual(spend(1, {...zero,sp:2}, 'sp', 3),
    {counts:{gp:0,...zero,ep:1,sp:4}, totalCopper:90, changeCopper:90});
  assert.deepEqual(spend(0, {...zero,sp:4,cp:20}, 'ep', 1),
    {counts:{gp:0,...zero,cp:10}, totalCopper:10, changeCopper:0});
  assert.deepEqual(spend(0, {...zero,pp:1}, 'cp', 1),
    {counts:{gp:9,...zero,ep:1,sp:4,cp:9}, totalCopper:999, changeCopper:999});

  assert.throws(() => spend(1, zero, 'pp', 1), /недостаточно/);
  assert.throws(() => receive('gp', 0), /Количество/);
  assert.throws(() => receive('gp', 1.5), /Количество/);
  assert.throws(() => receive('__proto__', 1), /валюту/);
  assert.throws(() => Wallet.operation(Wallet.maximum, zero, {coin:'gp',kind:'receive',amount:1}), /больше/);
  assert.deepEqual(coins, {cp:3,sp:4,ep:1,pp:2});
});

test('wallet spending leaves the expected total with varied coin mixes', () => {
  const values = {cp:1,sp:10,ep:50,gp:100,pp:1000};
  for (let mask=0;mask<243;mask++) {
    const counts=Object.fromEntries(Object.keys(values).map((coin,index)=>[coin,Math.floor(mask / 3**index)%3]));
    const {gp,...extras}=counts;
    const before=Wallet.balance(gp,extras).totalCopper;
    for (const [coin,value] of Object.entries(values)) {
      for (const amount of [1,2,3,7,12]) {
        if (amount*value>before) continue;
        const result=Wallet.operation(gp,extras,{coin,kind:'spend',amount});
        const {gp:afterGold,...afterExtras}=result.counts;
        assert.equal(Wallet.balance(afterGold,afterExtras).totalCopper,before-amount*value);
        assert.equal(result.totalCopper,before-amount*value);
      }
    }
  }
});

test('the compatibility runtime preserves known balances and replays a committed save once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skaz-wallet-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const database = join(dir, 'game.sqlite');
  const restored = join(dir, 'restored.sqlite');
  let save, saved;
  const writer = openStore(database, {coinWalletWrites:true});
  try {
    assert.equal(writer.exportActive(15).state.gold, 124);
    assert.ok(!Object.hasOwn(writer.read().state, 'coins'));
    save = update(writer, {gold:0,coins});
    saved = writer.update(save);
    assert.equal(saved.revision, save.expectedRevision + 1);
    assert.equal(saved.state.gold, 0);
    assert.deepEqual(saved.state.coins, coins);
    const record = writer.history().find(row => row.mutationId === save.mutationId);
    assert.deepEqual(record.changes, [
      {resource:{kind:'gold'},before:124,after:0},
      ...Object.entries(coins).map(([coin, after]) => ({resource:{kind:'coin',coin},before:0,after})),
    ]);
    assert.throws(() => writer.exportActive(15), {status:409,message:/v16/});
    assert.throws(() => writer.legacyExport(), {status:409,message:/v16/});
    await writer.backup(restored);
  } finally {
    writer.close();
  }
  assert.throws(() => openStore(restored,{profileWriteFormat:14}), /остатки монет/i);
  const compatible = openStore(restored);
  try {
    assert.deepEqual(compatible.read(), saved);
    assert.equal(compatible.update(save).replayed, true);
    assert.equal(compatible.read().revision, saved.revision);
    noMutation(compatible, () => compatible.update(update(compatible, {coins:zero})), {status:409});
    noMutation(compatible, () => compatible.update(update(compatible, {coins:{...coins,ep:-1}})), {status:422});
    const stale = update(compatible, {gold:1});
    delete stale.state.coins;
    noMutation(compatible, () => compatible.update(stale), {status:409,message:/остатки монет/});
    const edited = compatible.update(update(compatible, {hp:1,gold:1}));
    assert.deepEqual(edited.state.coins, coins);
    assert.equal(edited.state.hp, 1);
    assert.deepEqual(compatible.exportActive(16).state.coins, coins);
  } finally {
    compatible.close();
  }
  const enabledAgain = openStore(restored, {coinWalletWrites:true});
  try {
    const cleared = enabledAgain.update(update(enabledAgain, {coins:zero}));
    assert.ok(!Object.hasOwn(cleared.state, 'coins'));
    assert.equal(enabledAgain.exportActive(15).state.gold, 1);
  } finally {
    enabledAgain.close();
  }
});

test('v16 survives normal and campaign-memory transfer while v15 refuses lossy copies', t => {
  const source = openStore(':memory:', {coinWalletWrites:true,campaignPeople:true});
  const target = openStore(':memory:', {coinWalletWrites:true,campaignPeople:true});
  const compatibility = openStore(':memory:', {campaignPeople:true});
  t.after(() => {source.close();target.close();compatibility.close();});
  const old = source.exportActive(15);
  const sourceState = source.update(update(source, {coins})).state;
  const active = source.exportActive(16);
  const memory = source.exportActive('campaign-memory');
  assert.equal(memory.game.schemaVersion, 16);
  assert.equal(memory.schemaVersion, 1);
  assert.deepEqual(validateTransfer(active).state, sourceState);
  assert.throws(() => validateTransfer({...active,schemaVersion:15}), {status:422, message:/v16/});
  noMutation(compatibility, () => importGame(compatibility, active), {status:409});
  noMutation(compatibility, () => compatibility.createCampaign(command(compatibility,{state:sourceState})), {status:409});
  for (const file of [active,memory]) {
    const imported = importGame(target,file);
    assert.deepEqual(imported.state, sourceState);
    assert.notEqual(imported.context.characterId, active.source.context.characterId);
  }
  assert.deepEqual(importGame(compatibility,old).state, old.state);
});

test('the HTTP export path negotiates v16 without changing v15 for gold-only games', async t => {
  const store = openStore(':memory:', {coinWalletWrites:true});
  const app = createApp(store);
  await new Promise(resolve => app.listen(0,'127.0.0.1',resolve));
  t.after(async () => {
    await new Promise(resolve => {app.close(resolve);app.closeAllConnections();});
    store.close();
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  assert.equal((await (await fetch(base+'/api/export/active-v15')).json()).schemaVersion, 15);
  store.update(update(store,{coins}));
  assert.equal((await fetch(base+'/api/export/active-v15')).status, 409);
  const result = await fetch(base+'/api/export/active-v16');
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-disposition'), /skaz-active-v16/);
  assert.deepEqual((await result.json()).state.coins, coins);
  assert.equal((await fetch(base+'/coin-wallet.js')).status, 200);
});
