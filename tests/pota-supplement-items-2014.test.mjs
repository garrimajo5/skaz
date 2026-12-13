import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-pota-supplement-items.json');
const cards = validateCatalog(pack);
const [sphere, elixir, armor, breath, invulnerability, longevity, rod] = cards;

test('Princes magic items keep their original categories, rarity and attunement', () => {
  const cases = [
    [sphere, 2, 'wondrous', 'uncommon', false],
    [elixir, 2, 'potion', 'rare', false],
    [armor, 3, 'armor', 'uncommon', false],
    [breath, 3, 'potion', 'uncommon', false],
    [invulnerability, 4, 'potion', 'rare', false],
    [longevity, 4, 'potion', 'very-rare', false],
    [rod, 4, 'rod', 'rare', true],
  ];
  assert.equal(cards.length, cases.length);
  assert.equal(new Set(cards.map(({id}) => id)).size, cases.length);
  for (const [card, page, type, rarity, attunement] of cases) {
    assert.equal(card.source.url, 'https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=' + page);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.item, { type, rarity, attunement });
  }
  assert.match(rod.source.version, /с\. 4–5$/);
});

test('the sphere, elixir and armor retain the conditional boundaries', () => {
  assert.match(sphere.text, /1 фунт.*60 футов.*«Света» или «Дневного света».*снова доступен на рассвете/);
  assert.match(sphere.text, /за действие.*до 5 футов.*пока его кто-нибудь не возьмёт/);
  assert.match(sphere.text, /дальше 60 футов.*кратчайшим путём.*60 футов или меньше.*не может двигаться.*гаснет/);
  assert.deepEqual(sphere.links, ['srd51:2014:spell:daylight', 'srd51:2014:spell:light']);
  assert.match(elixir.text, /всех болезней.*ослепления, глухоты, паралича и отравления/);
  assert.deepEqual(elixir.links.map(id => id.split(':').at(-1)), ['blinded', 'deafened', 'paralyzed', 'poisoned']);
  assert.match(armor.text, /лёгкий, средний или тяжёлый.*плавания равна скорости ходьбы.*начале твоего хода ты в этом доспехе, под водой.*0 хитов.*60 футов/);
});

test('the four potions and rod preserve dice, saves and durations without fabricated item charges', () => {
  assert.match(breath.text, /бонусным действием.*одной цели.*30 футов.*Ловкости против СЛ 13.*4к6 урона огнём.*половину/);
  assert.match(breath.text, /третьего такого выдоха или через 1 час/);
  assert.match(invulnerability.text, /сопротивление ко всему урону на 1 минуту/);
  assert.match(longevity.text, /1к6 \+ 6 лет.*13 лет/);
  assert.match(longevity.text, /каждом последующем.*10 процентных пунктов.*увеличивается на 1к6 \+ 6 лет.*остальных случаях зелье омолаживает/);
  assert.match(rod.text, /действие.*трёх щупалец.*существо, которое видишь не дальше 15 футов от себя.*отдельную рукопашную атаку.*\+9.*1к6 дробящего урона/);
  assert.match(rod.text, /все три щупальца попали в одну цель.*Телосложения против СЛ 15.*1 минуту.*скорость уменьшается вдвое.*Ловкости совершаются с помехой, реакции недоступны/);
  assert.match(rod.text, /действие или бонусное действие.*конце каждого своего хода.*повторить этот спасбросок.*при успехе/);
});

test('items are installed once and appear in reviewed search with item filters and working links', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version:writer.previewBundled().version });
  for (const file of ['srd51-attack-rules.json', 'srd51-damage-and-hits-rules.json', 'srd51-weapon-combat-rules.json', 'srd51-turn-rules.json', 'srd51-passive-and-group-checks.json']) {
    writer.importEntries(read(file), { apply:true, withBundledLinks:true });
  }
  const lookup = (reader, id) => reader.lookup(new URLSearchParams({ id }));
  const rows = db.prepare('SELECT id,entry_json FROM catalog_entries ORDER BY id');
  const before = rows.all();
  const ids = new Set(cards.map(({id}) => id));
  assert.equal(writer.importEntries(pack).added, 7);
  assert.deepEqual(rows.all(), before);
  assert.equal(writer.importEntries(pack, {apply:true}).added, 7);
  assert.equal(writer.importEntries(pack, {apply:true}).unchanged, 7);
  assert.deepEqual(rows.all().filter(({id}) => !ids.has(id)), before);
  const reader = createCatalog(db, { visible:isReviewedCatalogEntry });
  let linked = 0;
  for (const card of cards) {
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({id}) => id), card.links);
    linked += related.length;
    for (const q of Object.values(card.name)) {
      const result = reader.search(new URLSearchParams({
        q, kind:'item', source:card.source.title, rarity:card.item.rarity,
        itemType:card.item.type, attunement:String(card.item.attunement),
      }));
      assert.deepEqual(result.entries, [card]);
    }
  }
  assert.equal(linked, 15);
  assert.deepEqual(reader.search(new URLSearchParams({kind:'item', q:rod.name.en, attunement:'false'})).entries, []);
  assert.deepEqual(reader.search(new URLSearchParams({kind:'item', q:invulnerability.name.en, itemType:'armor'})).entries, []);
});
