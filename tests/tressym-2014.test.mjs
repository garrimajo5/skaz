import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tressym.json', import.meta.url), 'utf8'));
const [card] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const familiar = 'srd51:2014:spell:find-familiar';
const poisoned = 'srd51:2014:mechanic:poisoned';

test('the corrected 2014 Tressym is a reviewed optional creature and leaves the familiar spell intact', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const baseFamiliar = lookup(catalog, familiar);
  const oldGame = store.read();
  assert.ok(isReviewedCatalogEntry(card));
  assert.equal(card.source.usage, 'original-summary');
  assert.match(card.source.version, /SKT 2\.0/);
  assert.deepEqual(card.monster, {
    size: 'tiny', type: 'monstrosity', armorClass: 12, hitPoints: 5,
    speed: { walk: 40, climb: 30, fly: 40 },
    abilities: { str: 3, dex: 15, con: 10, int: 11, wis: 12, cha: 12 },
    challenge: '0', xp: 10,
  });
  assert.match(card.text, /С разрешения мастера.*вместо кошки/);
  assert.match(card.text, /запрет на атаку/);
  assert.match(card.text, /Магическая невидимость в пределах 60 футов/);
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true }).added, 1);
  assert.throws(() => lookup(catalog, card.id), { status: 404 });
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true, apply: true }).added, 1);
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true, apply: true }).unchanged, 1);
  assert.deepEqual(lookup(catalog, card.id).related.map(link => link.id), [poisoned, familiar]);
  for (const q of Object.values(card.name)) {
    assert.deepEqual(catalog.search(new URLSearchParams({kind:'monster',monsterType:'monstrosity',q})).entries,[card]);
    assert.deepEqual(catalog.search(new URLSearchParams({kind:'monster',monsterType:'beast',q})).entries,[]);
  }
  assert.deepEqual(lookup(catalog, familiar), baseFamiliar);
  assert.deepEqual(store.read(), oldGame);
  const oldPrint = {...card, monster:{...card.monster,type:'beast'}};
  assert.equal(isReviewedCatalogEntry(oldPrint), false);
  assert.throws(() => catalog.importEntries({schemaVersion:1,entries:[oldPrint]},{apply:true}),{status:409});
});

test('the ten additions to the 2016 chapter spellbook remain usable with their standard levels', () => {
  const spells = new Map(validateCatalog(bundledCatalog().bundle).filter(entry => entry.kind==='spell').map(entry => [entry.id,entry]));
  for (const [slug,level] of [
    ['arcane-eye',4],['continual-flame',2],['fire-shield',4],['hypnotic-pattern',3],
    ['mage-armor',1],['mirror-image',2],['misty-step',2],['modify-memory',5],['shatter',2],['slow',3],
  ]) {
    const entry=spells.get('srd51:2014:spell:'+slug);
    assert.ok(isReviewedCatalogEntry(entry));
    assert.equal(entry.spell.level,level);
    assert.ok(entry.text.trim());
  }
  // Zephyros's replacement action applies the one-action timing to his stat block.
  assert.equal(spells.get('srd51:2014:spell:contact-other-plane').spell.castingTime,'1 минута');
});
