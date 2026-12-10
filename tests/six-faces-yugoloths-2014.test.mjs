import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-six-faces-yugoloths');
const [hydroloth, oinoloth] = validateCatalog(pack);
const crown = 'phb:2014:spell:crown-of-madness';
const invisibility = 'srd51:2014:spell:invisibility';
const lookup = (catalog,id) => catalog.lookup(new URLSearchParams({id}));
const install = (catalog,apply) => catalog.importEntries(pack,{apply,withBundledLinks:true});

test('both 2018 Yugoloths install atomically and preserve ordinary linked spells', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  const reader = createCatalog(db,{visible:isReviewedCatalogEntry});
  const total = writer.coverage().total;
  assert.throws(()=>install(writer,true),{status:422,message:/crown-of-madness/});
  assert.equal(writer.coverage().total,total);
  assert.throws(()=>lookup(reader,oinoloth.id),{status:404});
  const licensed = read('phb-2014-spell-summaries-2-5');
  writer.importEntries({schemaVersion:1,entries:licensed.entries.filter(({id})=>id===crown)},{apply:true});
  const links = [...new Set([hydroloth,oinoloth].flatMap(card=>card.links))];
  const ordinary = new Map(links.map(id=>[id,lookup(reader,id)]));
  assert.equal(install(writer,false).added,2);
  assert.equal(install(writer,true).added,2);
  assert.equal(install(writer,true).unchanged,2);
  for(const entry of [hydroloth,oinoloth]){
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(lookup(reader,entry.id).related.map(({id})=>id),entry.links);
    for(const q of Object.values(entry.name)){
      const filters = new URLSearchParams({q,kind:'monster',monsterType:'fiend',challenge:entry.monster.challenge});
      assert.deepEqual(reader.search(filters).entries,[entry]);
    }
  }
  for(const [id,card] of ordinary)assert.deepEqual(lookup(reader,id),card);
  assert.equal(lookup(reader,invisibility).entry.spell.range.type,'touch');
});

test('the 2018 stat blocks keep memory, plague and healing rules distinct from the adventure', () => {
  assert.deepEqual(hydroloth.monster.speed,{walk:20,swim:40});
  assert.equal(hydroloth.monster.hitPoints,135);
  assert.match(hydroloth.text,/Уязвим к огню/);
  assert.match(hydroloth.text,/погружён в жидкость.*броски атаки с преимуществом/);
  assert.match(hydroloth.text,/Кража памяти \(1 раз в день\).*получает 4к6 психического урона и делает спасбросок Интеллекта СЛ 16/);
  assert.match(hydroloth.text,/иммунитет к краже памяти этого гидролота на 24 часа.*Интеллект и Харизма оба выше 5.*оба значения снижаются до 5.*После каждого продолжительного отдыха цель может повторить/);
  assert.match(oinoloth.text,/Хиты 126 \(12к10 \+ 60\)/);
  assert.match(oinoloth.text,/Вестник чумы \(восстановление на 5–6\).*в радиусе 30 футов вокруг себя на 24 часа.*вдвое меньше хитов.*Телосложения СЛ 16.*Три успешных спасброска/);
  assert.match(oinoloth.text,/Мультиатака\. Применяет Пронзающий взгляд и дважды атакует когтями/);
  assert.match(oinoloth.text,/в пределах 30 футов.*Мудрости СЛ 16.*очаровано и опутано до конца следующего хода/);
  assert.match(oinoloth.text,/согласного существа в пределах 5 футов.*все хиты.*глухоту.*уровень истощения.*7 \(2к6\).*Желание.*три наложения «Высшего восстановления» в течение одного часа/);
  for(const entry of [hydroloth,oinoloth])assert.doesNotMatch(entry.text,/пикселизир|Малика|Стикс/i);
});
