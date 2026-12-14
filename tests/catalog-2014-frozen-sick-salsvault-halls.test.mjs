import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-halls-and-kitchen.json', import.meta.url), 'utf8'));
const [halls] = validateCatalog(pack);

test('Salsvault distinguishes the rooms, surviving robe and precise attack trigger in the kitchen', () => {
  const rooms = halls.text.split('\n\n');
  assert.deepEqual(rooms.map(room => /^S\d+/u.exec(room)?.[0]), ['S6','S7','S9','S11','S12','S14']);
  assert.match(rooms[0], /Три человеческих зомби.*нападают, заметив/u);
  assert.match(rooms[1], /Под четырьмя кроватями.*В одном сохранилось целое эйорианское одеяние/u);
  assert.match(rooms[2], /Четыре зомби.*замечают незваных гостей.*пусты/u);
  assert.match(rooms[3], /в комнате темно.*герои входят.*четыре оживлённых ножа.*12 хитов \(5к4\).*1\/8 \(25 опыта\).*\+4 и 3 \(1к4 \+ 1\) колющего/u);
  assert.match(rooms[4], /Два человеческих зомби атакуют незваных гостей/u);
  assert.match(rooms[5], /Три человеческих зомби.*если те привлекут их внимание/u);
});

test('the installed room guide has four reviewed links, searches in both languages and keeps the game untouched', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const result = store.catalog.importEntries(pack, { apply:true, withBundledLinks:true });
  assert.ok(result.added >= 1);
  assert.equal(store.catalog.importEntries(pack, { apply:true, withBundledLinks:true }).added, 0);
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-salsvault-halls';
  store.access.apply({ action:'bootstrap-owner', userId, displayName:'Synthetic reader', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-salsvault-halls-window');
  const before = reader.read();
  for (const q of Object.values(halls.name)) {
    const {entries} = reader.catalog.search(new URLSearchParams({q, kind:'mechanic', mechanicCategory:'exploration'}));
    assert.ok(entries.some(entry => entry.id === halls.id));
  }
  const {entry, related} = reader.catalog.lookup(new URLSearchParams({id:halls.id}));
  assert.ok(isReviewedCatalogEntry(entry));
  assert.deepEqual(related.map(link=>link.id).sort(), [
    'srd51:2014:monster:zombie',
    'legacy:2014:monster:wildemount-animated-knife',
    'legacy:2014:mechanic:wildemount-frozen-sick-aeorian-robes',
    'legacy:2014:mechanic:wildemount-frozen-sick-salsvault-layout-and-light',
  ].sort());
  assert.deepEqual(reader.read(), before);
});
