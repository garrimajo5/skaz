import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-attack-modes.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('attack modes preserve the sequence, range limits and unarmed strike conditions', () => {
 const making = get('making-an-attack');
 assert.match(making.text, /существо, предмет или точка, если это разрешено/);
 assert.match(making.text, /укрытие цели, преимущество и помеху/);
 assert.match(making.text, /При попадании брось урон, если описание атаки не задаёт другой исход/);
 assert.match(making.text, /особый эффект вместе с уроном или вместо него/);

 const ranged = get('ranged-attacks-and-range');
 assert.match(ranged.text, /одна указанная дальность, за её пределами атаковать цель нельзя/);
 assert.match(ranged.text, /до максимальной включительно бросок атаки совершается с помехой/);
 assert.match(ranged.text, /За максимальной дальностью цель атаковать нельзя/);

 const melee = get('melee-attacks');
 assert.match(melee.text, /у большинства существ она равна 5 футам/i);
 assert.match(melee.text, /большую досягаемость, если это указано в описании/);
 assert.match(melee.text, /Безоружный удар относится к рукопашным атакам оружием/);
 assert.match(melee.text, /дробящий урон, равный 1 \+ модификатор Силы/);
 assert.match(melee.text, /Ты владеешь своими безоружными ударами.*не считаются оружием/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=94","#page=95","#page=95"]);
});

test('attack mode references connect to the shared roll, damage and weapon cards without mutation', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const support = new Set([
  'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition',
  'legacy:2014:mechanic:ammunition-one-handed-loading',
 ]);
 store.catalog.importEntries({ schemaVersion: 1,
  entries: reviewedSupplementalReferences().filter(({ id }) => support.has(id)) }, { apply: true });
 store.catalog.importEntries(read('srd51-ordinary-weapon-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-weapon-combat-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-damage-and-hits-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-attack-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-damage-healing.json'), { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 3);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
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
