import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-terrain.json');
const cards = validateCatalog(pack);
const [snake, galeb, gnoll, ogre] = cards;

test('Princes movement and weapon users keep the fields and pages of their 2014 blocks', () => {
  const cases = [
    [snake, 17, 'medium', 'elemental', 14, 22, 30, [12,14,11,7,10,8], '1', 200],
    [galeb, 17, 'medium', 'elemental', 16, 85, 15, [20,14,20,11,12,11], '6', 2300],
    [gnoll, 18, 'medium', 'humanoid', 15, 49, 30, [16,14,13,8,11,9], '2', 450],
    [ogre, 19, 'large', 'giant', 12, 30, 30, [17,10,14,7,9,10], '1', 200],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,size,type,armorClass,hitPoints,walk,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=' + page);
    assert.equal(card.source.usage,'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size, type, armorClass, hitPoints, speed:{walk},
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
});

test('fire, rolling, pack reactions and weapon reach retain their separate triggers', () => {
  assert.match(snake.text,/Уязвима к холоду, невосприимчива к огню.*от немагического оружия/);
  assert.match(snake.text,/3 \(1к6\) урона огнём.*касается змеи или попадает по ней рукопашной атакой с расстояния до 5 футов/);
  assert.match(snake.text,/один раз кусает и один раз бьёт хвостом.*\+3.*Укус наносит 3 \(1к4 \+ 1\) колющего.*Хвост наносит 3 \(1к4 \+ 1\) дробящего/);
  assert.match(galeb.text,/Ходьба 15 футов.*перекатывании 30 футов.*вниз по склону 60 футов/);
  assert.match(galeb.text,/тот же ход прокатился прямо к цели хотя бы 20 футов.*дополнительно 7 \(2к6\).*Если цель — существо.*СЛ 16/);
  assert.match(galeb.text,/неподвижен, его невозможно отличить от обычного валуна/);
  assert.match(galeb.text,/Раз в день действием магически оживляет до двух видимых валунов не дальше 60 футов.*Интеллект и Харизма равны 1.*невосприимчив к очарованию и испугу.*сам не оживляет валуны.*концентрацию как на заклинании, максимум 1 минуту/);
  assert.match(gnoll.text,/в свой ход.*существа до 0 рукопашной атакой.*бонусным действием.*половины своей скорости и укусить/);
  assert.match(gnoll.text,/дважды атакует глефой или длинным луком и подстрекает к бойне, если умение доступно/);
  assert.match(gnoll.text,/восстанавливается на 5–6.*Одно видимое вожаку существо в пределах 30 футов.*реакцией.*рукопашную атаку.*слышит вожака и обладает умением «Бойня»/);
  assert.match(ogre.text,/одной рукой наносит 12 \(2к8 \+ 3\).*двумя руками — 14 \(2к10 \+ 3\)/);
  assert.match(ogre.text,/рукопашная или дальнобойная атака оружием \+5.*в рукопашной 5 футов.*дальность броска 30\/120 футов.*10 \(2к6 \+ 3\) колющего/);
});

test('reviewed cards install without changing prior entries and resolve combat and equipment links', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-armor.json','srd51-ordinary-weapons.json','srd51-attack-rules.json','srd51-turn-rules.json','srd51-damage-and-hits-rules.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db,{ visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  assert.equal(writer.importEntries(pack).added,4);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,4);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,4);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  let linkCount=0;
  for (const card of cards) {
    const {entry,related} = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    linkCount+=related.length;
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries,[card]);
    }
  }
  assert.equal(linkCount,19);
});
