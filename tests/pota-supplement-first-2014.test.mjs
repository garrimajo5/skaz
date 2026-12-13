import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-first.json');
const cards = validateCatalog(pack);
const [aarakocra, claw, kenku, piercer, mephit] = cards;
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const source = 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=';

test('five Princes Online Supplement creatures preserve statistics and their original 2015 page', () => {
  const cases = [
    [aarakocra, 6, 'medium', 'humanoid', 12, 13, { walk:20, fly:50 }, [10,14,10,11,12,11], '1/4', 50],
    [claw, 12, 'tiny', 'undead', 12, 2, { walk:20, climb:20 }, [13,14,11,5,10,4], '0', 10],
    [kenku, 21, 'medium', 'humanoid', 13, 13, { walk:30 }, [10,16,10,11,10,10], '1/4', 50],
    [piercer, 28, 'medium', 'monstrosity', 15, 22, { walk:5, climb:5 }, [10,13,16,1,7,3], '1/2', 100],
    [mephit, 32, 'small', 'elemental', 12, 22, { walk:30, fly:30 }, [6,14,12,10,10,11], '1/4', 50],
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
});

test('the five creatures retain the limits on movement, senses, falling and cloud effects', () => {
  assert.match(aarakocra.text,/летящий ааракокра пикирует прямо к цели не менее 30 футов.*рукопашной атакой оружием.*3 \(1к6\) урона/);
  assert.match(claw.text,/Слепое зрение 30 футов, за пределами этого радиуса рука слепа/);
  assert.match(claw.text,/невосприимчива ко всем эффектам, изгоняющим нежить/);
  assert.match(claw.text,/дробящего или рубящего урона по выбору руки/);
  assert.match(kenku.text,/Говорит только подражая услышанному/);
  assert.match(kenku.text,/преимуществом против существ, которых застал врасплох.*проверкой Мудрости \(Проницательность\) СЛ 14/);
  assert.match(piercer.text,/Неподвижный пронзатель на потолке неотличим от обычного сталактита/);
  assert.match(piercer.text,/строго под пронзателем.*за каждые 10 футов падения, максимум 21 \(6к6\).*При промахе пронзатель получает половину обычного урона/);
  assert.match(mephit.text,/После смерти.*сфере радиусом 5 футов с центром в пространстве мефита.*до рассеивания ветром или истечения 1 минуты/);
  assert.match(mephit.text,/Дыхание пеплом восстанавливается на 6.*15-футовом конусе.*спасбросок Ловкости СЛ 10.*до конца следующего хода мефита/);
});

test('the five creatures install together, search in both languages and preserve prior cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of [
    'srd51-ordinary-weapons.json','srd51-ability-rolls.json',
    'legacy-2014-dden1-encounters.json','legacy-2014-hotdq-supplement-last.json',
  ]) writer.importEntries(read(file), { apply:true, withBundledLinks:true });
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
  assert.equal(linkCount,12);
  const spell = lookup(reader,'srd51:2014:spell:dancing-lights').entry;
  assert.ok(mephit.text.includes(spell.name.ru));
});
