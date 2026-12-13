import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-rise-weapons.json');
const [arrow, dagger] = validateCatalog(pack);

test('the dragon slaying arrow can spend its magic only after the additional damage', () => {
  assert.deepEqual(arrow.item,{type:'weapon',rarity:'very-rare',attunement:false});
  assert.match(arrow.source.url,/RiseTiamatSupplement\.pdf#page=2$/);
  assert.match(arrow.text,/дракон получает урон от этой стрелы.*Телосложения СЛ 17/);
  assert.match(arrow.text,/При провале.*6к10 колющего урона, при успехе — половину.*После того как стрела наносит дракону дополнительный урон.*обычной стрелой/);
  assert.ok(arrow.links.includes('srd51:2014:item:arrow-of-slaying'));
});

test('the dagger replaces both bonuses and acid damage only against an enemy of the Cult', () => {
  assert.deepEqual(dagger.item,{type:'weapon',rarity:'rare',attunement:false});
  assert.match(dagger.source.url,/RiseTiamat_Excerpt\.pdf#page=1$/);
  assert.match(dagger.text,/\+1 к броскам атаки и урона.*При попадании.*1к6 урона кислотой/);
  assert.match(dagger.text,/Против врагов Культа Дракона.*броскам атаки и урона составляет \+2.*дополнительный урон кислотой — 2к6/);
  assert.ok(dagger.links.includes('srd51:2014:item:dagger'));
});

test('search resolves both supplied items with their real source and all links after an idempotent install', t => {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const writer=createCatalog(db);
  writer.installBundled({version:writer.previewBundled().version});
  for(const file of [
    'srd51-ordinary-weapons.json','srd51-passive-and-group-checks.json',
    'srd51-damage-healing.json','srd51-attack-rules.json',
  ]) writer.importEntries(read(file),{apply:true,withBundledLinks:true});
  const reader=createCatalog(db,{visible:isReviewedCatalogEntry});
  const rows=db.prepare('select id,entry_json from catalog_entries order by id');
  const before=rows.all();
  const ids=new Set([arrow.id,dagger.id]);
  assert.equal(writer.importEntries(pack).added,2);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,2);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,2);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  for(const card of [arrow,dagger]){
    const {entry,related}=reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    for(const q of Object.values(card.name)){
      const matches=reader.search(new URLSearchParams({
        q,kind:'item',source:card.source.title,itemType:'weapon',rarity:card.item.rarity,attunement:'false',
      }));
      assert.deepEqual(matches.entries,[card]);
    }
  }
  assert.equal(arrow.links.length+dagger.links.length,6);
});