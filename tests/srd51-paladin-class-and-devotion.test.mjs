import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-paladin-class-and-devotion.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:paladin-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the Paladin table and preparation preserve class and multiclass boundaries', () => {
 const paladin=read('srd51-class-progression.json').classes.find(({slug})=>slug==='paladin');
 const rows=text('level-progression').split('\n').filter(line=>/^\d+ \/ /.test(line));
 assert.equal(rows.length,20);
 assert.deepEqual(rows.map(row=>row.split(' / ').slice(0,3)),paladin.levels.map(({level,proficiency,spellSlots})=>[
  String(level),'+'+proficiency,spellSlots.join(', '),
 ]));
 assert.match(text('class'),/кольчугу и священный символ.*пять метательных копий/);
 assert.match(text('spellcasting'),/Харизмы плюс половина уровня паладина с округлением вниз, минимум одно.*доступные по таблице паладина.*общие ячейки определяются отдельно/);
 assert.match(text('spellcasting'),/не менее 1 минуты за круг каждого заклинания/);
 assert.match(text('oath-spells'),/всегда подготовлены и не входят в обычный предел подготовки/);
});

test('smite, healing, senses, and auras retain their individual triggers and limits', () => {
 assert.match(text('divine-sense'),/до конца своего следующего хода.*60 футов.*не за полным укрытием.*тип.*личность.*1 \+ модификатор Харизмы/);
 assert.match(text('lay-on-hands'),/уровню паладина, умноженному на пять.*Действием коснись.*Вместо восстановления хитов.*по 5.*отдельной оплатой каждого.*Нежить и конструкты/);
 assert.match(text('divine-smite'),/попав.*рукопашной атакой оружием.*одну ячейку.*2к8.*ещё 1к8 до предела 5к8.*нежить или исчадие.*ещё 1к8/);
 assert.match(text('improved-smite'),/при попадании.*рукопашным оружием.*1к8.*при том же попадании.*прибавляется/);
 for(const id of ['aura-protection','aura-courage','aura-of-devotion']){
  assert.match(text(id),/пока ты в сознании.*дружественные существа в пределах 10 футов.*18-го уровня.*30 футов/);
 }
 assert.match(text('aura-protection'),/модификатору твоей Харизмы, минимум \+1/);
 assert.match(text('cleansing-touch'),/одно заклинание.*одном согласном существе.*минимум одно/);
});

test('the Oath of Devotion preserves all spell assignments and feature limits', () => {
 const oath=read('srd51-subclass-reference.json').subclasses.find(({id})=>id==='paladin-devotion');
 const spells=get('devotion-spells');
 const rows=oath.spellTables[0].rows;
 const all=new Map([...bundledCatalog().bundle.entries,...reviewedSupplementalReferences()].map(entry=>[entry.id,entry]));
 assert.deepEqual(rows.map(({level})=>level),[3,5,9,13,17]);
 assert.deepEqual(spells.links.filter(id=>id.startsWith('srd51:2014:spell:')),rows.flatMap(row=>row.spellIds).sort());
 assert.deepEqual(spells.text.split('\n').filter(line=>/^\d/.test(line)),rows.map(row=>[row.level,...row.spellIds.map(id=>all.get(id).name.ru)].join(' / ')));
 const ids=['devotion-tenets','sacred-weapon','turn-the-unholy','aura-of-devotion','purity-of-spirit','holy-nimbus'];
 for(const [index,id] of ids.entries()){
  assert.equal(get(id).name.ru,oath.features[index].name);
  assert.ok(get('devotion-oath').links.includes(get(id).id));
 }
 assert.match(text('sacred-weapon'),/к броскам атаки.*минимум \+1.*20 футов.*ещё на 20 футов.*не держишь и не несёшь.*теряешь сознание/s);
 assert.match(text('turn-the-unholy'),/покажи священный символ и произнеси молитву.*исчадие или нежить.*видит или слышит.*1 минуту или до получения урона/);
 assert.match(text('turn-the-unholy'),/не может добровольно переместиться в пространство в пределах 30 футов.*только совершить Рывок/);
 assert.match(text('holy-nimbus'),/начинающий свой ход в ярком свете.*10 урона излучением.*против заклинаний исчадий и нежити.*продолжительного отдыха/);
 assert.match(text('breaking-oath'),/мастер решает/);
});

test('all reviewed Paladin references open by name and ID while preserving the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 27);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 27);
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
