import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-artificer-start-and-progression.json');
const cards = validateCatalog(pack);
const root = 'legacy:2014:mechanic:artificer-tasha-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);


test('Artificer progression applies the class limits from all 20 Tasha rows', () => {
 const rows=text('level-progression').split('\n').filter(line=>/^\d+ \/ /.test(line)).map(line=>line.split(' / '));
 const expected=[
  '2|0|0|2|20000','2|4|2|2|20000','2|4|2|2|30000','2|4|2|2|30000','3|4|2|2|42000',
  '3|6|3|2|42000','3|6|3|2|43000','3|6|3|2|43000','4|6|3|2|43200','4|8|4|3|43200',
  '4|8|4|3|43300','4|8|4|3|43300','5|8|4|3|43310','5|10|5|4|43310','5|10|5|4|43320',
  '5|10|5|4|43320','6|10|5|4|43331','6|12|6|4|43331','6|12|6|4|43332','6|12|6|4|43332',
 ];
 assert.equal(rows.length,20);
 for (const [index,[level,pb,known,active,cantrips,slots,features]] of rows.entries()) {
  assert.equal(Number(level),index+1);
  assert.equal([pb.slice(1),known,active,cantrips,slots.split(', ').join('')].join('|'),expected[index]);
  if ([5,9,15].includes(index+1)) assert.equal(features,'Умение специальности');
  if ([13,17].includes(index+1)) assert.equal(features,'—');
 }
 assert.match(rows[1][6],/Инфузирование предмета/);
 assert.match(rows[2][6],/Специальность изобретателя.*Подходящий инструмент/);
 assert.match(text('level-progression'),/бонус мастерства зависит от общего уровня героя.*Ячейки нескольких заклинательных классов.*пределы инфузий зависят от уровня изобретателя/);
});

test('Starting Artificer gear and both tool features retain their choices and limits', () => {
 assert.match(text('class'), /Кость хитов — к8.*максимум хитов равен 8.*Прирост составляет минимум 1 хит/);
 assert.match(text('class'), /два простых оружия.*лёгкий арбалет с 20 болтами.*набор исследователя подземелий.*проклёпанный кожаный или чешуйчатый/);
 assert.match(text('class'), /от классового снаряжения, и от предметов предыстории.*5к4 × 10 зм/);
 assert.match(text('magical-tinkering'), /держа воровские или ремесленные инструменты.*действием.*крошечного немагического предмета/);
 assert.match(text('magical-tinkering'), /5 футов, затем ещё 5 футов.*6 секунд.*каждый раз, когда его касается существо.*10 футов.*звук без речи.*10 футов.*25 слов/is);
 assert.match(text('magical-tinkering'), /одно свойство.*модификатору Интеллекта, минимум один.*сначала гаснет самое старое свойство/);
 assert.match(text('right-tool-for-the-job'), /держишь в руках воровские или ремесленные инструменты.*один час непрерывной.*коротким или продолжительным отдыхом.*свободном месте в пределах 5 футов/);
 assert.match(text('right-tool-for-the-job'), /сам по себе немагический.*исчезает, когда ты снова используешь/);
});

test('Artillerist always-prepared spells resolve for all five thresholds and retain spell circles', () => {
 const card=get('artillerist-spell-table');
 const expected=[
  [3,'shield','thunderwave'],[5,'scorching-ray','shatter'],[9,'fireball','wind-wall'],
  [13,'ice-storm','wall-of-fire'],[17,'cone-of-cold','wall-of-force'],
 ];
 const spells=new Map(bundledCatalog().bundle.entries.filter(entry=>entry.kind==='spell').map(entry=>[entry.id,entry]));
 const rows=card.text.split('\n').filter(line=>/^\d+ \/ /.test(line));
 assert.equal(rows.length,expected.length);
 for (const [index,[level,...ids]] of expected.entries()) {
  const links=ids.map(id=>'srd51:2014:spell:'+id);
  assert.ok(links.every(link=>card.links.includes(link)));
  const entries=links.map(link=>spells.get(link));
  assert.ok(entries.every(entry=>entry?.spell?.level===index+1));
  assert.equal(rows[index],level+' / '+entries.map(entry=>entry.name.ru).join(' и '));
 }
 assert.match(card.text,/всегда подготовлены.*не занимают места в обычной подготовке.*подходящую ячейку/);
});
test('all five reviewed Tasha Artificer references open by name and ID while preserving the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const supplied = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const ray = read('phb-2014-low-circle-summaries.json').entries.find(entry => entry.id === 'phb:2014:spell:ray-of-sickness');
 assert.ok(ray);
 const supplements = new Map([...reviewedSupplementalReferences(), ray].map(entry => [entry.id, entry]));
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
 const before = store.read();
 assert.equal(store.catalog.importEntries({schemaVersion: 1, entries:[...dependencies,...cards]}, { apply: true }).added, dependencies.length + 5);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 5);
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
