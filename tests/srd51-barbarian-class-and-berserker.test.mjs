import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-barbarian-class-and-berserker.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:barbarian-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Barbarian table preserves 20 levels, rage uses, damage and extra critical dice', () => {
 const advancement = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'barbarian');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line)).map(row => row.split(' / '));
 assert.equal(rows.length, 20);
 assert.deepEqual(rows.map(row => row.slice(0, 4)), advancement.levels.map(({ level, proficiency, rages, rageDamage }) => [
  String(level), '+' + proficiency, level === 20 ? 'без ограничений' : String(rages), '+' + rageDamage,
 ]));
 assert.match(rows[8][4], /дополнительных костей: 1/);
 assert.match(rows[12][4], /дополнительных костей: 2/);
 assert.match(rows[16][4], /дополнительных костей: 3/);
 assert.match(text('class'), /кость хитов — к12.*четыре метательных копья/is);
 assert.match(text('primal-champion'), /Сила и Телосложение увеличиваются на 4.*максимумы становятся 24/);
});

test('Rage distinguishes heavy armor, early expiry, losing consciousness and Relentless Rage', () => {
 assert.match(text('rage'), /бонусным действием.*без тяжёлого доспеха.*сопротивление дробящему, колющему и рубящему.*При тех же условиях, если используешь Силу.*безоружным ударам.*нельзя накладывать заклинания и поддерживать на них концентрацию/s);
 assert.match(text('rage'), /1 минуту.*теряешь сознание.*ни разу не атаковал враждебное существо и не получал урон.*после продолжительного отдыха/s);
 assert.match(text('reckless-attack'), /первую атаку.*с использованием Силы, включая безоружный удар/);
 assert.match(text('unarmored-defense'), /10 \+ модификатор Ловкости \+ модификатор Телосложения.*Щит/);
 assert.match(text('feral-instinct'), /дееспособен.*войдёшь в ярость, прежде чем сделать что-либо ещё/);
 assert.match(text('relentless-rage'), /до 0 и ты не погибаешь сразу.*СЛ 10.*остаётся 1 хит.*увеличивается на 5.*короткого или продолжительного отдыха/s);
 assert.match(text('persistent-rage'), /только при потере сознания или если ты решаешь завершить её/);
});

test('Berserker rules retain the four levels, reaction distance, action economy and exhaustion', () => {
 const slugs = ['frenzy', 'mindless-rage', 'intimidating-presence', 'retaliation'];
 assert.match(text('berserker'), /3-м.*6-м.*10-м.*14-м/);
 for (const slug of slugs) assert.ok(get('berserker').links.includes(get(slug).id), slug);
 assert.match(text('frenzy'), /после хода входа в ярость.*бонусным действием.*одну рукопашную атаку категории «атака оружием», включая безоружный удар.*один уровень истощения/);
 assert.match(text('mindless-rage'), /очарован или испуган.*приостанавливается на время этой ярости/);
 assert.match(text('intimidating-presence'), /30 футов.*видит или слышит.*СЛ 8 \+ бонус мастерства \+ модификатор твоей Харизмы.*продлева.*дальше 60 футов.*24 часа/s);
 assert.match(text('retaliation'), /получив урон от существа в пределах 5 футов.*реакцией.*включая безоружный удар/);
});

test('all reviewed Barbarian references open by name and ID while preserving the game', t => {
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
