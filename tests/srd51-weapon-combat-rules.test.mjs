import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-weapon-combat-rules.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('weapon combat references distinguish the three SRD rules and their exceptions', () => {
 const twoWeapons = get('two-weapon-fighting');
 assert.match(twoWeapons.text, /действия «Атака».*лёгким рукопашным оружием в одной руке.*бонусным действием.*другим лёгким рукопашным оружием в другой руке/);
 assert.match(twoWeapons.text, /К урону бонусной атаки.*только если он отрицательный/);
 assert.match(twoWeapons.text, /«метательное».*броском этого оружия/);

 const knockout = get('knocking-a-creature-out');
 assert.match(knockout.text, /рукопашная атака снижает хиты существа до 0/);
 assert.match(knockout.text, /в момент нанесения урона/);
 assert.match(knockout.text, /0 хитов.*без сознания и стабильна/);

 const underwater = get('underwater-combat');
 assert.match(underwater.text, /Рукопашная атака оружием.*Без скорости плавания, природной или полученной магией.*с помехой.*кинжал, [^,]+, короткий меч, копьё и трезубец/);
 assert.match(underwater.text, /за пределами нормальной дистанции автоматически промахивается/);
 assert.match(underwater.text, /В пределах нормальной дистанции.*с помехой.*арбалет, сеть/);
 assert.match(underwater.text, /полностью погружённые в воду.*сопротивление урону огнём/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash), ['#page=95', '#page=98', '#page=99']);
});

test('each combat guide has unique bilingual discovery and opens reviewed related entries', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const ammunitionIds = [
  'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition',
  'legacy:2014:mechanic:ammunition-one-handed-loading',
 ];
 const ammunition = reviewedSupplementalReferences().filter(({ id }) => ammunitionIds.includes(id));
 assert.equal(ammunition.length, 2);
 store.catalog.importEntries({ schemaVersion: 1, entries: ammunition }, { apply: true });
 store.catalog.importEntries(read('srd51-ordinary-weapon-rules.json'), { apply: true });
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
