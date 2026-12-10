import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-flameskull.json', import.meta.url), 'utf8'));
const [card] = pack.entries;
const spells = [
  ['mage-hand', 0], ['magic-missile', 1], ['shield', 1], ['blur', 2],
  ['flaming-sphere', 2], ['fireball', 3], ['dispel-magic', 3], ['remove-curse', 3],
];
const spellId = slug => 'srd51:2014:spell:' + slug;
const filters = { kind: 'monster', monsterType: 'undead', size: 'tiny', challengeMin: '4', challengeMax: '4' };

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  return store;
}

test('the 2014 Flameskull is a reviewed optional card with the printed stat block', t => {
  const store = fixture(t);
  const { catalog } = store;
  const before = store.read();
  const exportSnapshot = () => ({ ...store.exportActive(15), exportedAt: null });
  const beforeExport = exportSnapshot();
  const [clean] = validateCatalog(pack);
  assert.equal(isReviewedCatalogEntry(clean), true);
  assert.equal(clean.source.usage, 'original-summary');
  assert.match(clean.source.url, /DnD_BasicRules_2018\.pdf#page=127$/);
  assert.deepEqual(clean.monster, {
    size: 'tiny', type: 'undead', armorClass: 13, hitPoints: 40,
    speed: { walk: 0, fly: 40 }, abilities: { str: 1, dex: 17, con: 14, int: 16, wis: 10, cha: 11 },
    challenge: '4', xp: 1100,
  });
  assert.match(clean.text, /через час/);
  assert.match(clean.text, /святая вода, «Рассеивание магии» или «Снятие проклятия»/);
  assert.match(clean.text, /Соматические и материальные компоненты не требуются/);
  assert.match(clean.text, /двух огненных лучей/);
  const { total } = catalog.coverage();
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true }).added, 1);
  assert.equal(catalog.coverage().total, total);
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true, apply: true }).added, 1);
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true, apply: true }).unchanged, 1);
  assert.equal(catalog.coverage().total, total + 1);
  for (const q of Object.values(card.name)) {
    assert.deepEqual(catalog.search(new URLSearchParams({ ...filters, q })).entries, [clean]);
    assert.deepEqual(catalog.search(new URLSearchParams({ ...filters, q, challengeMin: '5', challengeMax: '5' })).entries, []);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(exportSnapshot(), beforeExport);
});

test('the Flameskull opens its prepared spells and both spell remedies without replacing a reviewed ID', t => {
  const { catalog } = fixture(t);
  catalog.importEntries(pack, { withBundledLinks: true, apply: true });
  const { entry, related } = catalog.lookup(new URLSearchParams({ id: card.id }));
  assert.deepEqual(related.map(link => link.id).sort(), spells.map(([slug]) => spellId(slug)).sort());
  for (const [slug, level] of spells) {
    const { entry: linked } = catalog.lookup(new URLSearchParams({ id: spellId(slug) }));
    assert.equal(linked.spell.level, level);
    assert.ok(linked.text.trim());
  }
  const personal = { ...entry, source: { ...entry.source, usage: 'personal' }, text: 'Ручной вариант.' };
  assert.equal(isReviewedCatalogEntry(personal), false);
  assert.throws(() => catalog.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true }), { status: 409 });
  assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, entry);
});
