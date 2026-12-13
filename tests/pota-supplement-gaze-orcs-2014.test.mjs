import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-gaze-orcs.json');
const cards = validateCatalog(pack);
const [jackal, monitor, eye, orog, hulk] = cards;

test('four named Princes blocks and the monitor variant retain printed fields', () => {
  const cases = [
    [jackal,21,'medium','humanoid',12,18,{walk:40},[11,15,11,13,11,10],'1/2',100],
    [monitor,23,'medium','humanoid',13,65,{walk:30,swim:30},[14,10,14,12,14,11],'3',700],
    [eye,28,'medium','humanoid',16,45,{walk:30},[16,12,16,9,13,12],'2',450],
    [orog,28,'medium','humanoid',18,42,{walk:30},[18,12,18,12,11,12],'2',450],
    [hulk,35,'large','monstrosity',18,93,{walk:30,burrow:20},[20,13,16,9,10,10],'5',1800],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,size,type,armorClass,hitPoints,speed,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=' + page);
    assert.equal(card.source.usage,'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size, type, armorClass, hitPoints, speed,
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
  assert.match(monitor.source.version,/вариант$/);
  for (const card of [jackal,eye,orog,hulk]) assert.doesNotMatch(card.source.version,/вариант$/);
});

test('the two gazes keep different saves, timing, responses and immunities', () => {
  assert.match(jackal.text,/одновременно немагическое и непосеребрённое/);
  assert.match(jackal.text,/конкретного человека Среднего размера, гибрида.*Маленького шакала.*меняется размер.*снаряжение сохраняет форму.*При смерти/);
  assert.match(jackal.text,/Укус доступен шакалу и гибриду, скимитар — человеку и гибриду/);
  assert.match(jackal.text,/видимое шакальнику существо не дальше 30 футов.*Мудрости СЛ 10.*теряет сознание на 10 минут.*разбудить его, потратив действие.*иммунитет к взгляду этого шакальника на 24 часа.*нежить и существ с иммунитетом к очарованию/);
  assert.match(hulk.text,/начинает ход не дальше 30 футов и может видеть глаза увальня.*Харизмы СЛ 15.*Недееспособный увалень/);
  assert.match(hulk.text,/теряет реакции до начала своего следующего хода.*На 1–4 ничего не делает.*На 5–6 не совершает действие, но использует всё перемещение в случайном направлении.*На 7–8 делает одну рукопашную атаку по случайному существу в досягаемости.*Если подходящей цели нет, ничего не делает/);
  assert.match(hulk.text,/не застигли врасплох.*в начале своего хода отвести глаза.*не видит увальня до начала своего следующего хода.*немедленно бросает спасбросок/);
  assert.match(hulk.text,/через сплошную скалу с половиной скорости копания.*шириной 5 футов и высотой 8 футов/);
});

test('the monitor, orc priest and orog retain distinct actions and spell access', () => {
  assert.match(monitor.text,/Вариант куо-тоа кнута.*КД 13 учитывает модификатор Мудрости.*лишён свойства «Использование заклинаний»/);
  assert.match(monitor.text,/кусает один раз и дважды бьёт без оружия.*\+6.*4 \(1к4 \+ 2\).*5 \(1к6 \+ 2\).*3 \(1к6\).*до конца следующего хода куо-тоа/);
  assert.ok(monitor.links.includes('legacy:2014:monster:pota-supplement-kuo-toa-whip'));
  assert.ok(!monitor.links.some(id=>id.includes(':spell:')));
  assert.match(eye.text,/Бонусным действием.*до своей скорости.*видимого враждебного существа.*4 \(1к8\).*уже включён/);
  assert.match(eye.text,/3-го уровня.*Мудрость, СЛ 11 и \+3.*Подготовил следующие заклинания жреца.*4 ячейки 1-го круга.*2 ячейки 2-го круга.*Божественное оружие в форме копья/);
  assert.match(eye.text,/11 \(1к6 \+ 3 \+ 1к8\).*Врукопашную двумя руками.*12 \(2к8 \+ 3\)/);
  assert.match(orog.text,/Бонусным действием.*до своей скорости.*видимого враждебного существа.*две атаки секирой/);
  assert.match(orog.text,/Метательное копьё:.*\+6.*30\/120 футов.*7 \(1к6 \+ 4\)/);
});

test('five records install atomically and preserve thirty reviewed combat and spell links', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-armor.json','srd51-ordinary-weapons.json','srd51-ability-rolls.json','srd51-turn-rules.json','srd51-monster-actions-and-lairs.json','srd51-combat-order.json','srd51-passive-and-group-checks.json','phb-2014-low-circle-summaries.json','legacy-2014-pota-supplement-kuotoa-lizardfolk.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db,{ visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  assert.equal(writer.importEntries(pack).added,5);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,5);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,5);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  let linkCount=0;
  let spellCount=0;
  for (const card of cards) {
    const {entry,related} = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    linkCount+=related.length;
    spellCount+=related.filter(link=>link.kind==='spell').length;
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries,[card]);
    }
  }
  assert.equal(linkCount,30);
  assert.equal(spellCount,7);
});
