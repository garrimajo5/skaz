import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-weightlessness.json');

test('weightless weapon attacks cover the three exceptions using verified examples', () => {
  const [card] = validateCatalog(packageFile);
  assert.equal(card.mechanic.category, 'combat');
  assert.equal(card.source.url, 'https://www.dndbeyond.com/posts/1285-building-your-character-to-survive-spelljammer');
  assert.match(card.source.version, /с. 21.*Weightlessness.*предпросмотр/);
  assert.match(card.text, /бросок ближней атаки оружием совершается с помехой.*нет ни скорости плавания, ни скорости полёта.*не наносит колющий урон/);
  assert.match(card.text, /удар булавой получает помеху.*укол рапирой не получает помеху от невесомости/);
  assert.match(card.text, /Достаточно скорости плавания или скорости полёта.*Другие причины помехи по-прежнему действуют/);
  assert.match(card.text, /Под водой действуют свои исключения\. Например, рапира не входит в список/);
  assert.ok(isReviewedCatalogEntry(card));
});

test('weightless attacks are searchable and link to unchanged shared rules and weapons', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const spells = [
    read('legacy-2014-second-circle-summaries.json').entries[0],
    read('legacy-2014-fifth-circle-summaries.json').entries[0]
  ];
  catalog.importEntries({ schemaVersion: 1, entries: spells }, { apply: true });
  for (const file of [
    'srd51-ordinary-weapons.json',
    'srd51-weapon-combat-rules.json',
    'srd51-attack-rules.json',
    'srd51-combat-space.json',
    'legacy-2014-spelljammer-action-speed-errata.json',
    'legacy-2014-spelljammer-wildspace.json'
  ]) {
    catalog.importEntries(read(file), { apply: true, withBundledLinks: true });
  }
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const [card] = validateCatalog(packageFile);
  const relatedBefore = card.links.map(lookup);
  const snapshot = store.read();

  assert.equal(catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(catalog.importEntries(packageFile, { apply: true }).unchanged, 1);
  assert.deepEqual(lookup(card.id).entry, card);
  assert.deepEqual(lookup(card.id).related.map(({ id }) => id), card.links);
  for (const previous of relatedBefore) {
    const current = lookup(previous.entry.id);
    assert.deepEqual(current.entry, previous.entry);
    const expected = previous.related.map(({ id }) => id);
    if (previous.entry.id === 'legacy:2014:mechanic:spelljammer-wildspace-gravity') expected.push(card.id);
    assert.deepEqual(current.related.map(({ id }) => id), expected);
  }
  assert.ok(relatedBefore.every(({ entry }) => isReviewedCatalogEntry(entry)));
  for (const q of Object.values(card.name)) {
    const result = catalog.search(new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'combat', q }));
    assert.ok(result.entries.some(({ id }) => id === card.id));
  }
  const underwater = lookup('srd51:2014:mechanic:underwater-combat').entry;
  assert.match(underwater.text, /кинжал, метательное копьё, короткий меч, копьё и трезубец/);
  const mace = lookup('srd51:2014:item:mace').entry;
  const rapier = lookup('srd51:2014:item:rapier').entry;
  assert.equal(mace.item.ordinaryWeapon.damage.type, 'bludgeoning');
  assert.equal(rapier.item.ordinaryWeapon.damage.type, 'piercing');
  assert.deepEqual(store.read(), snapshot);
  assert.deepEqual(store.history(), []);
});
