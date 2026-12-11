import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-traps-and-objects.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('trap and object references preserve detection, danger, damage and exact game values', () => {
 const detection = get('trap-detection-and-disabling').text;
 assert.match(detection, /проверку Мудрости \(Внимательность\).*пассивную Мудрость \(Внимательность\).*проверка не нужна/);
 assert.match(detection, /Анализ.*Ловкость с воровскими инструментами.*Магия.*той же СЛ.*Рассеивания магии/s);
 const danger = get('trap-effects-and-danger').text;
 assert.match(danger, /10–11 и \+3…\+5.*12–15 и \+6…\+8.*16–20 и \+9…\+12/);
 assert.match(danger, /1–4 — 1к10 \/ 2к10 \/ 4к10.*5–10 — 2к10 \/ 4к10 \/ 10к10.*11–16 — 4к10 \/ 10к10 \/ 18к10.*17–20 — 10к10 \/ 18к10 \/ 24к10/);
 assert.match(get('complex-traps').text, /При активации брось её инициативу.*В свой ход она снова применяет/);
 const stats = get('object-statistics').text;
 assert.match(stats, /верёвка — 11.*стекло.*13.*кость — 15.*камень — 17.*сталь — 19.*мифрил — 21.*адамантин — 23/);
 const hp = get('object-hit-points').text;
 assert.match(hp, /Крошечный — 2 \(1к4\) и 5 \(2к4\).*Маленький — 3 \(1к6\) и 10 \(3к6\).*Средний — 4 \(1к8\) и 18 \(4к8\).*Большой — 5 \(1к10\) и 27 \(5к10\)/);
 assert.match(hp, /части размером не крупнее Большого.*каждой части/);
 const threshold = get('object-damage-threshold').text;
 assert.match(threshold, /иммунны к урону ядом и психической энергией/);
 assert.match(threshold, /одной атаки или одного эффекта.*ниже порога.*равен порогу или превышает.*весь урон/s);
 assert.match(get('trap-collapsing-roof').text, /задеть растяжку.*действием опрокинуть опору.*Ловкости СЛ 15.*22 \(4к10\).*половину.*труднопроходимой/s);
 assert.match(get('trap-falling-net').text, /задеть растяжку.*10 футов.*опутаны.*Силы СЛ 10.*ничком.*КД сети 10, хиты 20.*5 рубящего урона/s);
 assert.match(get('trap-fire-breathing-statue').text, /свыше 20 фунтов.*30 футов.*Ловкости СЛ 13.*22 \(4к10\).*половину.*Рассеивание магии/s);
 assert.match(get('trap-pits').text, /наступает на маскировку.*Крышка открывается, когда на неё наступают.*СЛ 20 либо разбить.*Ловкости СЛ 15.*11 \(2к10\).*Телосложения СЛ 13.*22 \(4к10\)/s);
 assert.match(get('trap-poison-darts').text, /Блокировка плиты предотвращает срабатывание.*одно отверстие.*Остальные отверстия продолжают действовать.*Если все отверстия открыты, вылетают четыре дротика.*\+8 против случайной цели в пределах 10 футов.*Телосложения СЛ 15.*11 \(2к10\)/s);
 assert.match(get('trap-poison-needle').text, /Анализ\) СЛ 20.*1 колющий урон и 11 \(2к10\).*СЛ 15.*на 1 час/s);
 assert.match(get('trap-rolling-sphere').text, /от 20 фунтов.*бонус \+8.*60 футов.*СЛ 15.*55 \(10к10\).*Силы СЛ 20.*на 15 футов/s);
 assert.match(get('trap-sphere-of-annihilation').text, /Диаметр проёма — 2 фута.*попавшая в этот проём.*Магия\) СЛ 20.*нельзя перемещать или контролировать.*СЛ 18 снимает эти чары/s);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=195","#page=196","#page=196","#page=203","#page=203","#page=203","#page=196","#page=196","#page=197","#page=197","#page=197","#page=198","#page=198","#page=198"]);
});

test('pinned SRD trap and object headings map to rules inside the catalogue', () => {
 const audit = read('srd51-traps-and-objects.coverage.json');
 assert.equal(audit.ruleset, '5e-2014');
 assert.equal(audit.sourceSha256, '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0');
 assert.equal(audit.expectedSubsetCount, 14);
 assert.deepEqual(audit.entries.map(({ id, nameEn, pages }) => [id, nameEn, pages[0]]),
  cards.map(({ id, name, source }) => [id, name.en, Number(new URL(source.url).hash.slice(6))]));
 const catalog = new Map([...bundledCatalog().bundle.entries, ...reviewedSupplementalReferences()]
  .map(entry => [entry.id, entry]));
 const cited = new Set();
 const measured = audit.headingScopes.map(({ name, pages: [first, last], headings }) => {
  for (const { page, title, section, paths } of headings) {
   assert.ok(page >= first && page <= last && title);
   if (section) {
    assert.equal(paths, undefined);
    continue;
   }
   assert.ok(paths.length > 0, title);
   for (const id of paths) {
    assert.equal(catalog.get(id)?.kind, 'mechanic', id);
    cited.add(id);
   }
  }
  return [name, first, last, headings.filter(row => row.paths).length, headings.filter(row => row.section).length];
 });
 assert.deepEqual(measured, [['Traps', 195, 198, 14, 1], ['Objects', 203, 203, 2, 0]]);
 for (const { id } of cards) assert.ok(cited.has(id), id);
});

test('trap and object rules are searchable with exact related materials and unchanged game state', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 14);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 14);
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
