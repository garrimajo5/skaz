import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-monster-actions-and-lairs.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('monster features preserve timing, grappling, resource recovery and lair boundaries', () => {
 const innate = get('monster-innate-spellcasting').text;
 assert.match(innate, /1-го круга и выше обычно накладывается на самом низком.*показатель опасности, если уровень не указан/s);
 assert.match(innate, /псионика.*«Использованию заклинаний» и к врождённому.*сама по себе не вводит правил.*обычно не требуют компонентов/s);
 const slots = get('monster-spellcasting').text;
 assert.match(slots, /Уровень заклинателя используется и для заговоров/);
 assert.match(slots, /на более высоком круге, если есть подходящая ячейка.*другим того же круга из списка того же класса/s);
 const actions = get('monster-actions').text;
 assert.match(actions, /действие из статблока или доступное всем существам/);
 assert.match(actions, /«Одно существо».*«одна цель» может допускать объект/);
 assert.match(actions, /средний урон или бросить кубики.*эффект при промахе/);
 assert.match(get('monster-multiattack').text, /Для провоцированной атаки мультиатака не применяется.*одну рукопашную атаку/);
 assert.match(get('monster-equipment-and-ammunition').text, /метательного оружия.*2к4.*2к10.*Материальные компоненты/s);
 const recharge = get('monster-limited-usage').text;
 assert.match(recharge, /X\/день.*после продолжительного отдыха/);
 assert.match(recharge, /в начале каждого следующего хода.*к6.*5 и 6.*после короткого или продолжительного отдыха/);
 const grab = get('monster-grapple-on-hit').text;
 assert.match(grab, /попадании захватывает.*дополнительная проверка от чудовища обычно не нужна/);
 assert.match(grab, /потратить действие.*Силы \(Атлетика\) или Ловкости \(Акробатика\).*10 \+ модификатор Силы \(Атлетика\)/s);
 const legendary = get('monster-legendary-actions').text;
 assert.match(legendary, /один вариант за раз, только в конце хода другого существа.*в начале хода самого чудовища/);
 assert.match(legendary, /недееспособности.*после завершения своего первого хода.*не получает.*региональные эффекты/s);
 const lair = get('monster-lair-and-regional-effects').text;
 assert.match(lair, /отметке инициативы 20.*Участники с инициативой 20 ходят раньше действия логова.*не зависит от того, когда ходит само чудовище/);
 assert.match(lair, /недееспособности.*после первого своего хода.*прекращаются сразу или постепенно исчезают/s);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=258","#page=258","#page=259","#page=259","#page=259","#page=259","#page=259","#page=260","#page=260"]);
});

test('pinned SRD monster chapter headings have reading paths in the reviewed catalogue', () => {
 const audit = read('srd51-monster-actions-and-lairs.coverage.json');
 assert.equal(audit.ruleset, '5e-2014');
 assert.equal(audit.sourceSha256, '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');
 assert.equal(audit.expectedSubsetCount, 9);
 assert.deepEqual(audit.entries.map(({ id, nameEn, pages }) => [id, nameEn, pages[0]]),
  cards.map(({ id, name, source }) => [id, name.en, Number(new URL(source.url).hash.slice(6))]));
 const [{ name, pages, headings }] = audit.headingScopes;
 assert.deepEqual([name, pages], ['Monsters', [254, 260]]);
 assert.deepEqual([254, 255, 256, 257, 258, 259, 260].map(page => headings.filter(row => row.page === page).length),
  [4, 4, 8, 9, 5, 9, 5]);
 assert.equal(new Set(headings.map(({ page, title }) => page+':'+title)).size, 44);
 const catalog = new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()]
  .map(entry => [entry.id, entry]));
 const cited = new Set();
 for (const { page, title, paths } of headings) {
  assert.ok(page >= 254 && page <= 260 && title);
  assert.ok(paths.length > 0, title);
  for (const id of paths) {
   assert.equal(catalog.get(id)?.kind, 'mechanic', id);
   cited.add(id);
  }
 }
 for (const { id } of cards) assert.ok(cited.has(id), id);
 assert.deepEqual(headings.find(({ title }) => title === 'Legendary Actions').paths,
  ['srd51:2014:mechanic:monster-legendary-actions']);
});

test('monster feature references are searchable with exact related stat blocks and no game mutation', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const installed = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplemental = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (installed.has(id)) continue;
  const entry = supplemental.get(id);
  assert.ok(entry, 'No reviewed dependency '+id);
  installed.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 9);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 9);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: 'mechanic', q })).entries
    .filter(({ name }) => name.ru === card.name.ru || name.en === card.name.en);
   assert.deepEqual(matches, [card]);
  }
  const lookup = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(lookup.entry, card);
  assert.deepEqual(lookup.related.map(({ id }) => id).sort(), card.links);
  for (const { id } of lookup.related) {
   assert.ok(isReviewedCatalogEntry(store.catalog.lookup(query({ id })).entry), id);
  }
 }
 assert.deepEqual(store.read(), before);
});
