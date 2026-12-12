import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-cleric-class-and-life.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:cleric-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the cleric reference agrees with all level, cantrip, proficiency and slot values', () => {
 const cleric = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'cleric');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line));
 assert.equal(rows.length, 20);
 assert.deepEqual(rows.map(row => row.split(' / ').slice(0,4)), cleric.levels.map(({ level, proficiency, cantrips, spellSlots }) => [
  String(level), '+' + proficiency, String(cantrips), spellSlots.join(', '),
 ]));
 assert.match(rows[1], /Божественный канал \(применений до отдыха: 1\)/);
 assert.match(rows[5], /Божественный канал \(применений до отдыха: 2\)/);
 assert.match(rows[17], /Божественный канал \(применений до отдыха: 3\)/);
 assert.match(rows[19], /Улучшение Божественного вмешательства/);
 assert.match(text('class'), /Владений инструментами класс не даёт.*Спасброски Мудрости и Харизмы.*два навыка/);
 assert.match(text('class'), /боевой молот, если владеешь им.*кольчугу, если владеешь ею.*20 болтами/);
 assert.match(text('spellcasting'), /уровню жреца плюс модификатор Мудрости, минимум одно/);
 assert.match(text('spellcasting'), /Ритуал требует подготовленного заклинания жреца с меткой ритуала/);
});

test('the shared channel, Turn Undead and Divine Intervention keep different limits', () => {
 assert.match(text('channel-divinity'), /одно применение до отдыха, два с 6-го уровня и три с 18-го.*короткого или продолжительного отдыха.*СЛ заклинаний жреца/);
 assert.match(text('turn-undead'), /пределах 30 футов.*видеть или слышать.*спасбросок Мудрости.*1 минуту или до любого полученного урона/);
 assert.match(text('turn-undead'), /не может добровольно переместиться в пространство в пределах 30 футов.*Реакции недоступны.*только совершить Рывок.*мешающего двигаться.*двигаться некуда.*Уклонение/);
 const thresholds=text('destroy-undead').split('\n').filter(line=>/^\d/.test(line));
 assert.deepEqual(thresholds,['5-й уровень жреца / ПО 1/2','8-й / ПО 1','11-й / ПО 2','14-й / ПО 3','17-й / ПО 4.']);
 assert.match(text('destroy-undead'), /провалила спасбросок.*мгновенно уничтожается/);
 assert.match(text('divine-intervention'), /к100.*не выше уровня жреца.*через 7 дней.*После провала.*после продолжительного отдыха.*20-го уровня.*без броска/);
});

test('Life Domain spells and all six features preserve their canonical links and boundaries', () => {
 const life = read('srd51-subclass-reference.json').subclasses.find(({ id }) => id === 'cleric-life');
 const all = new Map([...bundledCatalog().bundle.entries,...reviewedSupplementalReferences()].map(entry => [entry.id, entry]));
 const rows = life.spellTables[0].rows;
 assert.deepEqual(rows.map(({ level })=>level),[1,3,5,7,9]);
 const spellCard=get('life-domain-spells');
 assert.deepEqual(spellCard.links.filter(id=>id.startsWith('srd51:2014:spell:')),rows.flatMap(row=>row.spellIds).sort());
 assert.deepEqual(spellCard.text.split('\n').filter(line=>/^\d/.test(line)),rows.map(row=>[row.level,...row.spellIds.map(id=>all.get(id).name.ru)].join(' / ')));
 assert.match(text('domain-spells'), /всегда подготовлены и не входят в обычный предел подготовки.*вне общего списка/);
 const lifeIds=['life-bonus-proficiency','disciple-of-life','preserve-life','blessed-healer','divine-strike','supreme-healing'];
 for(const [index,id] of lifeIds.entries()){
  const card=get(id);
  assert.ok(card.name.ru.startsWith(life.features[index].name));
  assert.ok(get('life-domain').links.includes(card.id));
  assert.ok(card.links.includes(get('life-domain').id));
 }
 assert.match(text('disciple-of-life'), /заклинание 1-го круга или выше.*существ.*2 \+ круг заклинания/);
 assert.match(text('preserve-life'), /уровню жреца, умноженному на пять.*30 футов.*половины его максимума.*Нежить и конструкты/);
 assert.match(text('blessed-healer'), /восстанавливает хиты другому существу, сам восстанавливаешь 2 \+ круг заклинания/);
 assert.match(text('divine-strike'), /один раз в каждый свой ход.*оружием.*1к8 урона излучением.*14-го уровня.*2к8/);
 assert.match(text('supreme-healing'), /заклинание.*максимум каждой кости.*2к6.*12/);
});

test('all reviewed Cleric references open by name and ID while preserving the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 18);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 18);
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
