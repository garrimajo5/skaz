import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-fighter-class-and-champion.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:fighter-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('Fighter reference preserves 20 levels and the source boundaries of attacks and rerolls', () => {
 const fighter=read('srd51-class-progression.json').classes.find(({ slug })=>slug==='fighter');
 const rows=text('level-progression').split('\n').filter(line=>/^\d+ \/ /.test(line));
 assert.equal(rows.length,20);
 assert.deepEqual(rows.map(row=>row.split(' / ').slice(0,2)),fighter.levels.map(({level,proficiency})=>[String(level),'+'+proficiency]));
 assert.match(rows[4],/Дополнительная атака \(атак: 2\)/);
 assert.match(rows[10],/Дополнительная атака \(атак: 3\)/);
 assert.match(rows[19],/Дополнительная атака \(атак: 4\)/);
 assert.match(text('class'),/все доспехи, щиты, простое и воинское оружие.*Спасброски Силы и Телосложения/);
 assert.match(text('second-wind'),/на своём ходу.*бонусным действием.*1к10 \+ уровень воина.*короткий или продолжительный отдых/i);
 assert.match(text('action-surge'),/дополнительное действие на своём ходу.*С 17-го уровня.*два применения.*только одно за один ход/);
 assert.match(text('extra-attack'),/действие «Атака» на своём ходу.*дважды.*11-го.*трижды.*20-го.*четырежды/);
 assert.match(text('indomitable'),/проваленный спасбросок.*Новый результат обязателен.*продолжительного отдыха, два с 13-го уровня и три с 17-го/);
});

test('each of the six styles and five Champion features retains its eligibility', () => {
 const style=text('fighting-style');
 assert.match(style,/Один и тот же вариант можно выбрать только один раз/);
 assert.match(style,/Стрельба: \+2 к броскам атаки дальнобойным оружием/);
 assert.match(style,/Оборона: \+1 к КД, пока носишь доспех/);
 assert.match(style,/Дуэлянт:.*в одной руке, если не держишь другого оружия/);
 assert.match(style,/двумя руками.*1 или 2.*новый результат.*«двуручное» или «универсальное»/);
 assert.match(style,/видимое тобой существо атакует другую цель в пределах 5 футов.*реакцией.*щит/);
 assert.match(style,/Сражение двумя оружиями:.*модификатор характеристики к урону второй атаки/);
 const champion=read('srd51-subclass-reference.json').subclasses.find(({id})=>id==='fighter-champion');
 const ids=['improved-critical','remarkable-athlete','additional-fighting-style','superior-critical','survivor'];
 for(const [index,id] of ids.entries()){
  const card=get(id);
  assert.equal(card.name.ru,champion.features[index].name);
  assert.ok(get('champion').links.includes(card.id));
  assert.ok(card.links.includes(get('champion').id));
 }
 assert.match(text('improved-critical'),/атаки оружием.*19 или 20/);
 assert.match(text('remarkable-athlete'),/половину бонуса мастерства с округлением вверх.*Силы, Ловкости или Телосложения.*ещё не учтён.*прыжке в длину с разбега.*модификатору Силы/);
 assert.match(text('additional-fighting-style'),/второй вариант.*только один раз/);
 assert.match(text('superior-critical'),/атаки оружием.*18, 19 или 20/);
 assert.match(text('survivor'),/начале каждого своего хода.*5 \+ модификатор Телосложения.*половины максимума.*При 0 хитов/);
});

test('all reviewed Fighter references open by name and ID while preserving the game', t => {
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
  assert.ok(entry, 'No reviewed dependency ' + id);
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
