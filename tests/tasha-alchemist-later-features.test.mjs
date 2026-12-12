import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-alchemist-later-features.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-alchemist-' + id);
const ray = read('phb-2014-low-circle-summaries.json').entries.find(card => card.id === 'phb:2014:spell:ray-of-sickness');
const specialization = 'legacy:2014:mechanic:artificer-tasha-alchemist-specialty';

test('Alchemical Savant applies to one qualifying roll through alchemist supplies and has an Intelligence floor', () => {
  const { text } = get('alchemical-savant');
  assert.match(text,/С 5-го уровня.*к одному броску заклинания.*инструментами алхимика в качестве заклинательной фокусировки/);
  assert.match(text,/восстанавливать хиты либо наносить урон кислотой, огнём, некротической энергией или ядом/);
  assert.match(text,/модификатору Интеллекта, минимум \+1.*Интеллекте 18 прибавь \+4.*Бросок атаки и спасбросок цели в этот бонус не входят/s);
});

test('Restorative Reagents supplements any elixir with temporary hits and defines a separate healing spell pool', () => {
  const { text } = get('restorative-reagents');
  assert.match(text,/С 9-го уровня.*выпило твой экспериментальный эликсир.*2к6 \+ твой модификатор Интеллекта временных хитов, минимум 1 временный хит.*при любом результате эликсира/);
  assert.match(text,/инструментами алхимика в качестве фокусировки.*«Малое восстановление» без подготовки и без ячейки.*модификатору Интеллекта, минимум 1.*после продолжительного отдыха/);
  assert.match(text,/2к6 \+ 4 временных хита.*четыре применения умения/);
});

test('Chemical Mastery distinguishes the two resistances, the condition immunity and independent spell uses', () => {
  const { text } = get('chemical-mastery');
  assert.match(text,/С 15-го уровня.*сопротивление урону кислотой и ядом и иммунитет к состоянию «отравление»/);
  assert.match(text,/инструментами алхимика.*«Высшее восстановление» и «Полное исцеление» без подготовки, расхода ячейки и материальных компонентов/);
  assert.match(text,/Каждое из этих двух заклинаний.*один раз до следующего продолжительного отдыха.*оставляет доступным «Полное исцеление»/);
});

test('the specialization can open its three later features and their linked spells without changing the game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  store.catalog.importEntries({ schemaVersion: 1, entries: [ray] }, { apply: true });
  const state = store.read();
  const result = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(result.added, 3 + result.bundledLinks.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
  const overview=reviewedSupplementalReferences().find(entry=>entry.id===specialization);
  const { related: features }=store.catalog.lookup(new URLSearchParams({id:specialization}));
  assert.deepEqual(features.map(({id})=>id).sort(),overview.links);
  for(const card of cards) {
    assert.ok(card.links.includes(specialization));
    assert.ok(overview.links.includes(card.id));
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const { entries }=store.catalog.search(new URLSearchParams({kind:card.kind,q}));
      assert.ok(entries.some(entry=>entry.id===card.id),q);
    }
    const { entry, related }=store.catalog.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id).sort(),card.links);
  }
  assert.deepEqual(store.read(),state);
});
