import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-rise-dragon-masks.json');
const [common, black, blue, green, red, white] = validateCatalog(pack);
const variants = [black, blue, green, red, white];

test('the five attuned legendary masks have distinct damage types and share the November source', () => {
  const sources = read('rise-spell-supplements-2014.json').sources;
  const november = sources.find(source => source.release === 'November 5, 2014 (version 2)');
  assert.ok(november);
  assert.equal(new Set(variants.map(card => card.id)).size, 5);
  for (const [card, damage] of variants.map((card,index) => [card,['кислота','электричество','яд','огонь','холод'][index]])) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, november.url + '#page=4');
    assert.deepEqual(card.item, {type:'wondrous',rarity:'legendary',attunement:true});
    assert.ok(card.links.includes(common.id));
    assert.ok(card.text.includes('Вид урона маски — ' + damage + '.'));
    assert.match(card.text, /Пока ты носишь настроенную маску, действует её особое свойство/);
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.equal(common.source.url, november.url + '#page=4');
});

test('common mask conditions distinguish outside resistance and immunity, account for rest and separate the sight modes', () => {
  assert.match(common.text, /принимает форму лица и головы владельца.*настроен на одну из пяти масок и носишь её/);
  assert.match(common.text, /Маска даёт сопротивление.*уже есть сопротивление от другого источника, маска даёт иммунитет.*от другого источника уже есть иммунитет.*половины урона/);
  assert.match(common.text, /без доспеха.*бонус Харизмы к КД.*оружие дыхания восстанавливается после отдыха.*получает перезарядку на 6/);
  assert.match(common.text, /60 футов.*дальность увеличивается на 60 футов.*Раз в день.*слепое зрение на 30 футов на 5 минут/);
  assert.match(common.text, /Проверки Харизмы против драконов цвета твоей маски.*с преимуществом.*Раз в день можешь изменить проваленный спасбросок на успешный/);
});

test('each coloured mask preserves its individual trigger and timing', () => {
  for (const card of [black, green]) assert.match(card.text, /можешь дышать под водой/);
  assert.match(blue.text, /урон электричеством.*теряет возможность совершать реакции до начала своего следующего хода/);
  assert.match(red.text, /Существо или горючий предмет загорается.*1к6 урона огнём в начале каждого своего хода.*потратить действие на тушение/);
  assert.match(white.text, /текущих хитах не выше половины их максимума.*рукопашные атаки.*1к8 урона холодом/);
});

test('the attunement requirements, shared rules and their links survive independent discovery and safe repeat install', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of [
    'srd51-damage-and-hits-rules.json',
    'srd51-damage-healing.json',
    'srd51-monster-actions-and-lairs.json',
    'srd51-ability-rolls.json',
    'srd51-passive-and-group-checks.json',
    'srd51-weapon-combat-rules.json',
    'srd51-attack-rules.json',
  ]) writer.importEntries(read(file),{apply:true,withBundledLinks:true});
  const reader = createCatalog(db,{visible:isReviewedCatalogEntry});
  const rows = db.prepare('select id,entry_json from catalog_entries order by id');
  const before = rows.all();
  const ids = new Set([common, ...variants].map(card => card.id));
  assert.equal(writer.importEntries(pack).added,6);
  assert.deepEqual(rows.all(),before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,6);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,6);
  assert.deepEqual(rows.all().filter(({id})=>!ids.has(id)),before);
  for (const card of [common, ...variants]) {
    const {entry,related} = reader.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    for(const q of Object.values(card.name)){
      const filters = card.kind==='item' ? {itemType:'wondrous',rarity:'legendary',attunement:'true'} : {};
      const {entries} = reader.search(new URLSearchParams({q,kind:card.kind,source:card.source.title,...filters}));
      assert.deepEqual(entries,[card]);
    }
  }
  assert.equal([common,...variants].flatMap(card=>card.links).length,17);
});