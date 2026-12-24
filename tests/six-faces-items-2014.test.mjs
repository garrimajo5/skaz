import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-six-faces-items');
const [book, cloth] = validateCatalog(pack);
const phb = read('phb-2014-spell-summaries-2-5');
const linkedSpells = [
  ['srd51:2014:spell:illusory-script', 1], ['phb:2014:spell:phantasmal-force', 2],
  ['srd51:2014:spell:hypnotic-pattern', 3], ['srd51:2014:spell:phantasmal-killer', 4],
  ['srd51:2014:spell:creation', 5], ['srd51:2014:spell:darkness', 2],
];
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(pack, { withBundledLinks: true, apply });

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  return store;
}

test('the 2014 items link to unchanged spells and install only when the reviewed dependencies are present', t => {
  const { catalog } = fixture(t);
  const originalTotal = catalog.coverage().total;
  assert.throws(() => install(catalog, true), { status: 422 });
  assert.equal(catalog.coverage().total, originalTotal);
  assert.throws(() => lookup(catalog, cloth.id), { status: 404 });

  catalog.importEntries(phb, { apply: true });
  const spells = linkedSpells.map(([id]) => lookup(catalog, id).entry);
  const before = catalog.coverage().total;
  assert.equal(install(catalog, false).added, 2);
  assert.equal(catalog.coverage().total, before);
  assert.equal(install(catalog, true).added, 2);
  assert.equal(install(catalog, true).unchanged, 2);
  assert.equal(catalog.coverage().total, before + 2);

  for (const card of [book, cloth]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.source.usage, 'original-summary');
    assert.match(card.source.url, /DRA21_sixfacesdeath\.pdf#page=47$/);
    for (const q of Object.values(card.name)) {
      const results = catalog.search(new URLSearchParams({ q, kind: 'item', rarity: 'legendary', attunement: 'true' }));
      assert.deepEqual(results.entries, [card]);
    }
    assert.deepEqual(lookup(catalog, card.id).related.map(({ id }) => id), card.links);
  }
  assert.equal(book.item.charges.max, 8);
  assert.match(book.item.charges.recharge, /рассвете.*1к4 \+ 4/);
  assert.match(book.text, /Мудрости СЛ 17/);
  assert.match(book.text, /48 часов за 7 дней.*Харизмы СЛ 17/);
  assert.match(book.text, /Действием используй заклинание из книги, СЛ 17/);
  assert.equal(cloth.item.charges, undefined);
  assert.match(cloth.text, /высотой 100 футов и диаметром 1000 футов. Платок находится в центре цилиндра/);
  assert.match(cloth.text, /пока кто-нибудь не поднимет платок/);
  assert.match(cloth.text, /Туман исчезает, когда существо забирает платок/);
  assert.equal(spells[0].spell.castingTime, '1 минута');
  assert.equal(spells[4].spell.castingTime, '1 минута');
  linkedSpells.forEach(([id,level], index) => {
    const current = lookup(catalog, id).entry;
    assert.equal(current.spell.level, level);
    assert.deepEqual(current, spells[index]);
  });
});

test('manual book charges preserve the hero and spellbook, and transfer through v15', t => {
  const store = fixture(t);
  store.catalog.importEntries(phb, { apply: true });
  install(store.catalog, true);
  const original = store.read();
  const previousBook = store.spellbook().entries;
  const command = (fields) => ({
    mutationId: randomUUID(), expectedRevision: store.read().revision, characterId: original.context.characterId,
    catalogId: book.id, ...fields,
  });
  const count = () => store.inventory().entries.find(entry => entry.catalogId === book.id).chargeCounts;

  store.addInventory(command({ quantity: 1 }));
  store.addInventory(command({ catalogId: cloth.id, quantity: 1 }));
  assert.equal(count(), undefined);
  assert.throws(() => store.changeCharges(command({ unit: 0, operation: 'spend', amount: 5 })), { status: 422 });
  store.changeCharges(command({ unit: 0, operation: 'set', amount: 8 }));
  const spend = command({ unit: 0, operation: 'spend', amount: 5 });
  store.changeCharges(spend);
  assert.deepEqual(count(), [3]);
  assert.equal(store.changeCharges(spend).replayed, true);
  store.changeCharges(command({ unit: 0, operation: 'recover', amount: 5 }));
  assert.deepEqual(count(), [8]);
  store.changeCharges(command({ unit: 0, operation: 'spend', amount: 1 }));
  assert.deepEqual(count(), [7]);
  assert.deepEqual(store.read().state, original.state);
  assert.deepEqual(store.spellbook().entries, previousBook);

  const target = openStore(':memory:');
  t.after(() => target.close());
  target.importActive({
    mutationId: randomUUID(), expectedRevision: target.read().revision, destination: 'new-campaign', file: store.exportActive(15),
  });
  assert.deepEqual(target.inventory().entries, store.inventory().entries);
  assert.deepEqual(target.spellbook().entries, previousBook);
  assert.equal(target.inventory().entries.find(entry => entry.catalogId === cloth.id).chargeCounts, undefined);
});

test('the six appendix items and both copies of the book survive a v17 transfer together', t => {
  const store = fixture(t);
  store.catalog.importEntries(phb, { apply: true });
  const entries = reviewedSupplementalReferences().filter(card =>
    card.kind === 'item' && card.source.url.split('#')[0] === 'https://media.wizards.com/2018/dnd/dragon/21/DRA21_sixfacesdeath.pdf');
  const appendix = { schemaVersion: 1, entries };
  const expected = [
    'amulet-of-the-styx', 'book-of-patterns', 'censer-of-blood',
    'handkerchief-of-darkness', 'merrenoloths-oar', 'pixel-glasses',
  ].map(slug => 'legacy:2014:item:' + slug);
  assert.deepEqual(appendix.entries.map(card => card.id).sort(), expected);
  store.catalog.importEntries(appendix, { withBundledLinks: true, apply: true });
  const command = fields => {
    const { revision, context } = store.read();
    return { mutationId: randomUUID(), expectedRevision: revision, characterId: context.characterId, ...fields };
  };
  for (const catalogId of expected) {
    store.addInventory(command({ catalogId, quantity: catalogId === book.id ? 2 : 1 }));
  }
  const set = (unit, amount) => store.changeCharges(command({ catalogId: book.id, unit, operation: 'set', amount }));
  set(0, 0);
  set(1, 8);
  const spend = command({ catalogId: book.id, unit: 1, operation: 'spend', amount: 5 });
  store.changeCharges(spend);
  assert.equal(store.changeCharges(spend).replayed, true);

  const target = openStore(':memory:');
  t.after(() => target.close());
  const file = store.exportActive(17);
  assert.equal(file.schemaVersion, 17);
  target.importActive({
    mutationId: randomUUID(), expectedRevision: target.read().revision, destination: 'new-campaign', file,
  });
  const inventory = target.inventory().entries;
  assert.deepEqual(inventory, store.inventory().entries);
  assert.deepEqual(inventory.find(row => row.catalogId === book.id).chargeCounts, [0, 3]);
  let links = 0;
  for (const id of expected) {
    const original = lookup(store.catalog, id);
    const copy = lookup(target.catalog, id);
    links += copy.related.length;
    assert.deepEqual(copy.entry, original.entry);
    assert.ok(isReviewedCatalogEntry(copy.entry));
    assert.deepEqual(copy.related.map(card => card.id), original.entry.links);
  }
  assert.equal(links, 18);
  const censer = lookup(target.catalog, 'legacy:2014:item:censer-of-blood');
  assert.ok(censer.related.some(card => card.id === 'legacy:2014:monster:vampiric-mist'));

  const { revision, context } = target.read();
  target.changeCharges({
    mutationId: randomUUID(), expectedRevision: revision, characterId: context.characterId,
    catalogId: book.id, unit: 0, operation: 'recover', amount: 5,
  });
  const charges = game => game.inventory().entries.find(row => row.catalogId === book.id).chargeCounts;
  assert.deepEqual(charges(target), [5, 3]);
  assert.deepEqual(charges(store), [0, 3]);
});
