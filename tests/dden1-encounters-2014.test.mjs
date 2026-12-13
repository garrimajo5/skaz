import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-dden1-encounters.json');
const cards = validateCatalog(pack);
const [ambush, claw, cyanwrath, frulam, guard] = cards;
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/downloads/dnd/HoardDragonQueen_Encounters.pdf#page=';

test('all five DDEN1 Appendix B stat blocks keep their printed mechanics and edition', () => {
  const cases = [
    ['ambush-drake',36,'dragon',13,22,[13,15,14,4,11,6],'1/2',100],
    ['dragonclaw',36,'humanoid',14,16,[9,16,13,11,10,12],'1',200],
    ['langdedrosa-cyanwrath',37,'humanoid',17,57,[19,13,16,10,14,12],'4',1100],
    ['frulam-mondath',37,'humanoid',16,44,[14,10,13,11,18,15],'2',450],
    ['guard-drake',37,'dragon',14,52,[16,11,16,4,10,7],'2',450],
  ];
  assert.equal(cards.length, cases.length);
  for (const [i,[slug,page,type,armorClass,hitPoints,abilities,challenge,xp]] of cases.entries()) {
    const card = cards[i];
    assert.equal(card.id, 'legacy:2014:monster:dden1-' + slug);
    assert.equal(card.kind, 'monster');
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, source + page);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(card.source.version.includes('DDEN1'));
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size:'medium', type, armorClass, hitPoints, speed:{walk:30},
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,j)=>[key,abilities[j]])),
      challenge, xp,
    });
  }
  assert.match(ambush.text, /союзник дрейка.*преимуществом.*врасплох.*первом раунде.*7 \(2к6\)/);
  assert.match(ambush.text, /\+4.*4 \(1к6 \+ 1\) колющего/);
  assert.match(claw.text, /дружественного дракона или дружественного старшего члена.*игнорирует/);
  assert.match(claw.text, /Раз за ход попадание оружием с преимуществом добавляет 7 \(2к6\)/);
  assert.match(cyanwrath.text, /короткого или продолжительного отдыха.*19 и 20/);
  assert.match(cyanwrath.text, /перезаряжается на 5–6/i);
  assert.match(cyanwrath.text, /30 футов и шириной 5 футов.*Сл 13.*22 \(4к10\).*при успехе половина/);
  assert.match(frulam.text, /Сл спасброска 14, атака заклинанием \+6/);
  assert.match(frulam.text, /1-й круг, 4 ячейки.*2-й круг, 3 ячейки.*3-й круг, 2 ячейки/);
  assert.match(frulam.text, /DDEN1 указан дробящий урон 7 \(1к10 \+ 2\)/);
  assert.match(guard.text, /в версии DDEN1 есть сопротивление электричеству/i);
  assert.match(guard.text, /один укус и один удар хвостом.*7 \(1к8 \+ 3\) колющего.*6 \(1к6 \+ 3\) дробящего/);
});

function installedCatalog(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of [
    'srd51-ordinary-weapons.json',
    'srd51-ability-rolls.json',
    'srd51-combat-order.json',
    'srd51-damage-and-hits-rules.json',
  ]) writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  const reader = createCatalog(db, { visible:isReviewedCatalogEntry });
  return { db, writer, reader };
}

test('the protected reader finds each entry by both names and opens the exact linked editions', t => {
  const { db, writer, reader } = installedCatalog(t);
  const readRows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = readRows.all();
  const ids = new Set(cards.map(({id})=>id));
  const preview = writer.importEntries(pack);
  assert.equal(preview.added,5);
  assert.deepEqual(readRows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,5);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,5);
  assert.deepEqual(readRows.all().filter(({id})=>!ids.has(id)),before);
  for (const card of cards) {
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, monsterType:card.monster.type,
        size:'medium', movement:'walk', challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries,[card]);
    }
    const detail = lookup(reader,card.id);
    assert.deepEqual(detail.entry,card);
    assert.deepEqual(detail.related.map(({id})=>id),card.links);
  }
  const spellCircles = [0,0,0,1,1,1,1,2,2,2,3,3];
  const spells = lookup(reader,frulam.id).related.filter(({kind})=>kind==='spell');
  assert.deepEqual(spells.map(({id})=>lookup(reader,id).entry.spell.level).sort(),spellCircles);
  assert.ok(frulam.text.includes('Подготовленные заклинания жреца'));
  for (const { id } of spells) assert.ok(frulam.text.includes(lookup(reader,id).entry.name.ru), id);
  assert.equal(reader.search(new URLSearchParams({kind:'monster',q:'Guard Drake',source:guard.source.title})).total,1);
});

test('a same-ID personal Guard Drake blocks the full batch and does not become a reviewed variant', t => {
  const { db, writer, reader } = installedCatalog(t);
  const personal = { ...guard, text:'Личное описание дрейка для вымышленной кампании.' };
  writer.importEntries({schemaVersion:1,entries:[personal]},{apply:true});
  const readRows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = readRows.all();
  assert.throws(()=>writer.importEntries(pack,{apply:true}),{status:409});
  assert.deepEqual(readRows.all(),before);
  assert.deepEqual(lookup(writer,guard.id).entry,personal);
  assert.throws(()=>lookup(reader,guard.id),{status:404});
});
