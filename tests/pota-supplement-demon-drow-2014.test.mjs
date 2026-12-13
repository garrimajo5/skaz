import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-demon-drow.json');
const cards = validateCatalog(pack);
const [barlgura, mage, demon] = cards;

test('Princes demons and mage carry the base 2014 statistics and original publication pages', () => {
  const cases = [
    [barlgura,9,'large','fiend',15,68,{walk:30,climb:30},[18,15,16,7,14,9],'5',1800],
    [mage,15,'medium','humanoid',12,45,{walk:30},[9,14,10,17,13,12],'7',2900],
    [demon,32,'medium','fiend',13,66,{walk:30,fly:30},[1,17,12,14,13,14],'4',1100],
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
test('innate casting, sunlight and conditional combat remain on their respective blocks', () => {
  assert.match(barlgura.text,/Мудрость, СЛ 13, материальные компоненты не требуются.*По разу в день доступны Опутывание и Воображаемая сила.*По два раза в день доступны Маскировка и Невидимость.*только на себя/);
  assert.match(barlgura.text,/все броски рукопашных атак оружием в этом ходу.*все броски атаки против него.*до начала его следующего хода/);
  assert.match(mage.text,/КД 12, под Доспехами мага — 15/);
  assert.match(mage.text,/Харизму, СЛ 12.*Левитация накладывается только на себя/);
  const slots=[...mage.text.matchAll(/^(\d)-й круг, (\d) ячейки/gm)].map(match=>Number(match[2]));
  assert.deepEqual(slots,[4,3,3,3,2]);
  assert.match(mage.text,/Интеллект, СЛ 14 и \+6 к атакам заклинаниями/);
  assert.match(mage.text,/Под солнечным светом все броски атаки совершаются с помехой.*проверкам Мудрости \(Восприятие\), которые зависят от зрения/);
  assert.match(mage.text,/Раз в день.*действием магически призвать квазита или попытаться призвать теневого демона с вероятностью 50%.*Призванный демон появляется.*в пределах 60 футов.*не может призывать других демонов.*до 10 минут.*при смерти мага или демона.*отпускает его действием/);
  assert.match(demon.text,/сквозь других существ и предметы как по труднопроходимой местности.*заканчивает свой ход внутри предмета.*5 \(1к10\)/);
  assert.match(demon.text,/При ярком свете все броски атаки совершаются с помехой.*проверкам Мудрости \(Восприятие\), которые зависят от зрения.*тусклом свете или темноте.*бонусным действием Спрятаться/);
  assert.match(demon.text,/по одному существу.*10 \(2к6 \+ 3\) психического.*атаковал с преимуществом.*17 \(4к6 \+ 3\)/);
});

test('the three cards install together, with the two fiend forms and 24 distinct spells linked', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-ability-rolls.json','srd51-damage-and-hits-rules.json','srd51-combat-action-choices.json','srd51-monster-actions-and-lairs.json','phb-2014-low-circle-summaries.json','phb-2014-spell-summaries-2-5.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const reader = createCatalog(db,{ visible:isReviewedCatalogEntry });
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id})=>id));
  const links = new Set();
  assert.equal(writer.importEntries(pack).added,3);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,3);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,3);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  for (const card of cards) {
    const {entry,related} = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    for(const spell of related.filter(item=>item.kind==='spell')) {
      assert.ok(reader.lookup(new URLSearchParams({id:spell.id})).entry.text.trim());
      links.add(spell.id);
    }
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({q,kind:'monster',source:card.source.title,challenge:card.monster.challenge}));
      assert.deepEqual(result.entries,[card]);
    }
  }
  assert.equal(links.size,24);
  assert.ok(links.has('phb:2014:spell:phantasmal-force'));
  assert.ok(links.has('phb:2014:spell:witch-bolt'));
  assert.ok(mage.links.includes('srd51:2014:monster:quasit'));
  assert.ok(mage.links.includes(demon.id));
});
