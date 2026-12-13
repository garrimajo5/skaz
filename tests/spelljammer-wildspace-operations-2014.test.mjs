import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-wildspace-operations.json');
const cards = validateCatalog(packageFile);
const get = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const search = (catalog, kind, q) => catalog.search(new URLSearchParams({ kind, q }));
const prefix = 'legacy:2014:mechanic:spelljammer-';
const routes = new Map([
  ['srd51:2014:item:fishing-tackle', prefix + 'astral-fishing'],
  ['srd51:2014:spell:mending', prefix + 'ship-repairs'],
  [prefix + 'helm-and-pilots', prefix + 'shipboard-weapons']
]);

test('Wildspace operations distinguish the preview, the basic spell and the ship equipment list', () => {
  const [fishing, repairs, weapons] = cards;
  const publisher = 'https://www.dndbeyond.com/posts/1285-building-your-character-to-survive-spelljammer';
  assert.ok(cards.every(card => card.source.url === publisher && isReviewedCatalogEntry(card)));
  assert.match(fishing.text, /Мудрости \(Выживание\).*мастер может назначить другую проверку/);
  assert.match(fishing.text, /Сложность проверки, время попытки и результат улова/);
  assert.match(repairs.text, /Починка» накладывается за минуту касанием.*не больше 1 фута.*Утраченная магия не возвращается/);
  assert.match(repairs.text, /восстановление хитов корабля регулируются отдельным правилом/);
  assert.match(repairs.text, /серьёзном повреждении и нехватке времени одного заговора может не хватить/);
  assert.match(weapons.text, /Некоторым орудиям требуется несколько действий.*характеристики определяются правилами конкретного орудия/);
  assert.match(weapons.text, /Всплеск действий» даёт воину ещё одно действие в его ход/);
  assert.match(weapons.text, /баллиста, тупой таран и два мангонеля/);
  const ships = read('spelljammer-source-units-2014.json').additionalSections.vessels.entries;
  assert.deepEqual(ships.find(row => row.heading === 'Hammerhead Ship').listing.components, [
    { kind: 'ballista', count: 1 }, { kind: 'blunt-ram', count: 1 }, { kind: 'mangonel', count: 2 }
  ]);
});

test('three cards add only verified routes without rewriting existing records or exposing changed personal text', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const spells = [
    read('legacy-2014-second-circle-summaries.json').entries[0],
    read('legacy-2014-fifth-circle-summaries.json').entries[0]
  ];
  catalog.importEntries({ schemaVersion: 1, entries: spells }, { apply: true });
  for (const file of [
    'srd51-ordinary-adventuring-gear.json',
    'legacy-2014-spelljammer-action-speed-errata.json',
    'legacy-2014-spelljammer-wildspace.json',
    'legacy-2014-planar-and-astral-travel.json',
    'srd51-character-abilities-and-adventuring.json',
    'srd51-traps-and-objects.json',
    'srd51-fighter-class-and-champion.json',
    'srd51-turn-rules.json'
  ]) catalog.importEntries(read(file), { apply: true, withBundledLinks: true });

  const previous = [...routes.keys()].map(id => get(catalog, id));
  const select = db.prepare('SELECT id, entry_json FROM catalog_entries ORDER BY id');
  const before = select.all();
  for (const { entry } of previous) assert.equal(search(catalog, entry.kind, entry.name.en).relatedHints, undefined);
  assert.equal(catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 3);
  assert.equal(catalog.importEntries(packageFile, { apply: true }).unchanged, 3);
  const cardsById = new Map(cards.map(card => [card.id, card]));
  assert.deepEqual(select.all().filter(row => !cardsById.has(row.id)), before);
  for (const card of cards) {
    assert.deepEqual(get(catalog, card.id).entry, card);
    assert.deepEqual(get(catalog, card.id).related.map(({ id }) => id), card.links);
    for (const q of Object.values(card.name)) assert.ok(search(catalog, card.kind, q).entries.some(row => row.id === card.id));
  }
  const goodberry = get(catalog, 'srd51:2014:spell:goodberry').entry;
  assert.ok(cards[0].links.includes(goodberry.id));
  assert.ok(cards[0].text.includes('«' + goodberry.name.ru + '»'));
  const hidden = createCatalog(db, { visible: ({ id }) => !cardsById.has(id) });
  const replace = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  const write = entry => replace.run(JSON.stringify(entry), entry.id);
  for (const { entry, related } of previous) {
    const target = cardsById.get(routes.get(entry.id));
    const findHint = reader => search(reader, entry.kind, entry.name.en).relatedHints;
    assert.deepEqual(get(catalog, entry.id).related.map(row => row.id), [...related.map(row => row.id), target.id]);
    assert.deepEqual(findHint(catalog), [entry.id]);
    assert.deepEqual(get(hidden, entry.id).related, related);
    assert.equal(findHint(hidden), undefined);
    write({ ...target, text: 'Изменённая личная справка с прежним ID.' });
    assert.equal(findHint(catalog), undefined);
    assert.deepEqual(get(catalog, entry.id).related, related);
    write(target);
    write({ ...entry, text: 'Изменённая личная запись с прежним ID.' });
    assert.equal(findHint(catalog), undefined);
    assert.deepEqual(get(catalog, entry.id).related, related);
    write(entry);
  }
  assert.deepEqual(select.all().filter(row => !cardsById.has(row.id)), before);
});
