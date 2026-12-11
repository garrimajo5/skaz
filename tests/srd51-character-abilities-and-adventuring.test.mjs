import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-character-abilities-and-adventuring.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('ability and adventuring rules preserve score, hiding, object and downtime boundaries', () => {
 const modifiers = get('ability-scores-and-modifiers').text;
 for (const [score, expected] of [[1,'−5'],[9,'−1'],[20,'+5'],[30,'+10']]) {
  assert.ok(modifiers.includes(score+' → '+expected));
 }
 assert.match(modifiers, /10 и 11 → 0, 12 и 13 → \+1/);
 assert.match(modifiers, /−0,5 округляется до −1/);
 assert.match(modifiers, /18 — обычный верхний предел.*до 20.*до 30/);
 assert.match(get('strength-checks').text, /Сила \(Атлетика\).*лазании, прыжке или плавании/);
 const dexterity = get('dexterity-checks');
 assert.match(dexterity.text, /обычно прибавляют модификатор Ловкости.*фехтовальное.*Силу или Ловкость для обоих бросков.*дротика.*Инициатива.*проверка Ловкости/s);
 assert.ok(dexterity.links.includes('srd51:2014:mechanic:hide-action'));
 assert.ok(dexterity.links.includes('srd51:2014:item:dart'));
 assert.match(get('constitution-checks').text, /с первого уровня.*прибавь 3 хита.*максимум снижается на 7/s);
 for (const [slug, skills] of Object.entries({
  'intelligence-checks':['Магия','История','Анализ','Природа','Религия'],
  'wisdom-checks':['Уход за животными','Проницательность','Медицина','Внимательность','Выживание'],
  'charisma-checks':['Обман','Запугивание','Выступление','Убеждение'],
 })) {
  for (const skill of skills) assert.ok(get(slug).text.includes(skill));
 }
 assert.match(get('adventuring-time').text, /раунды по 6 секунд/);
 assert.match(get('adventuring-speed').text, /футов.*за один раунд.*минуты, часы или дни.*темпа путешествия/s);
 const objects = get('interacting-with-objects-in-the-environment').text;
 assert.match(objects, /иммунны к урону ядом и психической энергией/);
 assert.match(objects, /проваливают спасброски Силы и Ловкости.*иммунны к эффектам.*При 0 хитов объект ломается/);
 assert.match(get('downtime-activities').text, /хотя бы 8 часов.*дни могут идти с перерывами/);
 assert.match(get('downtime-crafting').text, /немагический.*до 5 зм.*половину общей рыночной цены.*300 рабочих дней.*100 дней.*750 зм/s);
 assert.match(get('practicing-a-profession').text, /скромный образ жизни без уплаты 1 зм.*комфортный образ жизни.*богатый образ жизни.*работает именно выступая/s);
 assert.match(get('recuperating').text, /трёх дней.*Телосложения со СЛ 15.*выбери один.*24 часа/s);
 assert.match(get('downtime-researching').text, /Мастер определяет, доступны ли сведения.*1 зм сверх обычных расходов/s);
 assert.match(get('downtime-training').text, /язык или получить владение.*наставника.*250 дней и стоит 1 зм в день/s);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=76","#page=79","#page=80","#page=81","#page=81","#page=82","#page=82","#page=84","#page=84","#page=87","#page=88","#page=88","#page=88","#page=88","#page=89","#page=89"]);
});

test('pinned SRD chapters map headings to existing reading paths without claiming wider coverage', () => {
 const audit = read('srd51-character-abilities-and-adventuring.coverage.json');
 assert.equal(audit.ruleset, '5e-2014');
 assert.equal(audit.sourceSha256, '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');
 assert.equal(audit.expectedSubsetCount, 16);
 assert.deepEqual(audit.entries.map(({ id, nameEn, pages }) => [id, nameEn, pages[0]]),
  cards.map(({ id, name, source }) => [id, name.en, Number(new URL(source.url).hash.slice(6))]));
 const published = new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()]
  .map(entry => [entry.id, entry]));
 const cited = new Set();
 const measured = audit.headingScopes.map(({ name, pages: [first, last], headings }) => {
  let sections = 0;
  let paths = 0;
  for (const { page, title, section, paths: ids } of headings) {
   assert.ok(page >= first && page <= last && title);
   if (section) {
    assert.equal(ids, undefined);
    sections++;
    continue;
   }
   assert.ok(ids.length > 0, title);
   for (const id of ids) {
    assert.equal(published.get(id)?.kind, 'mechanic', id);
    cited.add(id);
   }
   paths++;
  }
  return [name, first, last, paths, sections];
 });
 assert.deepEqual(measured, [
  ['Using Ability Scores', 76, 83, 40, 1],
  ['Adventuring', 84, 89, 28, 2],
 ]);
 const abilityHeadings = audit.headingScopes[0].headings;
 assert.deepEqual(abilityHeadings.find(({ title }) => title === 'Hiding').paths, [
  'srd51:2014:mechanic:hide-action',
  'srd51:2014:mechanic:passive-checks',
 ]);
 for (const { id } of cards) assert.ok(cited.has(id), id);
});

test('ability and adventuring references have bilingual search and readable linked rules without game mutation', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 16);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 16);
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
