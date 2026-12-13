import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-hotdq-supplement-last.json');
const cards = validateCatalog(pack);
const [horror, captain, pureblood, malison] = cards;
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=';

test('four Hoard Online Supplement stat blocks preserve their source, defenses and distinct attacks', () => {
  const cases = [
    [horror, 10, 'construct', 20, 60, { walk:30, fly:30 }, [18,13,16,10,10,10], '4', 1100],
    [captain, 11, 'humanoid', 17, 39, { walk:30 }, [15,14,14,12,10,13], '3', 700],
    [pureblood, 22, 'humanoid', 11, 40, { walk:30 }, [11,12,11,13,12,14], '1', 200],
    [malison, 22, 'monstrosity', 12, 66, { walk:30 }, [16,14,13,14,12,16], '3', 700],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,type,armorClass,hitPoints,speed,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, source + page);
    assert.ok(card.source.version.includes('v0.3'));
    assert.equal(card.source.usage,'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size:'medium', type, armorClass, hitPoints, speed,
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
  assert.match(horror.text,/слепое зрение 60 футов\. За пределами этого радиуса слеп/);
  assert.match(horror.text,/дробящему, колющему и рубящему урону от немагического оружия, если оно не адамантиновое/);
  assert.match(horror.text,/Три заклинания, выбранные создателем.*Примеры выбора — «Огненный шар», «Раскалённый металл» и «Молния»/);
  assert.match(captain.text,/Один раз за ход.*10 \(3к6\).*не дальше 5 футов.*дееспособный союзник/);
  assert.match(captain.text,/двуручным мечом.*9 \(2к6 \+ 2\) колющего/);
  assert.match(captain.text,/действием включает Лидерство на 1 минуту.*короткого или продолжительного.*видит не дальше 30 футов.*Существо может добавить к4 к этому броску.*слышит и понимает.*одна кость Лидерства.*Недееспособность капитана/);
  assert.match(pureblood.text,/Харизму, СЛ 12.*«Дружба с животными» по желанию, только на змей.*«Ядовитые брызги» и «Внушение» доступны по 3 раза в день каждое/);
  assert.match(pureblood.text,/две рукопашные атаки.*Короткий лук: \+3, 80\/320 футов.*7 \(2к6\) ядом/);
});

test('the three Malison types retain their own attacks and form limits', () => {
  const [form, ...types] = malison.text.split('\n\nТип ');
  assert.match(form,/превращается в среднюю змею.*Игровые параметры в обеих формах одинаковы\. Снаряжение не превращается вместе с проклинателем\. Смерть форму не меняет/);
  assert.match(form,/В истинной форме действует врождённая магия Харизмы, СЛ 13.*«Внушение» 3 раза в день\. Каждый проклинатель относится к одному из трёх типов/);
  assert.equal(types.length,3);
  assert.match(types[0],/^1 —.*истинной форме.*укус можно включить один раз/);
  assert.match(types[0],/Длинный лук в истинной форме.*6 \(1к8 \+ 2\) колющего и 7 \(2к6\) ядом\.$/);
  assert.match(types[1],/^2 —.*Мультиатака в истинной форме даёт два укуса/);
  assert.match(types[2],/^3 —.*Мультиатака в истинной форме.*сдавливание можно включить один раз/);
  assert.match(types[2],/Укус доступен только в форме змеи/);
  assert.match(types[2],/Сдавливание.*СЛ освобождения 13.*опутана, пока длится захват.*не может сдавливать другую цель/);
  assert.match(types[2],/Длинный лук в истинной форме.*6 \(1к8 \+ 2\) колющего\.$/);
  assert.ok(!malison.links.includes('srd51:2014:spell:poison-spray'));
});

test('all four cards install together, search in both languages and preserve earlier Hoard and DDEN1 records', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of [
    'srd51-ordinary-weapons.json','srd51-ability-rolls.json',
    'legacy-2014-dden1-encounters.json','legacy-2014-hotdq-supplement-humanoids.json',
  ]) writer.importEntries(read(file), { apply:true, withBundledLinks:true });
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
    const {entry,related} = lookup(reader,card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    linkCount+=related.length;
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'monster', source:card.source.title, challenge:card.monster.challenge,
      }));
      assert.deepEqual(result.entries,[card]);
    }
    for (const link of related.filter(({kind})=>kind==='spell')) {
      assert.ok(card.text.includes(lookup(reader,link.id).entry.name.ru));
    }
  }
  assert.equal(linkCount,22);
});
