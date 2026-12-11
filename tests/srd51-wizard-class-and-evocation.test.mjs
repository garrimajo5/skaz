import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { classProgression } from '../server/class-progression.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-wizard-class-and-evocation.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const text = slug => get(slug).text;
const query = values => new URLSearchParams(values);

test('SRD 5.1 Wizard references reuse the existing spellbook and align with class progression', () => {
 assert.equal(cards.length, 11);
 const wizard = get('wizard-class');
 for (const id of ['legacy:2014:mechanic:wizard-spellbook-preparation','legacy:2014:mechanic:wizard-arcane-recovery','srd51:2014:mechanic:wizard-school-of-evocation']) {
  assert.ok(wizard.links.includes(id));
 }
 assert.deepEqual([1,3,4,9,10].map(level => classProgression('wizard',level).progression.cantrips), [3,3,4,4,5]);
 assert.ok(get('wizard-spellcasting-ability-and-focus').links.includes('legacy:2014:mechanic:wizard-spellbook-preparation'));
 assert.match(text('wizard-spellcasting-ability-and-focus'), /На 1-м уровне выбери три заговора.*На 4-м уровне у тебя четыре заговора, на 10-м — пять/);
 assert.match(text('wizard-copying-spellbook'), /за круг заклинания нужно 2 часа и 50 зм/i);
 assert.match(text('wizard-copying-spellbook'), /1 час и 10 зм/);
 assert.match(text('wizard-copying-spellbook'), /в данный момент подготовлены/);
 assert.match(text('wizard-spell-mastery'), /Пока выбранное заклинание подготовлено.*на исходном круге.*на более высоком круге, расходуй ячейку/);
 assert.match(text('wizard-spell-mastery'), /8 часов.*одно или оба/);
 assert.match(text('wizard-signature-spells'), /всегда подготовлены и не занимают места/);
 assert.match(text('wizard-signature-spells'), /Каждое можно один раз.*короткого или продолжительного отдыха/);
});

test('Wizard evocation references preserve distinct scope, saves, damage rolls and rest limits', () => {
 const school = get('wizard-school-of-evocation');
 for (const id of ['wizard-evocation-savant','wizard-sculpt-spells','wizard-potent-cantrip','wizard-empowered-evocation','wizard-overchannel']) {
  assert.ok(school.links.includes(get(id).id));
  assert.ok(get(id).links.includes(school.id));
 }
 assert.match(text('wizard-evocation-savant'), /Воплощения 2-го круга.*4 часа и 100 зм.*2 часа и 50 зм/);
 assert.equal(get('wizard-sculpt-spells').name.ru, 'Формирование заклинаний');
 assert.match(text('wizard-sculpt-spells'), /Воплощения, затрагивающее других видимых тебе существ.*1 \+ круг/);
 assert.match(text('wizard-sculpt-spells'), /обычный успех дал бы половину урона.*не получают урон/);
 assert.match(text('wizard-potent-cantrip'), /преуспевает в спасброске.*половину.*Промах броском атаки он не превращает в урон/);
 assert.match(text('wizard-empowered-evocation'), /к одному броску.*волшебника школы Воплощения/);
 assert.match(text('wizard-overchannel'), /урон заклинание волшебника 1–5-го круга.*максимальный урон/);
 assert.match(text('wizard-overchannel'), /При каждом следующем применении до продолжительного отдыха/);
 assert.match(text('wizard-overchannel'), /2к12 некротического урона за круг.*ещё 1к12.*сопротивление и иммунитет/);
});

test('Reviewed Wizard references open their related entries without changing a game', t => {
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
  assert.ok(entry, 'No reviewed dependency '+id);
  supplied.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 11);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 11);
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
 const preparation = store.catalog.lookup(query({ id: 'legacy:2014:mechanic:wizard-spellbook-preparation' }));
 const scrollId = 'srd51:2014:item:spell-scroll';
 assert.ok(preparation.related.some(({ id }) => id === scrollId));
 const scroll = store.catalog.lookup(query({ id: scrollId })).entry;
 assert.match(scroll.text, /2 часа и 50 зм/);
 assert.match(scroll.text, /Если книга потеряна.*подготовленные заклинания/);
 assert.deepEqual(store.read(), before);
});
