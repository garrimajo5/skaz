import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-spelljammer-compendium-low.json');
const inventory = read('spelljammer-compendium-unit-evidence-2014.json');
const [horror, gadabout, lancer] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('Spelljammer base-book units remain separate from the selected reviewed cards and the overall catalog', () => {
  assert.equal(inventory.publisherPdf.pages, 14);
  assert.equal(inventory.units.length, 10);
  assert.equal(new Set(inventory.units.map(({ publisherId }) => publisherId)).size, 10);
  assert.equal(inventory.publication.publisherText, 'reference-only');
  assert.equal(inventory.publication.libraryComplete, false);
  for (const card of [horror, gadabout, lancer]) {
    const unit = inventory.units.find(({ name }) => name === card.name.en);
    assert.ok(unit);
    assert.equal(card.source.url, unit.url);
    assert.equal(card.monster.challenge, unit.challenge);
    assert.ok(card.source.version.includes('с. ' + unit.pages[0]));
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.deepEqual(horror.monster, {size:'small',type:'construct',armorClass:18,hitPoints:60,speed:{walk:30,climb:30},abilities:{str:14,dex:14,con:18,int:13,wis:14,cha:10},challenge:'2',xp:450});
  assert.deepEqual(gadabout.monster, {size:'medium',type:'plant',armorClass:11,hitPoints:11,speed:{walk:10,fly:60},abilities:{str:12,dex:10,con:14,int:1,wis:6,cha:1},challenge:'1/8',xp:25});
  assert.deepEqual(lancer.monster, {size:'large',type:'celestial',armorClass:15,hitPoints:60,speed:{walk:0,fly:50},abilities:{str:18,dex:15,con:15,int:10,wis:13,cha:8},challenge:'2',xp:450});
  assert.match(horror.text, /«Рассеивание магии».*спасбросок Телосложения.*бессознательность на минуту или до получения любого урона/);
  assert.match(horror.text, /мгновенно и прекращает настройку другого существа на этот руль.*Бонусное действие отсоединяет/);
  assert.match(gadabout.text, /11 \(2к8 \+ 2\), Телосложение 14/);
  assert.match(gadabout.text, /в вакууме при наличии хотя бы 1 хита может создать.*ещё одного существа/i);
  assert.match(gadabout.text, /согласной Маленькой или Средней цели.*СЛ высвобождения 0.*реакцией/);
  assert.match(lancer.text, /Сопротивляется урону излучением/);
  assert.match(lancer.text, /Трижды в день.*действием магически.*одного выбранного всадника.*любой его всадник.*прекращении концентрации.*как при поддержании заклинания/);
});

test('the three creature cards combine language search, challenge, movement and internal relations', t => {
  const { writer, reader } = fixture(t);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 3);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 3);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 3);
  assert.equal(writer.coverage().total, total + 3);
  for (const [card, movement] of [[horror, 'climb'], [gadabout, 'fly'], [lancer, 'fly']]) {
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', monsterType: card.monster.type, challenge: card.monster.challenge, movement });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('movement', 'swim');
      assert.deepEqual(reader.search(params).entries, []);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
  assert.deepEqual(reader.search(new URLSearchParams({q:lancer.name.en,kind:'monster',movement:'walk'})).entries, []);
});

test('a same-ID personal creature blocks installation without replacing any creature', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...gadabout, text: 'Тестовое правило ведущего для этого существа.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, gadabout.id).entry, personal);
  assert.throws(() => lookup(reader, gadabout.id), { status: 404 });
  assert.throws(() => lookup(reader, horror.id), { status: 404 });
  assert.throws(() => lookup(reader, lancer.id), { status: 404 });
});
