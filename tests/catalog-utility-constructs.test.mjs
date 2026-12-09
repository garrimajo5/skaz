import {CATALOG_TOTAL, MONSTER_TOTAL} from './catalog-expectations.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import {openStore} from '../server/store.mjs';import {bundledCatalog} from '../server/bundled-catalog.mjs';import {validateCatalog} from '../server/catalog.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8')),pack=read('srd51-utility-constructs'),manifest=read('srd51-utility-constructs.coverage');
test('utility constructs preserve distinct poison duration, guardian bounds, rounding and stored-spell limits',()=>{
 const all=validateCatalog(bundledCatalog().bundle);assert.equal(validateCatalog(pack).length,2);assert.equal(manifest.expectedSubsetCount,2);assert.equal(manifest.completeGameCatalog,false);for(const e of pack.entries){const row=manifest.entries.find(r=>r.id===e.id);assert.equal(e.source.url,manifest.sourceUrl+'#page='+row.pages[0]);assert.equal(e.source.usage,'cc-by-4.0');assert.match(e.source.attribution,/Wizards of the Coast/);assert.equal(e.monster.type,'construct');for(const id of e.links)assert.ok(all.some(e=>e.id===id),id);}
 const [h,g]=pack.entries;assert.deepEqual([h.monster.size,h.monster.hitPoints,h.monster.challenge,h.monster.xp],['tiny',5,'0',10]);assert.deepEqual(h.monster.speed,{walk:20,fly:40});assert.match(h.text,/на 5 или больше/);assert.match(h.text,/5 \(1d10\) минут/);assert.match(h.text,/бессознательна, пока отравлена таким образом/);assert.match(h.text,/на одном плане/i);assert.deepEqual([g.monster.armorClass,g.monster.hitPoints,g.monster.challenge,g.monster.xp],[17,142,'7',2900]);assert.match(g.text,/60 футов.*половина.*округлением вверх/);assert.match(g.text,/хотя бы 1 хит/);assert.match(g.text,/не выше 4 уровня/);assert.match(g.text,/без компонентов/);assert.match(g.text,/одновременно хранится только одно/);assert.match(g.text,/Реакция.*\+2 к КД.*5 футов/);
});
test('two utility cards upgrade without touching game and every construct is rejected as an inventory item',()=>{
 const s=openStore(':memory:');try{const ids=new Set(pack.entries.map(e=>e.id));s.catalog.importEntries({schemaVersion:1,entries:bundledCatalog().bundle.entries.filter(e=>!ids.has(e.id))},{apply:true});assert.equal(s.catalog.coverage().total,bundledCatalog().bundle.entries.length-2);const before=s.read(),history=s.history(),p=s.catalog.previewBundled();assert.equal(p.added,2);assert.equal(p.updated,0);s.catalog.installBundled({version:p.version});assert.equal(s.catalog.coverage().total,CATALOG_TOTAL);assert.equal(s.catalog.coverage().structuredMonsters,MONSTER_TOTAL);assert.equal(s.catalog.importEntries(pack,{apply:true}).unchanged,2);const constructs=s.catalog.search(new URLSearchParams({kind:'monster',monsterType:'construct'}));assert.equal(constructs.total,9);for(const e of constructs.entries)assert.throws(()=>s.addInventory({mutationId:randomUUID(),expectedRevision:s.read().revision,characterId:s.read().context.characterId,catalogId:e.id,quantity:1}),{status:422});assert.equal(s.inventory().entries.length,0);assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),history);
 }finally{s.close();}
});

test('Shield Guardian adds two internal rule links while preserving the original stat block and game', () => {
 const store = openStore(':memory:');
 try {
  const {bundle} = bundledCatalog();
  const [before] = validateCatalog(read('history/2026-12-09/shield-guardian-concentration-prior'));
  const published = pack.entries.find(entry => entry.id === before.id);
  const oldBundle = { ...bundle, entries:bundle.entries.map(entry => entry.id === before.id ? before : entry) };
  store.catalog.importEntries(oldBundle, {apply:true});
  const initialGame = store.read();
  const initialHistory = store.history();
  const preview = store.catalog.previewBundled();
  assert.equal(preview.updated, 1);
  assert.equal(store.catalog.installBundled({version:preview.version}).updated, 1);
  assert.equal(store.catalog.installBundled({version:store.catalog.previewBundled().version}).updated, 0);
  const {entry,related} = store.catalog.lookup(new URLSearchParams({id:before.id}));
  assert.deepEqual(entry.monster,before.monster);
  assert.deepEqual(entry,validateCatalog({schemaVersion:1,entries:[published]})[0]);
  assert.match(entry.text,/её поддерживает страж после накладывания/u);
  assert.match(entry.text,/страж получает урон, он делает спасбросок Телосложения/u);
  assert.deepEqual(related.map(row=>row.id).filter(id=>!before.links.includes(id)),[
   'srd51:2014:mechanic:concentration','srd51:2014:spell:stoneskin',
  ]);
  assert.deepEqual(store.read(),initialGame);
  assert.deepEqual(store.history(),initialHistory);
 } finally {store.close();}
});

test('the protected Guardian update can roll back and refuses a personal text at the same ID', () => {
 const db = new DatabaseSync(':memory:');
 try {
  const catalog = createCatalog(db);
  const {bundle} = bundledCatalog();
  const [before] = validateCatalog(read('history/2026-12-09/shield-guardian-concentration-prior'));
  catalog.importEntries({...bundle,entries:bundle.entries.map(entry => entry.id === before.id ? before : entry)}, {apply:true});
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const prior = rows();
  const update = mode => updateReviewedSpellClarifications(db,mode,'shield-guardian-concentration');
  assert.deepEqual(update('--preview').pending,[before.id]);
  assert.deepEqual(rows(),prior);
  assert.equal(update('--apply').changed,1);
  assert.equal(update('--apply').changed,0);
  assert.deepEqual(rows().filter(row=>row.id!==before.id),prior.filter(row=>row.id!==before.id));
  assert.equal(update('--rollback').changed,1);
  assert.equal(update('--rollback').changed,0);
  assert.deepEqual(rows(),prior);
  db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?')
    .run(JSON.stringify({...before,text:before.text+'\nПравило мастера.'}),before.id);
  const personal = rows();
  assert.throws(()=>update('--apply'),/Unreviewed version.*shield-guardian/);
  assert.deepEqual(rows(),personal);
 } finally {db.close();}
});
