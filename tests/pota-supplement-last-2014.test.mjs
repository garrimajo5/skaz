import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-last.json');
const cards = validateCatalog(pack);
const [dao, mezzoloth, nycaloth, revenant] = cards;

test('the four last named Princes monsters retain their source pages and exact statistics', () => {
  const cases = [
    [dao,13,'large','elemental',18,187,{walk:30,burrow:30,fly:30},[23,12,24,12,13,14],'11',7200],
    [mezzoloth,26,'medium','fiend',18,75,{walk:40},[18,11,16,7,10,11],'5',1800],
    [nycaloth,27,'large','fiend',18,123,{walk:40,fly:60},[20,11,19,12,10,15],'9',5000],
    [revenant,29,'medium','undead',13,136,{walk:30},[18,14,18,13,16,18],'5',1800],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,size,type,armorClass,hitPoints,speed,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=' + page);
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size, type, armorClass, hitPoints, speed,
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
});
test('dao and yugoloths retain exact roll types and distinct spell and movement limits', () => {
  assert.match(dao.text,/сквозь немагическую необработанную землю и камень, не нарушая породу/);
  assert.match(dao.text,/с преимуществом бросает спасброски Силы и Ловкости против эффектов, которые могут сбить его с ног/);
  assert.match(dao.text,/молотом существо Огромного размера или меньше сбивается с ног, если провалит проверку Силы СЛ 18/);
  assert.match(dao.text,/Призыв элементаля \(только земляного\)/);
  assert.deepEqual(dao.links.filter(id=>id.includes(':spell:')).length,12);
  for (const monster of [mezzoloth,nycaloth]) {
    assert.match(monster.text,/преимущество на спасброски против заклинаний и других магических эффектов/);
    assert.match(monster.text,/Магически телепортируется на расстояние до 60 футов в видимое свободное пространство вместе со всем надетым и переносимым снаряжением/);
  }
  assert.match(mezzoloth.text,/На телепортацию меззолот тратит отдельное действие/);
  assert.match(mezzoloth.text,/СЛ 11.*Тьму и Рассеивание магии по два раза в день каждое, Облако смерти — раз в день/);
  assert.match(nycaloth.text,/Без ограничения и без материальных компонентов.*Невидимость только на себя/);
  assert.match(nycaloth.text,/две рукопашные атаки либо одну рукопашную атаку с телепортацией до или после неё/);
  assert.match(nycaloth.text,/Телосложения СЛ 16.*5 \(2к4\) рубящего в начале каждого хода существа.*последующее попадание когтем по раненой цели увеличивает урон от раны на 5 \(2к4\).*проверкой Мудрости \(Медицина\) СЛ 13.*Магическое лечение цели также закрывает рану/);
});

test('revenant’s stopped regeneration, body and revenge are separate effects', () => {
  assert.match(revenant.text,/отравлению и ошеломлению.*всем эффектам изгнания нежити/);
  assert.match(revenant.text,/В начале своего хода восстанавливает 10 хитов.*получает урон огнём или излучением, регенерация не срабатывает в начале его следующего хода.*уничтожается, только если он начинает ход с 0 хитами и не регенерирует/);
  assert.match(revenant.text,/Через 24 часа.*другой труп на том же плане.*полностью восстанавливает хиты.*Пока душа вне тела, заклинание Желание.*в загробную жизнь навсегда/);
  assert.match(revenant.text,/Существо, которому ревенант поклялся отомстить.*14 \(4к6\).*Вместо урона можно захватить цель Большого размера или меньше, СЛ освобождения 14/);
  assert.match(revenant.text,/Мстительный взгляд.*видимое ревенанту существо в пределах 30 футов, которому он поклялся отомстить.*Мудрости СЛ 15.*парализована.*ревенант не нанесёт ей урон.*до конца его следующего хода.*боится ревенанта 1 минуту.*В конце каждого своего хода.*Если цель видит ревенанта, повторный спасбросок от испуга она делает с помехой/);
});

test('last four named blocks register atomically with fifty links and seventeen distinct playable spells', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ordinary-armor.json','srd51-ordinary-weapons.json','srd51-ability-rolls.json','srd51-monster-actions-and-lairs.json','srd51-damage-and-hits-rules.json','srd51-damage-healing.json','srd51-cleric-class-and-life.json','srd51-passive-and-group-checks.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db,{ visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  const spellCounts = [12,3,5,1];
  const spells = new Set();
  const lookup = id=>reader.lookup(new URLSearchParams({id}));
  assert.equal(writer.importEntries(pack).added,4);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,4);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,4);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  let linkCount=0;
  for (const [index,card] of cards.entries()) {
    const {entry,related} = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    linkCount+=related.length;
    const spellLinks = related.filter(link=>link.kind==='spell');
    assert.equal(spellLinks.length,spellCounts[index]);
    for (const {id} of spellLinks) {
      const {entry:spell} = lookup(id);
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
  assert.equal(linkCount,50);
  assert.equal(spells.size,17);
});
