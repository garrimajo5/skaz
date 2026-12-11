import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-spellcasting-guide.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('spellcasting guide covers level, access, time and the eight SRD school examples', () => {
 const overview = get('spellcasting-overview');
 assert.match(overview.text, /от 0 до 9.*«Желание» — к 9-му.*17-й уровень/);
 assert.match(overview.text, /время, дистанцию и цели, компоненты и длительность/);
 const preparation = get('known-and-prepared-spells');
 assert.match(preparation.text, /Барды и чародеи.*Жрецы и волшебники заранее подготавливают/s);
 assert.match(preparation.text, /запись в книге и подготовка различаются.*ритуальной особенности.*магический предмет/s);
 const cantrips = get('cantrips');
 assert.match(cantrips.text, /0-го круга.*без расхода ячейки и предварительной подготовки/);
 assert.match(cantrips.text, /«Огненного снаряда».*5-м, 11-м и 17-м уровнях/);
 const timing = get('spell-casting-time');
 assert.match(timing.text, /одно действие.*Бонусное действие.*реакцию/s);
 assert.match(timing.text, /действие каждый ход и поддерживает концентрацию.*Ритуал добавляет 10 минут/);
 const schools = get('schools-of-magic');
 assert.match(schools.text, /Воплощение.*для разных эффектов, например для урона или лечения/);
 const spellExamples = new Map(bundledCatalog().bundle.entries
  .filter(({ kind }) => kind === 'spell')
  .map(entry => [entry.id, entry]));
 const examples = {
  abjuration: 'Ограждение', conjuration: 'Вызов', divination: 'Прорицание',
  enchantment: 'Очарование', evocation: 'Воплощение', illusion: 'Иллюзия',
  necromancy: 'Некромантия', transmutation: 'Преобразование',
 };
 assert.equal(schools.links.length, 8);
 for (const id of schools.links) {
  const { spell: { school }, name: { ru } } = spellExamples.get(id);
  assert.ok(schools.text.split('\n').some(line => line.startsWith(examples[school]) && line.includes('«'+ru+'»')), id);
 }
 assert.equal(new Set(schools.links.map(id => spellExamples.get(id).spell.school)).size, 8);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=100","#page=100","#page=101","#page=101","#page=103"]);
});

test('pinned SRD spellcasting headings map to rules inside the catalogue', () => {
 const audit = read('srd51-spellcasting-guide.coverage.json');
 assert.equal(audit.ruleset, '5e-2014');
 assert.equal(audit.sourceSha256, '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');
 assert.equal(audit.expectedSubsetCount, 5);
 assert.deepEqual(audit.entries.map(({ id, nameEn, pages }) => [id, nameEn, pages[0]]),
  cards.map(({ id, name, source }) => [id, name.en, Number(new URL(source.url).hash.slice(6))]));
 const [{ name, pages, headings }] = audit.headingScopes;
 assert.deepEqual([name, pages], ['Spellcasting', [100, 104]]);
 assert.deepEqual([100, 101, 102, 103, 104].map(page => headings.filter(row => row.page === page).length),
  [7, 11, 8, 8, 1]);
 assert.equal(new Set(headings.map(({ page, title }) => page+':'+title)).size, 35);
 const catalog = new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()]
  .map(entry => [entry.id, entry]));
 const cited = new Set();
 for (const { page, title, paths } of headings) {
  assert.ok(page >= 100 && page <= 104 && title);
  assert.ok(paths.length > 0, title);
  for (const id of paths) {
   assert.equal(catalog.get(id)?.kind, 'mechanic', id);
   cited.add(id);
  }
 }
 for (const { id } of cards) assert.ok(cited.has(id), id);
 assert.deepEqual(headings.find(({ title }) => title === 'Attack Rolls').paths,
  ['legacy:2014:mechanic:spell-attack-rolls']);
 assert.deepEqual(headings.find(({ title }) => title === 'Casting in Armor').paths,
  ['srd51:2014:mechanic:armor-proficiency']);
});

test('spellcasting guide is searchable with internal reference links without game mutation', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const installed = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplemental = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (installed.has(id)) continue;
  const entry = supplemental.get(id);
  assert.ok(entry, 'No reviewed dependency '+id);
  installed.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 5);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 5);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: 'mechanic', q })).entries
    .filter(({ name }) => name.ru === card.name.ru || name.en === card.name.en);
   assert.deepEqual(matches, [card]);
  }
  const lookup = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(lookup.entry, card);
  assert.deepEqual(lookup.related.map(({ id }) => id).sort(), card.links);
  for (const { id } of lookup.related) {
   assert.ok(isReviewedCatalogEntry(store.catalog.lookup(query({ id })).entry), id);
  }
 }
 assert.deepEqual(store.read(), before);
});
