import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openStore } from '../server/store.mjs';

const item = rarity => ({
  id: 'personal:2014:item:fixture-' + rarity,
  ruleset: '5e-2014',
  kind: 'item',
  name: {ru:'Учебный предмет ' + rarity, en:'Fixture item ' + rarity},
  source: {
    url:'https://example.com/fixture', title:'Synthetic item fixture', version:'1',
    usage:'personal', terms:'Data used only for the test',
  },
  text:'Учебный предмет для проверки переноса',
  links:[],
  item:{type:'wondrous',rarity,attunement:true},
});
const bundle = (...entries) => ({schemaVersion:1, entries});

test('one rarity value is shared by catalog preview, import, filtering and ordering', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const unique = item('unique');
  const pack = bundle(item('varies'),unique,item('legendary'),item('common'));
  const preview = store.catalog.reviewedImport({bundle:pack});
  assert.equal(preview.added,4);
  assert.equal(store.catalog.coverage().total,0);
  assert.equal(store.catalog.reviewedImport({bundle:pack,version:preview.version},true).added,4);
  const search = params => store.catalog.search(new URLSearchParams({kind:'item',...params}));
  assert.deepEqual(search({rarity:'unique',attunement:'true'}).entries,[unique]);
  const order = sort => search({sort}).entries.map(entry=>entry.item.rarity);
  assert.deepEqual(order('rarity'),['common','legendary','unique','varies']);
  assert.deepEqual(order('rarity-desc'),['unique','legendary','common','varies']);
  assert.throws(()=>search({rarity:'unknown'}),{status:400});
  const forged = structuredClone(unique);
  forged.item.rarity = ['unique'];
  assert.throws(()=>store.catalog.reviewedImport({bundle:bundle(forged)}),{status:422});
});

for (const version of [15,16]) {
  test('ordinary game transfer v' + version + ' preserves a unique item and its snapshot', t => {
    const source = openStore(':memory:');
    const destination = openStore(':memory:');
    t.after(() => {source.close(); destination.close();});
    const unique = item('unique');
    source.catalog.importEntries(bundle(unique),{apply:true});
    const before = source.read();
    source.addInventory({
      mutationId:randomUUID(), expectedRevision:before.revision,
      characterId:before.context.characterId, catalogId:unique.id, quantity:2,
    });
    const serialized = JSON.parse(JSON.stringify(source.exportActive(version)));
    assert.deepEqual(serialized.catalog.entries,[unique]);
    assert.deepEqual(serialized.inventory,[{catalogId:unique.id,quantity:2}]);
    const old = destination.read();
    const request = {
      mutationId:randomUUID(), expectedRevision:old.revision,
      destination:'new-campaign', file:serialized,
    };
    const result = destination.importActive(request);
    assert.notEqual(result.context.characterId,old.context.characterId);
    assert.equal(destination.importActive(request).replayed,true);
    const confirmed = destination.exportActive(version);
    assert.deepEqual(confirmed.inventory,serialized.inventory);
    assert.deepEqual(confirmed.catalog,serialized.catalog);
  });
}

test('the protected catalogue still declines a unique item outside its reviewed inventory', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const {campaignId,characterId} = store.read().context;
  const userId = 'unique-rarity-fixture-owner';
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Fixture owner',campaignId,characterId});
  const writer = store.forUser(userId,'unique-rarity-fixture',{write:true});
  const unique = item('unique');
  const old = writer.read();
  const file = writer.exportActive(15);
  file.catalog.entries = [unique];
  file.inventory = [{catalogId:unique.id,quantity:1}];
  const request = {
    mutationId:randomUUID(), expectedRevision:old.revision, destination:'new-campaign', file,
  };
  assert.throws(()=>writer.importActive(request),{status:403});
  assert.deepEqual(writer.read(),old);
});