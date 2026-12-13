import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-second.json');
const cards = validateCatalog(pack);
const [grell, horror, mephit, weird] = cards;
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=';

test('four Princes creatures retain movement, defenses and exact fields from their pages', () => {
  const cases = [
    [grell, 18, 'medium', 'aberration', 12, 55, { walk:10, fly:30 }, [15,14,13,12,11,9], '3', 700],
    [horror, 20, 'large', 'monstrosity', 15, 75, { walk:30, climb:30 }, [18,10,15,6,12,7], '3', 700],
    [mephit, 26, 'small', 'elemental', 11, 27, { walk:20, fly:20, swim:20 }, [8,12,12,9,11,7], '1/4', 50],
    [weird, 36, 'large', 'elemental', 13, 58, { walk:0, swim:60 }, [17,16,13,11,10,10], '3', 700],
  ];
  assert.equal(cards.length, cases.length);
  for (const [card,page,size,type,armorClass,hitPoints,speed,abilityScores,challenge,xp] of cases) {
    assert.equal(card.source.url, source + page);
    assert.ok(card.source.version.includes('v1.0'));
    assert.equal(card.source.usage,'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size, type, armorClass, hitPoints, speed,
      abilities:Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i)=>[key,abilityScores[i]])),
      challenge, xp,
    });
  }
  assert.match(grell.text,/Может зависать при полёте.*слепое зрение 60 футов\. За пределами этого радиуса слеп/);
  assert.match(horror.text,/Слепое зрение 60 футов и тёмное зрение 10 футов/);
  assert.match(horror.text,/Слепое зрение зависит от слуха и недоступно при глухоте/);
});

test('the princes creatures keep size limits apart from their saving throws and durations', () => {
  assert.match(grell.text,/Телосложения СЛ 11.*отравлена на 1 минуту и парализована.*В конце каждого своего хода/);
  assert.match(grell.text,/попадает в захват, СЛ освобождения 15.*Среднего размера или меньше дополнительно опутана до конца захвата.*Пока грелл удерживает такую цель, она перемещается вместе с ним/);
  assert.match(grell.text,/с преимуществом против этой цели и не может атаковать щупальцами другую цель/);
  assert.match(mephit.text,/При смерти.*каждое существо Среднего размера или меньше не дальше 5 футов.*СЛ 11.*опутано до конца своего следующего хода/);
  assert.match(mephit.text,/Грязевое дыхание восстанавливается на 6.*одно существо не дальше 5 футов.*Среднего размера или меньше.*опутана на 1 минуту.*успех прекращает эффект/);
  assert.match(weird.text,/невидима при полном погружении в воду.*погибает, если покидает воду.*или если эта вода уничтожена/);
  assert.match(weird.text,/Попадание наносит 13 \(3к6 \+ 3\) дробящего\. Цель Среднего размера или меньше.*СЛ освобождения 13.*подтягивается на 5 футов.*цель опутана.*не может сдавливать другую цель/);
});

test('all four cards install as one addition and keep search and source links separate', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of [
    'srd51-ability-rolls.json','srd51-damage-and-hits-rules.json','legacy-2014-pota-supplement-first.json',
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
  }
  assert.equal(linkCount,16);
});
