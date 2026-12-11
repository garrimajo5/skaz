import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { classProgression } from '../server/class-progression.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-warlock-pact-boons.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:warlock-' + slug);
const text = slug => get(slug).text;
const query = values => new URLSearchParams(values);

test('SRD 5.1 Warlock references keep Pact Magic, Pact Boons and patron advancement distinct', () => {
 assert.equal(cards.length, 9);
 for (const id of ['srd51:2014:mechanic:pact-of-the-chain', get('pact-of-the-blade').id, get('pact-of-the-tome').id]) {
  assert.ok(get('pact-boon').links.includes(id));
 }
 for (const name of ['class', 'mystic-arcanum', 'eldritch-master']) {
  assert.ok(get(name).links.includes('legacy:2014:mechanic:warlock-pact-magic'));
 }
 assert.deepEqual([2,5,7,9,12,15,18].map(level => classProgression('warlock',level).progression.invocationsKnown), [2,3,4,5,6,7,8]);
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line))
  .map(line => line.split(' / ').map(Number));
 assert.deepEqual(rows, [
  [1,2,2,2,1,1,0], [2,2,2,3,2,1,2], [3,2,2,4,2,2,2], [4,2,3,5,2,2,2],
  [5,3,3,6,2,3,3], [6,3,3,7,2,3,3], [7,3,3,8,2,4,4], [8,3,3,9,2,4,4],
  [9,4,3,10,2,5,5], [10,4,4,10,2,5,5], [11,4,4,11,3,5,5], [12,4,4,11,3,5,6],
  [13,5,4,12,3,5,6], [14,5,4,12,3,5,6], [15,5,4,13,3,5,7], [16,5,4,13,3,5,7],
  [17,6,4,14,4,5,7], [18,6,4,14,4,5,8], [19,6,4,15,4,5,8], [20,6,4,15,4,5,8],
 ]);
 assert.ok(get('class').links.includes(get('level-progression').id));
 assert.match(text('level-progression'), /для одноклассового колдуна.*При мультиклассе его определяет общий уровень персонажа/);
 assert.ok(get('level-progression').links.includes('srd51:2014:mechanic:multiclassing'));
 assert.match(text('eldritch-invocations'), /3 на 5-м уровне, 4 на 7-м, 5 на 9-м, 6 на 12-м, 7 на 15-м и 8 на 18-м/);
 assert.match(text('eldritch-invocations'), /уровнем в требованиях имеется в виду уровень колдуна/);
 assert.match(text('mystic-arcanum'), /11-м уровне.+6-го круга.+13-м.+7-го круга.+15-м.+8-го.+17-м.+9-го/);
 assert.match(text('mystic-arcanum'), /один раз.*без траты ячейки.*после продолжительного отдыха/);
 assert.match(text('eldritch-master'), /1 минуту.*потраченные ячейки Магии договора.*после продолжительного отдыха/);
});

test('Warlock Blade and Tome references preserve the focus, ritual and recovery conditions', () => {
 assert.match(text('pact-of-the-blade'), /Действием.+в свободной руке/);
 assert.match(text('pact-of-the-blade'), /не менее 1 минуты находится дальше 5 футов/);
 assert.match(text('pact-of-the-blade'), /Артефакт или разумное оружие так связать нельзя/);
 assert.match(text('pact-of-the-blade'), /часовом ритуале над другим оружием или часовом ритуале разрыва/);
 assert.match(text('pact-of-the-tome'), /три заговора из любых классовых списков/);
 assert.match(text('pact-of-the-tome'), /Пока книга при тебе.*не занимают места/);
 assert.match(text('pact-of-the-tome'), /Церемония уничтожает прежнюю книгу/);
 assert.match(text('book-of-ancient-secrets'), /Договор гримуара.*два заклинания 1-го круга.*Держа книгу.*ритуалом/);
 assert.match(text('book-of-ancient-secrets'), /половины уровня колдуна с округлением вверх.*2 часа времени и 50 зм/);
});

test('Reviewed Warlock references open their related entries without changing a game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const supplied = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplements = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (supplied.has(id)) continue;
  const entry = supplements.get(id);
  assert.ok(entry, 'No reviewed dependency '+id);
  supplied.add(id);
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
   const matches = store.catalog.search(query({ kind: card.kind, q })).entries.filter(({ id }) => id === card.id);
   assert.deepEqual(matches, [card]);
  }
  const { entry, related } = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(entry, card);
  assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
 }
 assert.deepEqual(store.read(), before);
});
