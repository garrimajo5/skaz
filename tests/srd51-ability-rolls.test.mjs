import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ability-rolls.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('ability roll references preserve advantage cancellation, proficiency use and skill variants', () => {
 const advantage = get('advantage-and-disadvantage');
 assert.match(advantage.text, /два к20 и используй больший результат.*два к20 и используй меньший/);
 assert.match(advantage.text, /хотя бы один источник преимущества и хотя бы один источник помехи.*Бросают один к20/);
 assert.match(advantage.text, /выбираешь один из двух кубиков для переброса/);
 assert.match(advantage.text, /если преимущество или помеху даёт.*Вдохновение также может дать преимущество/);

 const bonus = get('proficiency-bonus');
 assert.match(bonus.text, /прибавляют не более одного раза/);
 assert.match(bonus.text, /умножает или делит.*только один раз/);
 assert.match(bonus.text, /обычно не применяется, оставляет нулевую прибавку/);

 const checks = get('ability-checks');
 assert.match(checks.text, /Итог не меньше СЛ означает успех/);
 assert.match(checks.text, /5 — очень легко, 10 — легко, 15 — средне, 20 — трудно, 25 — очень трудно, 30 — почти невозможно/);
 assert.match(checks.text, /отсутствие продвижения или продвижение с осложнением/);

 const skills = get('skills-and-abilities');
 assert.match(skills.text, /Без владения можно сделать обычную проверку характеристики/);
 assert.match(skills.text, /У Телосложения нет навыков в обычном перечне/);
 assert.match(skills.text, /Телосложение \(Атлетика\).*Силу \(Запугивание\)/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=76","#page=77","#page=77","#page=78"]);
});

test('ability roll references use existing checks and related situational examples without mutation', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 const contest = read('srd51-contests-and-hit-points.json').entries
  .find(({ id }) => id === 'srd51:2014:mechanic:contests');
 store.catalog.importEntries({ schemaVersion: 1, entries: [contest] }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 4);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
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
