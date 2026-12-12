import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { hunterChoices } from '../server/class-hunter.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ranger-class-and-hunter.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:ranger-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Ranger table preserves the 20 levels, spell count and spell slots', () => {
 const ranger=read('srd51-class-progression.json').classes.find(({slug})=>slug==='ranger');
 const rows=text('level-progression').split('\n').filter(line=>/^\d+ \/ /.test(line));
 assert.equal(rows.length,20);
 assert.deepEqual(rows.map(row=>row.split(' / ').slice(0,4)),ranger.levels.map(({level,proficiency,spellsKnown,spellSlots})=>[
  String(level),'+'+proficiency,spellsKnown?String(spellsKnown):'—',spellSlots.join(', '),
 ]));
 assert.match(text('class'),/длинный лук с колчаном и 20 стрелами/);
 assert.match(text('favored-enemy'),/две разновидности гуманоидов.*проверку Мудрости \(Выживание\).*проверки Интеллекта.*6-м и 14-м уровнях.*если враги на нём говорят/);
 assert.match(text('natural-explorer'),/проверки Интеллекта или Мудрости удваивай бонус мастерства, если используешь навык, которым владеешь/);
 assert.match(text('natural-explorer'),/не менее часа.*труднопроходимые участки не замедляют.*заблудиться.*только из-за магии.*точное количество, размеры/is);
 assert.match(text('spellcasting'),/При изучении и при замене.*из списка следопыта.*круг доступен по таблице следопыта.*общие ячейки мультикласса не открывают этот круг/);
});

test('the Ranger rules preserve the limits of awareness, camouflage, and enemy attacks', () => {
 assert.match(text('primeval-awareness'),/потрать одну ячейку.*1 минуту за круг.*1 милю.*до 6 миль.*местоположение и число существ/);
 assert.match(text('hide-in-plain-sight'),/1 минуту.*попытаться спрятаться.*твёрдой поверхности не ниже и не уже.*\+10.*без действий.*действия или реакции.*заново/);
 assert.match(text('lands-stride'), /немагические растения.*другими подобными опасностями/i);
 assert.match(text('natural-explorer'), /Лес, Луга, Горы/);
 assert.match(text('feral-senses'),/не получаешь помеху из-за того.*невидимого существа в пределах 30 футов.*не спрятано.*не ослеплён и не оглох/);
 assert.match(text('foe-slayer'),/один раз в каждый свой ход.*либо к броску атаки, либо к броску урона.*избранному врагу.*до или после броска.*эффекты ещё не применены/);
});

test('Hunter cards preserve all 11 options with canonical names and exact conditions', () => {
 const groups=hunterChoices(20);
 const slugs=['hunters-prey','defensive-tactics','multiattack','superior-hunters-defense'];
 assert.deepEqual(groups.map(group=>group.level),[3,7,11,15]);
 for(const [index,group] of groups.entries()){
  const entry=get(slugs[index]);
  assert.ok(get('hunter').links.includes(entry.id));
  const options=entry.text.split('\n').filter(line=>line.includes(':')).map(line=>line.split(':')[0]);
  assert.deepEqual(options,group.options.map(option=>option.name));
 }
 assert.match(text('hunters-prey'),/ниже его максимума добавь 1к8.*одного раза за ход.*Большого размера или крупнее.*реакцией.*Сокрушитель орд: раз за свой ход.*тем же оружием.*5 футов от первоначальной цели/s);
 assert.match(text('defensive-tactics'),/провоцированные атаки.*помехой.*\+4 к КД.*следующих атак этого существа до конца текущего хода/s);
 assert.match(text('multiattack'),/видимой точки в дистанции оружия.*боеприпас и отдельный бросок.*5 футов от тебя.*отдельный бросок/s);
 assert.match(text('superior-hunters-defense'),/спасбросок Ловкости.*половину.*Отпор:.*промахнулось.*кроме самого атакующего.*видимый тобой.*реакцией уменьшить вдвое/s);
});

test('all reviewed Ranger references open by name and ID while preserving the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 21);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 21);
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
