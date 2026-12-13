import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-rise-supplement-items.json');
const cards = validateCatalog(pack);
const [scroll, plate, cold, poison] = cards;

test('the protection scroll distinguishes an individual breakthrough from the end of the barrier', () => {
  assert.deepEqual(scroll.item,{type:'scroll',rarity:'rare',attunement:false});
  assert.match(scroll.text,/за действие.*5 минут.*радиусом 5 футов и высотой 10 футов/);
  assert.match(scroll.text,/указанного вида не могут войти в цилиндр или воздействовать на то, что находится внутри/);
  assert.match(scroll.text,/твоё перемещение поместит существо этого вида внутрь цилиндра, действие свитка заканчивается/);
  assert.match(scroll.text,/действие на проверку Харизмы СЛ 15.*барьер перестаёт действовать на это существо/);
});

test('each resistance item has its own damage type, attunement and source locator', () => {
  assert.equal(cards.length,4);
  for (const [card,page,type,attunement,damage] of [
    [scroll,3,'scroll',false,null],
    [plate,2,'armor',true,'электричеством'],
    [cold,3,'ring',true,'холодом'],
    [poison,3,'ring',true,'ядом'],
  ]) {
    assert.equal(card.source.url,'https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page='+page);
    assert.deepEqual(card.item,{type,rarity:'rare',attunement});
    assert.ok(isReviewedCatalogEntry(card));
    if (damage) assert.ok(card.text.includes('урону '+damage));
  }
  assert.match(cold.text,/с турмалином/);
  assert.match(poison.text,/с аметистом/);
});

test('the exact Rise item variants remain searchable without changing the general cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-armor.json','legacy-2014-creature-type-spell-targets.json']) {
    writer.importEntries(read(file),{apply:true,withBundledLinks:true});
  }
  const reader = createCatalog(db,{visible:isReviewedCatalogEntry});
  const rows = db.prepare('select id,entry_json from catalog_entries order by id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  assert.equal(writer.importEntries(pack).added,4);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,4);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,4);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  for(const card of cards){
    const detail=reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(detail.entry,card);
    assert.deepEqual(detail.related.map(({id})=>id),card.links);
    for(const q of Object.values(card.name)){
      const matches=reader.search(new URLSearchParams({
        q,kind:'item',source:card.source.title,itemType:card.item.type,rarity:'rare',attunement:String(card.item.attunement),
      }));
      assert.deepEqual(matches.entries,[card]);
    }
  }
  assert.equal(cards.flatMap(card=>card.links).length,9);
});