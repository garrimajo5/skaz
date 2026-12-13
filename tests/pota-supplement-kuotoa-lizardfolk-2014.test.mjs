import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-kuotoa-lizardfolk.json');
const cards = validateCatalog(pack);
const [base, priest, whip, shaman, monarch] = cards;

test('five aquatic humanoids retain separate printed statistics and page references', () => {
  const cases = [
    [base,22,13,18,[13,10,11,11,10,8],'1/4',50],
    [priest,22,13,97,[16,14,16,13,16,14],'6',2300],
    [whip,23,11,65,[14,10,14,12,14,11],'1',200],
    [shaman,24,13,27,[15,10,13,10,15,8],'2',450],
    [monarch,24,15,78,[17,12,15,11,11,15],'4',1100],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,armorClass,hitPoints,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=' + page);
    assert.equal(card.source.usage,'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size:'medium', type:'humanoid', armorClass, hitPoints, speed:{walk:30,swim:30},
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
});

test('the net, shield and pincer staff keep independent roll types and size limits', () => {
  for (const card of [base,priest,whip]) {
    assert.match(card.text,/дышит воздухом и под водой/i);
    assert.match(card.text,/30 футов.*невидимых существ и существ на Эфирном плане.*Если такое существо движется, куо-тоа определяет его точное место/);
    assert.match(card.text,/преимущество на проверки характеристик и спасброски при освобождении из захвата/);
    assert.match(card.text,/На солнечном свету совершает все броски атаки с помехой\. Помеха также действует на проверки Мудрости \(Восприятие\), которые зависят от зрения/);
  }
  assert.match(base.text,/Сеть:.*5\/15 футов.*существо Большого размера или меньше.*опутывает.*проверку Силы СЛ 10.*Сеть имеет КД 10.*5 рубящего урона/);
  assert.match(base.text,/промахивается .*рукопашной атакой оружием.*реакцией.*спасброска Силы СЛ 11.*нельзя пользоваться.*не может или не хочет его отпустить.*тратит действие и успешно проходит проверку Силы СЛ 11/);
  assert.match(whip.text,/Жезл достаёт на 10 футов.*5 \(1к6 \+ 2\) колющего.*существу Среднего размера или меньше.*СЛ освобождения 14.*не может атаковать жезлом другую цель/);
  assert.match(priest.text,/Скипетр наносит 6 \(1к6 \+ 3\) дробящего и 14 \(4к6\) урона электричеством/);
});

test('forms, spell slots and the monarch’s temporary hit points keep their boundaries', () => {
  const circles = card => [...card.text.matchAll(/^(\d)-й круг, (\d) ячейки/gm)].map(match=>Number(match[2]));
  assert.deepEqual(circles(priest),[4,3,3,3,2]);
  assert.match(priest.text,/10-го уровня.*Мудрость, СЛ 14 и \+6/);
  assert.match(whip.text,/2-го уровня.*Мудрость, СЛ 12 и \+4.*3 ячейки 1-го круга/);
  assert.deepEqual(circles(shaman),[4,3,2]);
  assert.match(shaman.text,/Только в облике людоящера действует заклинатель 5-го уровня/);
  assert.match(shaman.text,/Призыв животных \(только рептилии\)/);
  assert.match(shaman.text,/5 \(1к6 \+ 2\) колющего урона, в форме крокодила — 7 \(1к10 \+ 2\)/);
  assert.match(shaman.text,/при попадании укусом шаман захватывает существо Большого размера или меньше, СЛ освобождения 12.*опутано.*не может кусать другую цель.*Возврат в истинный облик прекращает захват/);
  assert.match(shaman.text,/Действием шаман магически принимает форму крокодила на срок до 1 часа.*характеристики, кроме размера.*надетое и переносимое снаряжение не превращается вместе с ним.*бонусным действием.*При смерти.*после короткого или продолжительного отдыха/);
  assert.match(monarch.text,/Раз за ход при попадании трезубцем в ближнем бою.*10 \(3к6\).*столько же временных хитов/);
});

test('the five cards install once and resolve 51 links, including 24 distinct spells', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-armor.json','srd51-ordinary-weapons.json','srd51-ability-rolls.json','srd51-monster-actions-and-lairs.json','srd51-damage-and-hits-rules.json','phb-2014-low-circle-summaries.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db,{ visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  const spellCounts = [0,14,4,9,0];
  const spells = new Set();
  assert.equal(writer.importEntries(pack).added,5);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,5);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,5);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  let linkCount=0;
  for (const [index,card] of cards.entries()) {
    const {entry,related} = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    linkCount+=related.length;
    const spellLinks = related.filter(link=>link.kind==='spell');
    assert.equal(spellLinks.length,spellCounts[index]);
    for (const {id} of spellLinks) {
      const {entry:spell} = reader.lookup(new URLSearchParams({id}));
      assert.ok(spell.text.trim());
      assert.equal(spell.ruleset,'5e-2014');
      spells.add(spell.id);
    }
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries,[card]);
    }
  }
  assert.equal(linkCount,51);
  assert.equal(spells.size,24);
  assert.ok(spells.has('phb:2014:spell:thorn-whip'));
});
