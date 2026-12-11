import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-armor.json',import.meta.url),'utf8'));

test('a protected owner can export and import the exact ordinary armor snapshot', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {campaignId,characterId} = store.read().context;
  const userId = 'armor-transfer-fixture';
  store.access.apply({
    action: 'bootstrap-owner', userId, displayName: 'Armor transfer fixture', campaignId, characterId,
  });
  const reader = store.forUser(userId,'armor-transfer-view');
  const writer = store.forUser(userId,'armor-transfer-view',{write:true});
  // Model the database left behind when the rollout switched to its fallback.
  store.catalog.importEntries(pack,{apply:true});
  const catalogId = 'srd51:2014:item:shield';
  writer.addInventory({mutationId:randomUUID(),expectedRevision:writer.read().revision,characterId,catalogId,quantity:1});
  for (const version of [15,16]) {
    const file = reader.exportActive(version);
    const snapshot = file.catalog.entries.find(entry=>entry.id===catalogId);
    assert.deepEqual(snapshot,pack.entries.find(entry=>entry.id===catalogId));
    const request = {mutationId:randomUUID(),expectedRevision:writer.read().revision,destination:'new-campaign',file};
    const forged = structuredClone(request);
    forged.file.catalog.entries.find(entry=>entry.id===catalogId).item.ordinaryArmor.armorClass.value=200;
    assert.throws(()=>writer.importActive(forged),{status:403});
    const result = writer.importActive(request);
    assert.equal(writer.importActive(request).replayed,true);
    assert.notEqual(result.context.characterId,characterId);
    assert.deepEqual(reader.inventory().entries[0].entry,snapshot);
  }
});
