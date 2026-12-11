import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-attack-rules.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('the SRD attack rules distinguish an action, a roll, visibility and hostile adjacency', () => {
 const action = get('attack-action');
 assert.match(action.text, /одну рукопашную или дистанционную атаку/);
 assert.match(action.text, /«Дополнительной атаки».*несколько атак в рамках того же действия/);

 const attack = get('attack-rolls');
 assert.match(attack.text, /к20.*итог не меньше КД цели/);
 assert.match(attack.text, /Натуральная 1 означает промах.*натуральная 20 даёт критическое попадание/);

 const unseen = get('unseen-attackers-and-targets');
 assert.match(unseen.text, /не видишь цель.*с помехой/);
 assert.match(unseen.text, /цель оказалась в другом месте.*автоматически промахивается.*мастер сообщает только о промахе, не уточняя, верно ли угадано место цели/);
 assert.match(unseen.text, /цель не видит тебя.*с преимуществом/);
 assert.match(unseen.text, /скрыт от её зрения и слуха.*после попадания или промаха/);

 const ranged = get('ranged-attacks-in-close-combat');
 assert.match(ranged.text, /в пределах 5 футов от тебя.*враждебное существо.*видит тебя и не является недееспособным/);
 assert.match(ranged.text, /даже если ты целишься в другого/);
 assert.match(ranged.text, /оружием, заклинанием или другим способом/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ['#page=93', '#page=94', '#page=94', '#page=95']);
});

test('general attack rules are distinct from spell attacks and preserve the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const critical = read('srd51-damage-and-hits-rules.json').entries
  .find(({ id }) => id === 'srd51:2014:mechanic:critical-hits');
 store.catalog.importEntries({ schemaVersion: 1, entries: [critical] }, { apply: true });
 store.catalog.importEntries(read('legacy-2014-spell-targeting-and-areas.json'), { apply: true });
 store.catalog.importEntries(read('legacy-2014-spell-resolution.json'), { apply: true });
 const spellAttack = 'legacy:2014:mechanic:spell-attack-rolls';
 const existing = store.catalog.lookup(query({ id: spellAttack })).entry;
 const before = store.read();

 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 4);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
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
 assert.deepEqual(store.catalog.lookup(query({ id: spellAttack })).entry, existing);
 assert.deepEqual(store.read(), before);
});
