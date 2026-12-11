import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-monster-stat-basics.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('monster reading rules preserve hit dice, speeds, defenses, senses and XP', () => {
 const introduction = get('monster-stat-block');
 assert.match(introduction.text, /от Крошечного до Громадного/);
 assert.match(introduction.text, /«гуманоид \(орк\)».*тип или пометку/);
 assert.match(introduction.text, /Мастер может выбрать другое.*показатель опасности может измениться/s);
 const hp = get('monster-armor-class-and-hit-points').text;
 assert.match(hp, /доспех, щит и Ловкость.*природного доспеха/);
 assert.match(hp, /Крошечный — к4, Маленький — к6, Средний — к8, Большой — к10, Огромный — к12, Громадный — к20/);
 assert.match(hp, /за каждую кость.*2к8 \+ 2, в среднем 11 хитов/);
 const spellAndSkillDefenses = get('monster-saves-skills-and-defenses').text;
 assert.match(spellAndSkillDefenses, /Готовое число включает.*удвоенное мастерство.*обычный модификатор характеристики/);
 assert.match(spellAndSkillDefenses, /немагических атак.*заклинания, магического предмета или другого магического источника/);
 const speed = get('monster-movement-modes').text;
 assert.match(speed, /не может двигаться по земле обычным способом, эта скорость равна 0/);
 assert.match(speed, /сквозь сплошную скалу нужна особенность.*убирает дополнительный расход/s);
 assert.match(speed, /При гибели чудовище перестаёт парить/);
 assert.match(get('monster-senses').text, /одной и той же поверхностью или веществом.*Полёт и бестелесность исключают/);
 const telepathy = get('monster-languages-and-telepathy').text;
 assert.match(telepathy, /достаточно понимать хотя бы один язык.*Общий язык и зрительный контакт не требуются/);
 assert.match(telepathy, /При недееспособности текущий контакт прекращается.*отправлять и получать нельзя/s);
 const challenge = get('monster-challenge-and-experience').text;
 assert.match(challenge, /0 до 4, включая дробные значения, — \+2.*29–30 — \+9/);
 assert.match(challenge, /0 опыта без эффективных атак или 10/);
 const xpTable = new Map([...challenge.matchAll(/(\d+(?:\/\d+)?) → ([\d ]+)/g)]
  .map(([, rating, xp]) => [rating, Number(xp.replaceAll(' ',''))]));
 assert.equal(xpTable.size, 33);
 assert.equal(xpTable.get('30'), 155000);
 const creatures = new Map(bundledCatalog().bundle.entries.filter(({ kind }) => kind === 'monster')
  .map(entry => [entry.id, entry.monster]));
 for (const id of ['goblin','ankheg','air-elemental','aboleth']) {
  const { challenge: rating, xp } = creatures.get('srd51:2014:monster:'+id);
  assert.equal(xpTable.get(rating), xp);
 }
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=254","#page=255","#page=256","#page=256","#page=257","#page=257","#page=256"]);
});

test('monster reading rules link to reviewed stat blocks without changing the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 7);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 7);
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
