import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-hotdq-supplement-humanoids.json');
const [bullywug, troglodyte, kobold] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=';

test('three Hoard Online Supplement v0.3 humanoids keep source pages and distinct actions', () => {
  const cases = [
    [bullywug, 6, 'medium', 15, 11, { walk:20, swim:40 }, [12,12,13,7,10,7]],
    [troglodyte, 18, 'medium', 11, 13, { walk:30 }, [14,10,14,6,10,6]],
    [kobold, 21, 'small', 13, 7, { walk:30, fly:30 }, [7,16,9,8,7,8]],
  ];
  assert.equal(pack.entries.length, cases.length);
  for (const [card,page,size,armorClass,hitPoints,speed,abilities] of cases) {
    assert.equal(card.source.url, source + page);
    assert.ok(card.source.version.includes('v0.3'));
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size, type:'humanoid', armorClass, hitPoints, speed,
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilities[i]])),
      challenge:'1/4', xp:50,
    });
  }
  assert.match(bullywug.text,/гуманоид \(болотник\)/);
  assert.match(troglodyte.text,/гуманоид \(троглодит\)/);
  assert.match(kobold.text,/гуманоид \(кобольд\)/);
  for (const card of [troglodyte,kobold]) {
    assert.match(card.text,/ко всем броскам атаки\. Помеха также действует на проверки Мудрости \(Восприятие\), основанные на зрении/);
  }
  assert.match(bullywug.text, /20 футов в длину и до 10 футов в высоту.*с места/);
  assert.match(bullywug.text, /из укуса и удара копьём.*20\/60 футов.*двумя руками в ближнем бою/);
  assert.match(troglodyte.text, /кроме троглодита.*не дальше 5 футов.*СЛ 12.*отравлено до начала своего следующего хода.*всех троглодитов на 1 час/);
  assert.match(troglodyte.text, /один укус и два удара когтями/);
  assert.match(kobold.text, /не дальше 5 футов от цели есть хотя бы один дееспособный союзник кобольда/);
  assert.match(kobold.text, /дальнобойная атака оружием \+5 по одной цели строго под кобольдом.*6 \(1к6 \+ 3\) дробящего/);
});

test('the three cards install together, search in both languages and preserve ordinary kobolds', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-weapons.json','srd51-ability-rolls.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db, { visible:isReviewedCatalogEntry });
  const oldKobold = lookup(reader,'srd51:2014:monster:kobold').entry;
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  assert.equal(writer.importEntries(pack).added,3);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,3);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,3);
  assert.deepEqual(rows.all().filter(({id})=>!pack.entries.some(card=>card.id===id)),before);
  assert.deepEqual(lookup(reader,oldKobold.id).entry,oldKobold);
  for (const card of [bullywug,troglodyte,kobold]) {
    const { entry, related } = lookup(reader,card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    for (const q of Object.values(card.name)) {
      const results = reader.search(new URLSearchParams({q,kind:'monster',source:card.source.title,challenge:'1/4'}));
      assert.deepEqual(results.entries,[card]);
    }
  }
});
