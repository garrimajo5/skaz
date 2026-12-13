import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-rise-dragon-queen-mask.json');
const [mask] = validateCatalog(pack);
const commonId = 'legacy:2014:mechanic:rise-dragon-mask-properties';
const fragments = ['black','blue','green','red','white'].map(color=>'legacy:2014:item:rise-'+color+'-dragon-mask');

function installReferences(store) {
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for (const file of [
    'srd51-damage-and-hits-rules.json',
    'srd51-damage-healing.json',
    'srd51-monster-actions-and-lairs.json',
    'srd51-ability-rolls.json',
    'srd51-passive-and-group-checks.json',
    'srd51-weapon-combat-rules.json',
    'srd51-attack-rules.json',
    'legacy-2014-rise-dragon-masks.json',
  ]) store.catalog.importEntries(read(file),{apply:true,withBundledLinks:true});
}

test('the Queen’s Mask keeps its exact source, uses and inherited properties', () => {
  assert.equal(mask.source.url,'https://media.wizards.com/2014/downloads/dnd/RiseTiamat_Excerpt.pdf#page=1');
  assert.deepEqual(mask.item,{type:'wondrous',rarity:'unique',attunement:true});
  assert.match(mask.text,/две или больше драконьих масок.*магически превращаются/);
  assert.match(mask.text,/носишь настроенную маску.*свойства по выбору из любой одной из пяти драконьих масок/);
  assert.match(mask.text,/поглощение урона всех пяти масок.*кислоты, электричества, яда, огня и холода/);
  assert.match(mask.text,/Легендарное сопротивление доступно пять раз/);
  assert.deepEqual([...mask.links].sort(),[...fragments,commonId].sort());
  assert.ok(isReviewedCatalogEntry(mask));
});

test('a protected owner can open the mask and reimport it through both ordinary formats', t => {
  const store = openStore(':memory:');
  t.after(()=>store.close());
  installReferences(store);
  const old = store.read();
  assert.equal(store.catalog.importEntries(pack).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
  assert.deepEqual(store.read(),old);
  const {campaignId,characterId}=old.context;
  const userId='queen-mask-fixture-owner';
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Fixture owner',campaignId,characterId});
  const writer=store.forUser(userId,'queen-mask-fixture',{write:true});
  const {entry,related}=writer.catalog.lookup(new URLSearchParams({id:mask.id}));
  assert.deepEqual(entry,mask);
  assert.deepEqual(related.map(link=>link.id),mask.links);
  for(const q of Object.values(mask.name)){
    const {entries}=writer.catalog.search(new URLSearchParams({
      q,kind:'item',source:mask.source.title,rarity:'unique',itemType:'wondrous',attunement:'true',
    }));
    assert.deepEqual(entries,[mask]);
  }
  writer.addInventory({mutationId:randomUUID(),expectedRevision:writer.read().revision,characterId,catalogId:mask.id,quantity:1});
  for(const version of [15,16]){
    const file=writer.exportActive(version);
    assert.deepEqual(file.catalog.entries.find(entry=>entry.id===mask.id),mask);
    assert.ok(mask.links.every(id=>file.catalog.entries.some(entry=>entry.id===id)));
    const request={mutationId:randomUUID(),expectedRevision:writer.read().revision,destination:'new-campaign',file};
    const altered=structuredClone(request);
    altered.file.catalog.entries.find(entry=>entry.id===mask.id).item.rarity='legendary';
    assert.throws(()=>writer.importActive(altered),{status:403});
    const result=writer.importActive(request);
    assert.notEqual(result.context.characterId,characterId);
    assert.equal(writer.importActive(request).replayed,true);
    assert.deepEqual(writer.inventory().entries[0].entry,mask);
    assert.equal(writer.inventory().entries[0].quantity,1);
  }
});

test('the common rules discover a stored reviewed mask without changing the saved reference', t => {
  const store = openStore(':memory:');
  t.after(()=>store.close());
  installReferences(store);
  const lookup = () => store.catalog.lookup(new URLSearchParams({id:commonId}));
  const search = () => store.catalog.search(new URLSearchParams({kind:'mechanic',q:'Dragon Mask Properties'}));
  const before = lookup();
  assert.ok(before.related.every(({id})=>id!==mask.id));
  assert.equal(search().relatedHints,undefined);
  store.catalog.importEntries(pack,{apply:true});
  const after = lookup();
  assert.deepEqual(after.entry,before.entry);
  assert.deepEqual(after.related,[...before.related,{id:mask.id,kind:mask.kind,name:mask.name}]);
  assert.deepEqual(search().relatedHints,[commonId]);
});
