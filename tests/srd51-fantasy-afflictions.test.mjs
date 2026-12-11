import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-fantasy-afflictions.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('fantasy afflictions preserve in-game timing, saves, percentile tables and cures', () => {
 const cackle = get('cackle-fever').text;
 assert.match(cackle, /кроме гномов.*1к4 часа.*уровень истощения/);
 assert.match(cackle, /Сильный стресс.*Телосложения с начальной СЛ 13.*5 \(1к10\).*1 минуту.*в конце каждого своего хода/i);
 assert.match(cackle, /10 футов.*Телосложения СЛ 10.*24 часа/);
 assert.match(cackle, /текущей СЛ выздоровления, изначально 13.*на 1к6 СЛ выздоровления и СЛ против начала приступа.*СЛ 0 болезнь проходит.*Три провала/);
 const sewer = get('sewer-plague').text;
 assert.match(sewer, /Телосложения СЛ 11.*1к4 дня.*уровень истощения/);
 assert.match(sewer, /кости хитов восстанавливают половину.*Продолжительный отдых не восстанавливает хиты/);
 assert.match(sewer, /провале добавляется уровень истощения.*при успехе уровень снижается на один.*ниже 1, болезнь проходит/);
 const sight = get('sight-rot').text;
 assert.match(sight, /Телосложения СЛ 15.*Через день после заражения появляется штраф −1.*При −5 существо ослеплено/s);
 assert.match(sight, /наносят на глаза перед продолжительным отдыхом, предотвращает ухудшение.*Три дозы полностью снимают болезнь/);
 const overview = get('madness-overview').text;
 assert.match(overview, /спасброском Мудрости или Харизмы/);
 assert.match(overview, /вместо эффекта безумия.*«Связь с иным планом» или «Символ»/);
 assert.match(overview, /1к10 минут.*1к10 × 10 часов.*игровой изъян.*до снятия/);
 const shortTerm = get('short-term-madness').text;
 const longTerm = get('long-term-madness').text;
 const indefinite = get('indefinite-madness').text;
 for (const [table, expectedRows] of [[shortTerm,10],[longTerm,12],[indefinite,12]]) {
  const ranges = [...table.matchAll(/^(\d+)–(\d+)\./gm)].map(([,first,last]) => [Number(first),Number(last)]);
  assert.equal(ranges.length, expectedRows);
  let current = 1;
  for (const [first,last] of ranges) {
   assert.equal(first, current);
   assert.ok(last >= first);
   current = last + 1;
  }
  assert.equal(current, 101);
 }
 assert.match(shortTerm, /Любой полученный урон прекращает эффект/);
 assert.match(shortTerm, /непреодолимое желание съесть/);
 assert.match(indefinite, /игровой изъян до снятия/);
 assert.match(longTerm, /ослепление с вероятностью 25% или глухоту с вероятностью 75%/);
 assert.match(longTerm, /Мудрости СЛ 15.*«Смятения».*1 минуту/);
 assert.match(get('curing-madness').text, /«Умиротворение» может подавить.*«Малое восстановление» снимает кратковременный или длительный.*бессрочного.*«Высшее восстановление»/s);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=199","#page=199","#page=199","#page=199","#page=201","#page=202","#page=201","#page=201","#page=202"]);
});

test('pinned SRD fantasy affliction headings map to rules and all three tables', () => {
 const audit = read('srd51-fantasy-afflictions.coverage.json');
 assert.equal(audit.ruleset, '5e-2014');
 assert.equal(audit.sourceSha256, '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');
 assert.equal(audit.expectedSubsetCount, 9);
 assert.deepEqual(audit.entries.map(({ id, nameEn, pages }) => [id, nameEn, pages[0]]),
  cards.map(({ id, name, source }) => [id, name.en, Number(new URL(source.url).hash.slice(6))]));
 const catalog = new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()]
  .map(entry => [entry.id, entry]));
 const cited = new Set();
 const measured = audit.headingScopes.map(({ name, pages: [first, last], headings }) => {
  for (const { page, title, section, paths } of headings) {
   assert.ok(page >= first && page <= last && title);
   if (section) {
    assert.equal(paths, undefined);
    continue;
   }
   assert.ok(paths.length > 0, title);
   for (const id of paths) {
    assert.equal(catalog.get(id)?.kind, 'mechanic', id);
    cited.add(id);
   }
  }
  return [name, first, last, headings.filter(row => row.paths).length, headings.filter(row => row.section).length];
 });
 assert.deepEqual(measured, [['Diseases', 199, 200, 4, 1], ['Madness', 201, 202, 4, 0]]);
 const effects = audit.headingScopes[1].headings.find(({ title }) => title === 'Madness Effects');
 for (const slug of ['short-term-madness','long-term-madness','indefinite-madness']) {
  assert.ok(effects.paths.includes(get(slug).id), slug);
 }
 for (const { id } of cards) assert.ok(cited.has(id), id);
});

test('fantasy affliction references are readable with exact related spells without game mutation', t => {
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
