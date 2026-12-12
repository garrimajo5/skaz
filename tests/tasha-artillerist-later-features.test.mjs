import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-artillerist-later-features.json');
const cards = validateCatalog(pack);
const root = 'legacy:2014:mechanic:artificer-tasha-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);



test('Artillerist specialty links its four levels, cannon rules and spell table', () => {
 const card=get('artillerist');
 assert.match(card.text,/3-м уровне.*5-м уровне.*9-м.*15-м/s);
 assert.match(card.text,/выбери владение другим видом ремесленных инструментов/);
 for(const key of ['artillerist-third-level','eldritch-cannon-creation','eldritch-cannon-modes','artillerist-spell-table',
  'artillerist-arcane-firearm','artillerist-explosive-cannon','artillerist-fortified-position']){
  assert.ok(card.links.includes(root+key),key);
 }
});

test('Arcane Firearm requires the correct focus and adds one damage roll for an Artificer spell', () => {
 assert.match(text('artillerist-arcane-firearm'),/заканчивая продолжительный отдых.*инструментами резчика.*палочку, посох или жезл.*Прежние знаки исчезают.*другом предмете/s);
 assert.match(text('artillerist-arcane-firearm'),/через него заклинание изобретателя.*брось к8.*к одному броску урона/);
});

test('Cannon features retain detonation timing, half cover, and two-cannon economy', () => {
 const explosive=text('artillerist-explosive-cannon');
 assert.match(explosive,/броски урона каждой созданной тобой.*дополнительную к8.*Защитник даёт временные хиты/s);
 assert.match(explosive,/60 футов.*действием подорвать.*уничтожается.*Все существа в пределах 20 футов.*спасбросок Ловкости.*3к8 урона силовым полем.*половину/s);
 const fortified=text('artillerist-fortified-position');
 assert.match(fortified,/ты и союзники получаете укрытие наполовину в пределах 10 футов.*которую ты создал/);
 assert.match(fortified,/две пушки одновременно.*одного или разных типов.*создать обе одним действием.*одной ячейкой оплачивается только одна пушка.*одним бонусным действием.*каждая находится в пределах 60 футов.*третью создать нельзя/s);
});
test('all four reviewed Tasha Artillerist references open by name and ID while preserving the game', t => {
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
 const before = store.read();
 assert.equal(store.catalog.importEntries({schemaVersion: 1, entries:[...dependencies,...cards]}, { apply: true }).added, dependencies.length + 4);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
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
