import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const first = read('legacy-2014-spelljammer-compendium-low.json');
const remaining = read('legacy-2014-spelljammer-compendium-remaining.json');
const pack = { schemaVersion: 1, entries: [...first.entries, ...remaining.entries] };
const cards = validateCatalog(pack);
const inventory = read('spelljammer-compendium-unit-evidence-2014.json');
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const byName = name => cards.find(card => card.name.en === name);

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const spellPack = read('phb-2014-spell-summaries-2-5.json');
  const hunger = spellPack.entries.find(({ id }) => id === 'phb:2014:spell:hunger-of-hadar');
  writer.importEntries({ schemaVersion: 1, entries: [hunger] }, { apply: true });
  return { writer, reader };
}

test('the ten Spelljammer entries match the publisher inventory and preserve encounter conditions', () => {
  assert.equal(cards.length, 10);
  assert.deepEqual(new Set(cards.map(({ source }) => source.url)), new Set(inventory.units.map(({ url }) => url)));
  for (const card of cards) {
    const unit = inventory.units.find(({ name }) => name === card.name.en);
    assert.ok(unit, card.id);
    assert.equal(card.source.url, unit.url);
    assert.equal(card.monster.challenge, unit.challenge);
    assert.ok(card.source.version.includes('с. ' + unit.pages.join('–')), card.id);
    assert.ok(isReviewedCatalogEntry(card), card.id);
  }

  const balloon = byName('Goon Balloon');
  assert.deepEqual(balloon.monster.speed, { walk: 20, climb: 20 });
  assert.match(balloon.text, /При падении до 0 хитов лопается.*СЛ 12.*отравление на минуту/);
  assert.match(balloon.text, /Бонусным действием.*до 20 футов без провоцированной атаки/);

  const tree = byName('Yggdrasti');
  assert.match(tree.text, /1к4 \+ 2 отдельных полости.*укрытие на три четверти/);
  assert.match(tree.text, /распределяет поровну между схваченными.*возвращает одно применение разряда/);

  const spider = byName('Asteroid Spider');
  assert.deepEqual(spider.monster.abilities, { str: 26, dex: 10, con: 18, int: 17, wis: 13, cha: 12 });
  assert.equal(spider.monster.hitPoints, 348);
  assert.match(spider.text, /до шести существ.*КД 12, 20 хитов/);
  assert.match(spider.text, /Урон не разрушает эту сеть.*«Рассеивание магии» со СЛ 18/);

  const lich = byName('Eldritch Lich');
  assert.match(lich.text, /2к4 дня.*1к4 миль.*«Магического круга».*отиджа/);
  assert.match(lich.text, /На третьем провале.*ротовика.*действует по инициативе цели/);

  const fractine = byName('Fractine');
  assert.equal(fractine.monster.size, 'large');
  assert.match(fractine.text, /Пленник может быть только один.*При 0 хитов, гибели или разделении освобождение происходит сразу/);
  assert.match(fractine.text, /Реакция Большого фрактина.*хотя бы 10 хитов.*два Средних фрактина.*с округлением вниз/);

  const beast = byName('Nightmare Beast');
  assert.match(beast.text, /перезарядка на 5–6.*СЛ 18.*10к6 \+ 40.*0 хитов.*пепел и снаряжение/);
  assert.match(beast.text, /Три легендарных действия.*В конце чужого хода.*Натиск стоит 2.*Магический вой стоит 2/);

  const parasite = byName('Puppeteer Parasite');
  assert.match(parasite.text, /повторять эту атаку не может.*5 футов перемещения.*проверке Силы СЛ 14/);
  assert.match(parasite.text, /не конструкт и не нежить.*по фактически полученному целью урону/);
  assert.match(parasite.text, /бонусным действием.*«Внушение» без компонентов.*СЛ спасброска 13/);
});

test('both releases are searchable together and link to playable cards in the same catalog', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 10);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 10);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 10);
  assert.equal(writer.coverage().total, total + 10);
  for (const card of cards) {
    const movement = card.monster.speed.fly ? 'fly' : 'climb';
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({
        q, kind: 'monster', monsterType: card.monster.type, challenge: card.monster.challenge, movement,
      });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('movement', 'swim');
      assert.deepEqual(reader.search(params).entries, []);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort(), card.id);
  }
  assert.equal(reader.search(new URLSearchParams({ q: 'Fractine', kind: 'monster' })).total, 1);
});

test('a late conflict blocks all ten inserts and keeps the existing personal card', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...byName('Puppeteer Parasite'), text: 'Тестовое правило ведущего для этого существа.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  const total = writer.coverage().total;
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.equal(writer.coverage().total, total);
  assert.deepEqual(lookup(writer, personal.id).entry, personal);
  for (const { id } of cards) {
    assert.throws(() => lookup(reader, id), { status: 404 });
  }
});
