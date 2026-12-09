import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';
import {createCatalog, validateCatalog} from '../server/catalog.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["spell-scroll"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('the 2014 spell scroll distinguishes use, interrupted casting and copying',()=>{
  const entry=packs[0].entries[0];
  assert.deepEqual(entry.item,{type:'scroll',rarity:'varies',attunement:false});
  assert.match(entry.text,/в списке твоего класса.*обычное время без материальных компонентов/u);
  assert.match(entry.text,/Если накладывание прервано, свиток сохраняется/u);
  assert.match(entry.text,/круг выше тех, которые ты обычно можешь накладывать.*проверку своей заклинательной характеристики.*10 \+ круг заклинания.*При провале заклинание исчезает/u);
  assert.match(entry.text,/проверку Интеллекта \(Магия\).*10 \+ круг заклинания.*при любом результате проверки/u);
  assert.match(entry.text,/1-го круга или выше.*можешь подготовить заклинание этого круга как волшебник/u);
  assert.match(entry.text,/2 часа и 50 зм за каждый круг/u);
  assert.match(entry.text,/1 час и 10 зм за каждый круг/u);
  assert.match(entry.text,/4 часа, 100 зм и проверка Магии со СЛ 12/u);
  assert.match(entry.text,/потеряна.*заново записать подготовленные заклинания/u);
  assert.deepEqual(read('srd51-spell-scroll.coverage').entries[0].copyingRulePages,[54,55]);
  assert.match(entry.text,/^Заговор — обычный · СЛ 13 · атака \+5$/mu);
  assert.match(entry.text,/^9 круг — легендарный · СЛ 19 · атака \+11$/mu);
});

test('the 2014 spell scroll imports once and survives the v15 inventory transfer',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const entries=packs.map(pack=>pack.entries[0]);
    const {baseline,dependents}=withoutCatalogRecords(bundle,entries);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(),history=store.history();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const [index,pack] of packs.entries()){
      const [entry]=pack.entries;
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[242]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const entry of entries){
      const game=store.read();
      const request={mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed,true);
    }
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries,store.inventory().entries);
  }finally{store.close();restored.close();}
});

const copyingBatch = 'spell-scroll-copying';
const [oldScroll] = validateCatalog(read('history/2026-12-09/spell-scroll-copying-prior'));
const currentScroll = validateCatalog(packs[0])[0];

test('the copying note updates only the exact bundled scroll and rolls back byte for byte', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const { bundle } = bundledCatalog();
  catalog.importEntries({ ...bundle, entries: bundle.entries.map(entry => entry.id === oldScroll.id ? oldScroll : entry) }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const lookup = () => catalog.lookup(new URLSearchParams({ id: oldScroll.id })).entry;
  const update = mode => updateReviewedSpellClarifications(database, mode, copyingBatch);
  const before = rows();
  assert.deepEqual(update('--preview').pending, [oldScroll.id]);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(lookup(), currentScroll);
  assert.deepEqual(rows().filter(row => row.id !== oldScroll.id), before.filter(row => row.id !== oldScroll.id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);

  const local = { ...oldScroll, text: 'Условие мастера о переписывании.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(local), local.id);
  const untouched = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*spell-scroll/);
  assert.deepEqual(rows(), untouched);
});

test('a saved v1 scroll remains in inventory while its shared rules update', t => {
  const store = openStore(':memory:');
  const receiver = openStore(':memory:');
  t.after(() => { store.close(); receiver.close(); });
  const { bundle } = bundledCatalog();
  store.catalog.importEntries({ ...bundle, entries: bundle.entries.map(entry => entry.id === oldScroll.id ? oldScroll : entry) }, { apply: true });
  const start = store.read();
  store.addInventory({ mutationId: randomUUID(), expectedRevision: start.revision,
    characterId: start.context.characterId, catalogId: oldScroll.id, quantity: 2 });
  const before = store.read();
  const inventory = store.inventory().entries;
  const saved = store.exportActive(15);
  const preview = store.catalog.previewBundled();
  assert.equal(preview.updated, 1);
  store.catalog.installBundled({ version: preview.version });
  assert.deepEqual(store.catalog.lookup(new URLSearchParams({ id: oldScroll.id })).entry, currentScroll);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.inventory().entries, inventory);
  assert.equal(inventory.find(entry => entry.catalogId === oldScroll.id).quantity, 2);

  const cleanPreview = receiver.catalog.previewBundled();
  receiver.catalog.installBundled({ version: cleanPreview.version });
  receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file: saved });
  assert.deepEqual(receiver.inventory().entries, inventory);
  assert.deepEqual(receiver.catalog.lookup(new URLSearchParams({ id: oldScroll.id })).entry, currentScroll);
});
