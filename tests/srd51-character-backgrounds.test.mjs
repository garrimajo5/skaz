import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-character-backgrounds.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('SRD 5.1 character origins preserve alignment, inspiration and background distinctions', () => {
 assert.equal(cards.length, 7);
 const text = slug => get(slug).text;
 assert.deepEqual(text('alignment').match(/\((LG|NG|CG|LN|N|CN|LE|NE|CE)\)/g), ['(LG)', '(NG)', '(CG)', '(LN)', '(N)', '(CN)', '(LE)', '(NE)', '(CE)']);
 assert.match(text('alignment'), /Без мировоззрения.+отличается от нейтрального/);
 assert.match(text('character-languages'), /Глубинная речь.*письменность в таблице не указана/);
 const lists = text('character-languages').split(/\n(?:Стандартные|Экзотические) языки · типичные носители · письменность\n/).slice(1);
 assert.deepEqual(lists.map(list => (list.match(/^• /gm) ?? []).length), [8, 8]);
 assert.match(text('character-languages'), /Подземный общий · торговцы Подземья · эльфийская/);
 assert.match(text('character-languages'), /диалектах одного языка понимают друг друга/);
 assert.match(text('inspiration'), /либо есть Вдохновение, либо его нет/);
 assert.match(text('inspiration'), /бросок атаки, спасбросок или проверку характеристики.*преимущество/);
 assert.match(text('inspiration'), /другому персонажу.*у него появляется/);
 assert.match(text('backgrounds'), /навык вместо навыка или инструмент вместо инструмента/);
 assert.match(text('customizing-a-background'), /суммарно два владения инструментами или языка/);
 assert.match(text('customizing-a-background'), /деньги, не бери также предложенный комплект класса/);
 assert.match(text('acolyte-background'), /Проницательность и Религия.+два на выбор.+15 зм/);
 assert.match(text('acolyte-background'), /скромную жизнь самому послушнику/);
 assert.match(text('acolyte-background'), /Единоверцы уважают послушника.*проводить религиозные обряды своего божества/);
 assert.match(text('acolyte-roleplay-tables'), /так долго жил при храме/);
 assert.match(text('acolyte-background'), /материальные компоненты заклинаний/);
 const suggestions = text('acolyte-roleplay-tables').split(/\n(?:Черты характера|Идеалы|Привязанности|Слабости) · к[68]\n/).slice(1);
 assert.deepEqual(suggestions.map(section => [...section.matchAll(/^(\d+)\. /gm)].map(([,number]) => Number(number))),
  [[1,2,3,4,5,6,7,8], [1,2,3,4,5,6], [1,2,3,4,5,6], [1,2,3,4,5,6]]);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=58","#page=59","#page=59","#page=60","#page=60","#page=60","#page=61"]);
});

test('Reviewed SRD 5.1 character origins resolve in the catalog without writing a character', t => {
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
