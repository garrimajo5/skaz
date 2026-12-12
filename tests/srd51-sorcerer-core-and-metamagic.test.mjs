import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { metamagicDescription } from '../server/class-metamagic.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-sorcerer-core-and-metamagic.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:sorcerer-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Sorcerer reference separates class level, shared slots and flexible casting', () => {
 assert.equal(cards.length, 15);
 const rendered = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line))
  .map(line => line.split(' / ').map(Number));
 const source = `1/2/0/4/2/2/0/0/0/0/0/0/0/0
2/2/2/4/3/3/0/0/0/0/0/0/0/0
3/2/3/4/4/4/2/0/0/0/0/0/0/0
4/2/4/5/5/4/3/0/0/0/0/0/0/0
5/3/5/5/6/4/3/2/0/0/0/0/0/0
6/3/6/5/7/4/3/3/0/0/0/0/0/0
7/3/7/5/8/4/3/3/1/0/0/0/0/0
8/3/8/5/9/4/3/3/2/0/0/0/0/0
9/4/9/5/10/4/3/3/3/1/0/0/0/0
10/4/10/6/11/4/3/3/3/2/0/0/0/0
11/4/11/6/12/4/3/3/3/2/1/0/0/0
12/4/12/6/12/4/3/3/3/2/1/0/0/0
13/5/13/6/13/4/3/3/3/2/1/1/0/0
14/5/14/6/13/4/3/3/3/2/1/1/0/0
15/5/15/6/14/4/3/3/3/2/1/1/1/0
16/5/16/6/14/4/3/3/3/2/1/1/1/0
17/6/17/6/15/4/3/3/3/2/1/1/1/1
18/6/18/6/15/4/3/3/3/3/1/1/1/1
19/6/19/6/15/4/3/3/3/3/2/1/1/1
20/6/20/6/15/4/3/3/3/3/2/2/1/1`.split('\n').map(line => line.split('/').map(Number));
 assert.deepEqual(rendered, source);
 assert.match(text('level-progression'), /для одноклассового чародея.*При мультиклассе его определяет общий уровень персонажа/);
 assert.match(text('font-of-magic'), /две единицы.*не может превышать этот максимум.*продолжительного отдыха/s);
 assert.match(text('flexible-casting'), /2, 3, 5, 6 и 7 единиц.*выше 5-го круга.*исчезают при завершении продолжительного отдыха/);
 assert.match(text('flexible-casting'), /потратить одну ячейку.*равное её кругу.*максимум единиц/);
 assert.match(text('restoration'), /короткого отдыха.*четырёх потраченных единиц/);
});

test('all eight SRD 5.1 Metamagic references retain the checked triggers and costs', () => {
 const hub = get('metamagic');
 for (const id of ['careful','distant','empowered','extended','heightened','quickened','subtle','twinned']) {
  const card = get('metamagic-' + id);
  const choice = metamagicDescription(id + '-spell');
  assert.equal(card.name.ru, choice.name);
  assert.equal(new URL(card.source.url).hash, '#page=' + choice.sourcePage);
  assert.ok(hub.links.includes(card.id));
  assert.ok(card.links.includes(hub.id));
 }
 assert.match(text('metamagic-careful'), /1 единицу.*других существ|других существ.*1 единицу/);
 assert.match(text('metamagic-careful'), /автоматически преуспевают/);
 assert.match(text('metamagic-distant'), /5 футов.*удвоить.*Касание.*30 футов/);
 assert.match(text('metamagic-empowered'), /перебросить.*Используй новые результаты.*даже после другого варианта/);
 assert.match(text('metamagic-extended'), /1 минуты.*удвоить.*24 часа/);
 assert.match(text('metamagic-heightened'), /3 единицы.*одна выбранная|3 единицы.*Одна выбранная/);
 assert.match(text('metamagic-heightened'), /первый спасбросок.*помехой/);
 assert.match(text('metamagic-quickened'), /1 действие.*2 единицы.*1 бонусное действие/);
 assert.match(text('metamagic-subtle'), /без вербальных и соматических.*материальным компонентам сохраняются/);
 assert.match(text('metamagic-twinned'), /круге.*одно существо.*На себя.*второе существо.*кругу заклинания, для заговора — 1/);
});

test('Reviewed Sorcerer core and Metamagic open their related entries without changing a game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 15);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 15);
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
