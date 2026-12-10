import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-spell-targeting-and-areas.json',import.meta.url),'utf8'));
const [targeting,areas]=validateCatalog(pack);
const cover='srd51:2014:mechanic:cover';
const spell=slug=>'srd51:2014:spell:'+slug;

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer=createCatalog(database);
  const reader=createCatalog(database,{visible:isReviewedCatalogEntry});
  writer.installBundled({ version:writer.previewBundled().version });
  return {writer,reader};
}

test('the 2014 articles are independently searchable and connect the existing rules without duplicate entries', t => {
  const {writer,reader}=fixture(t);
  const otherCount=writer.coverage().total;
  assert.equal(writer.importEntries(pack).added,2);
  assert.equal(writer.coverage().total,otherCount);
  assert.equal(writer.importEntries(pack,{apply:true}).added,2);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,2);
  assert.equal(writer.coverage().total,otherCount+2);
  for(const entry of [targeting,areas]){
    for (const q of [entry.name.ru,entry.name.en]) {
      const match=reader.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'spellcasting'}));
      assert.deepEqual(match.entries.map(card=>card.id),[entry.id]);
    }
    const detail=reader.lookup(new URLSearchParams({id:entry.id}));
    assert.deepEqual(detail.entry,entry);
    assert.deepEqual(detail.related.map(card=>card.id).sort(),entry.links);
  }
  assert.ok(targeting.links.includes(areas.id)&&areas.links.includes(targeting.id));
  assert.ok(targeting.links.includes(cover)&&areas.links.includes(cover));
  assert.ok(targeting.links.includes(spell('acid-splash')));
  assert.ok(areas.links.includes(spell('fireball')));
  assert.ok(areas.links.includes(spell('lightning-bolt')));
});

test('targeting and area coverage express different boundaries and retain each shape’s origin', () => {
  assert.match(targeting.text,/видимой цели, проверь видимость отдельно от укрытия/);
  assert.match(targeting.text,/Цель за полным укрытием выбрать напрямую нельзя/);
  assert.match(targeting.text,/точку, которую ты не видишь.*точка возникновения оказывается с ближней к тебе стороны преграды/);
  assert.match(targeting.text,/выбрать и себя.*врага или прямо требует другое существо/);
  assert.match(areas.text,/по прямым линиям от точки возникновения/);
  assert.match(areas.text,/Место исключается из области.*из-за полного укрытия/);
  assert.match(areas.text,/огонь «Огненного шара» огибает углы/);
  assert.match(areas.text,/Конус.*его ширина равна этому расстоянию/);
  assert.match(areas.text,/Куб задаётся длиной ребра.*на любой его грани/);
  assert.match(areas.text,/Цилиндр начинается в центре кругового основания/);
  assert.match(areas.text,/Линия идёт прямо от начала.*длину и ширину/);
  assert.match(areas.text,/Сфера расходится во все стороны от центра/);
  assert.match(areas.text,/Начало конуса, куба и линии по умолчанию исключается/);
  assert.match(areas.text,/Начало цилиндра и центр сферы входят в область/);
});

test('a same-ID personal area card rejects the entire public import without editing either record', t => {
  const {writer,reader}=fixture(t);
  const personal={...areas,text:'Личное правило кампании.',links:[cover]};
  writer.importEntries({schemaVersion:1,entries:[personal]},{apply:true});
  assert.equal(isReviewedCatalogEntry(personal),false);
  assert.throws(()=>writer.importEntries(pack,{apply:true}),{status:409});
  assert.deepEqual(writer.lookup(new URLSearchParams({id:areas.id})).entry,personal);
  assert.throws(()=>writer.lookup(new URLSearchParams({id:targeting.id})),{status:404});
  assert.throws(()=>reader.lookup(new URLSearchParams({id:areas.id})),{status:404});
});
