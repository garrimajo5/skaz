import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-druid-core-and-wild-shape.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:druid-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Druid table agrees with all level, cantrip, proficiency and slot values', () => {
 const advancement = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'druid');
 const names = new Map(read('srd51-class-features.json').features.filter(({ classId }) => classId === 'druid')
  .flatMap(feature => feature.keys.map(key => [key, feature.name])));
 names.set('Druid Circle feature', 'Умение круга');
 names.set('Wild Shape improvement', 'Улучшение Дикого облика');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line));
 assert.equal(rows.length, 20);
 assert.deepEqual(rows.map(row => row.split(' / ')), advancement.levels.map(({ level, proficiency, cantrips, spellSlots, featuresEn }) => [
  String(level), '+' + proficiency, String(cantrips), spellSlots.join(', '), featuresEn.map(key => names.get(key) ?? key).join(', ') || '—',
 ]));
 assert.match(text('class'), /друиды не носят металлические доспехи и не пользуются металлическими щитами/);
 assert.match(text('class'), /Деревянный щит или простое оружие.*скимитар или простое рукопашное оружие/i);
 assert.match(text('druidic'), /Внимательность\) СЛ 15.*без магии не могут/);
});

test('the Druid spell references preserve preparation, ritual and component limits', () => {
 assert.match(text('spellcasting'), /два заговора.*На 4-м уровне изучи третий, на 10-м — четвёртый/);
 assert.match(text('spellcasting'), /уровню друида плюс модификатор Мудрости, минимум одно/);
 assert.match(text('spellcasting'), /после продолжительного отдыха.*не менее 1 минуты за круг каждого заклинания/);
 assert.match(text('spellcasting'), /Ритуал требует подготовленного заклинания друида с меткой ритуала/);
 assert.match(text('beast-spells'), /С 18-го уровня.*вербальные и соматические.*Материальные компоненты предоставить.*нельзя/);
 assert.match(text('archdruid'), /На 20-м уровне.*без ограничения.*нет указанной стоимости и которые не расходуются.*обычном, и в зверином/);
});

test('Wild Shape preserves form eligibility, time, hit-point transfer, statistics and equipment', () => {
 assert.match(text('wild-shape'), /Со 2-го уровня действием.*зверя, которого видел.*Два использования.*короткого или продолжительного отдыха/);
 assert.match(text('wild-shape'), /2-м уровне.*ПО до 1\/4 без скорости плавания и полёта.*4-м — ПО до 1\/2 без скорости полёта.*8-м — ПО до 1 без ограничения/);
 assert.match(text('wild-shape'), /с округлением вниз.*бонусным действием.*Потеря сознания, падение до 0 хитов или смерть/);
 assert.match(text('wild-shape-hit-points'), /хиты и Кости Хитов зверя.*сколько было перед превращением.*падения хитов зверя до 0.*остаток урона/);
 assert.match(text('wild-shape-hit-points'), /1 хит.*10 урона.*обычная форма получает 9/);
 assert.match(text('wild-shape-statistics'), /Интеллект, Мудрость и Харизму.*навыками и спасбросками.*бонус выше.*Легендарные действия и действия логова зверя недоступны/);
 assert.match(text('wild-shape-statistics'), /не прерывает концентрацию.*слившееся не действует/is);
 assert.match(text('wild-shape-statistics'), /для каждого предмета.*не может, остаётся на земле или сливается с формой/s);
 for (const id of ['wolf','crocodile','giant-eagle']) {
  assert.ok(get('wild-shape').links.includes('srd51:2014:monster:' + id));
 }
});

test('all reviewed Druid references open by name and ID while preserving the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 12);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 12);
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
