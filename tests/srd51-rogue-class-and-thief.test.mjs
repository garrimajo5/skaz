import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-rogue-class-and-thief.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:rogue-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Rogue table preserves every level, proficiency, Sneak Attack die and feature', () => {
 const advancement = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'rogue');
 const names = new Map(read('srd51-class-features.json').features.filter(({ classId }) => classId === 'rogue')
  .flatMap(feature => feature.keys.map(key => [key, feature.name])));
 names.set('Roguish Archetype feature', 'Умение архетипа');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line));
 assert.equal(rows.length, 20);
 assert.deepEqual(rows.map(row => row.split(' / ')), advancement.levels.map(({ level, proficiency, sneakAttack, featuresEn }) => [
  String(level), '+' + proficiency, sneakAttack.replace('d', 'к'), featuresEn.map(key => names.get(key)).join(', '),
 ]));
 assert.match(text('level-progression'), /бонус мастерства определяется общим уровнем.*кости — уровнем плута/);
 assert.match(text('class'), /первом общем уровне максимум равен 8.*Телосложения/);
 assert.match(text('class'), /Выбери четыре навыка.*Анализ, Внимательность/);
 assert.match(text('class'), /выбери рапиру или короткий меч.*20 стрелами/i);
});

test('the 2014 Rogue cards keep distinct requirements for damage and ability checks', () => {
 assert.match(text('cunning-action'), /Рывок, Отход или действие «Спрятаться»/);
 assert.match(text('expertise'), /На 1-м уровне выбери два навыка.*один такой навык.*воровскими инструментами.*удвой.*На 6-м уровне выбери ещё два/);
 assert.match(text('sneak-attack'), /один раз за ход при попадании.*фехтовальным или дальнобойным оружием.*преимущество/);
 assert.match(text('sneak-attack'), /5 футов от цели есть другой её враг, он не недееспособен.*нет помехи/);
 assert.match(text('uncanny-dodge'), /видимый тобой атакующий попадает.*реакцией уменьшить вдвое урон этой атаки/);
 assert.match(text('evasion'), /спасбросок Ловкости.*половину урона.*при успехе ты не получаешь урона.*при провале получаешь половину/);
 assert.match(text('reliable-talent'), /к проверке характеристики ты можешь прибавить бонус мастерства.*от 1 до 9.*равным 10/);
 assert.match(text('blindsense'), /пока ты способен слышать.*скрытого или невидимого существа.*10 футов/);
 assert.match(text('stroke-of-luck'), /промах.*в пределах дистанции в попадание.*провалил проверку характеристики.*к20 равным 20.*короткий или продолжительный отдых/);
});

test('the Thief points to exactly its five 2014 features and preserves their conditions', () => {
 const reference = read('srd51-subclass-reference.json').subclasses.find(({ id }) => id === 'rogue-thief');
 const thief = get('thief');
 for (const { key, name, level, sourcePage } of reference.features) {
  const match = cards.find(card => card.name.en === key);
  assert.equal(match.name.ru, name);
  assert.ok(thief.links.includes(match.id));
  assert.ok(match.links.includes(thief.id));
  assert.ok(match.source.url.endsWith('#page=' + sourcePage));
  assert.match(match.text, new RegExp('^С ' + level + '-го уровня'));
 }
 assert.match(text('fast-hands'), /бонусное действие.*Ловкости \(Ловкость рук\).*ловушки.*замка.*Использование предмета/);
 assert.match(text('fast-hands'), /для активации магического предмета нужно действие.*не относится/);
 assert.ok(get('fast-hands').links.includes('srd51:2014:mechanic:activating-magic-items'));
 assert.match(text('second-story-work'), /лазание не требует дополнительного перемещения.*прыжке с разбега.*модификатор Ловкости/);
 assert.match(text('supreme-sneak'), /преимущество на проверку Ловкости.*в тот же ход.*не дальше половины своей скорости/);
 assert.match(text('use-magic-device'), /игнорируешь требования к классу, расе и уровню.*Другие условия/);
 assert.match(text('thiefs-reflexes'), /в первом раунде боя.*два хода.*обычной инициативе.*второй.*минус 10.*врасплох.*нельзя/);
});

test('all reviewed Rogue references open by name and ID while preserving the game', t => {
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
