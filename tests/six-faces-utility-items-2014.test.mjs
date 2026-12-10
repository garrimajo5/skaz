import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-utility-items.json', import.meta.url), 'utf8'));
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-10/six-faces-censer.json', import.meta.url), 'utf8'));
const originalPack = { ...pack, entries: pack.entries.map(entry => entry.id === prior.entries[0].id ? prior.entries[0] : entry) };
const [amulet, censer, oar, glasses] = validateCatalog(originalPack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(originalPack, { withBundledLinks: true, apply });

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  return store;
}

test('the last four Six Faces items retain reviewed details, filters and related rules', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  const initial = catalog.coverage().total;
  assert.equal(install(catalog, false).added, 4);
  assert.equal(catalog.coverage().total, initial);
  assert.equal(install(catalog, true).added, 4);
  assert.equal(install(catalog, true).unchanged, 4);
  assert.equal(catalog.coverage().total, initial + 4);

  const protectedCatalog = createCatalog(db, { visible: isReviewedCatalogEntry });
  for (const card of [amulet, censer, oar, glasses]) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const results = protectedCatalog.search(new URLSearchParams({
        q, kind: 'item', itemType: card.item.type, rarity: card.item.rarity, attunement: String(card.item.attunement),
      }));
      assert.deepEqual(results.entries, [card]);
    }
    const detail = lookup(protectedCatalog, card.id);
    assert.deepEqual(detail.related.map(({ id }) => id), card.links);
    assert.equal(detail.entry.item.charges, undefined);
  }

  assert.equal(amulet.item.attunement, false);
  assert.match(amulet.text, /иммунитет к проклятию пикселизации/);
  assert.match(amulet.text, /один навык или один набор инструментов, которым ещё не владеешь/);
  assert.match(amulet.text, /до конца следующего продолжительного отдыха/);
  assert.match(censer.text, /точное местоположение.*60 футов.*хиты ниже максимума/);
  assert.match(censer.text, /один уровень истощения.*10 футов.*1к6 вампирических туманов.*солнечном свету.*до пяти уровней истощения/);
  assert.match(censer.text, /уничтожения, твоей смерти или пока ты не отпустишь его бонусным действием/);
  assert.equal(oar.item.type, 'weapon');
  assert.match(oar.source.version, /с\. 47–48/);
  assert.match(oar.text, /Бонусным действием.*глубину.*расстояние и направление до ближайшей суши/);
  assert.match(oar.text, /1к12 колющего урона, досягаемость 10 футов.*в пределах 5 футов.*помехой.*плавсредстве.*одной рукой/);
  assert.match(glasses.text, /Настройка передаёт проклятие.*помехой все спасброски/);
  assert.match(glasses.text, /изнутри наружу.*глаза немедленно превращаются в твёрдые кубы.*скрывать проклятие/);
});

test('inventory and campaign transfer preserve the four items without applying their rules', t => {
  const store = fixture(t);
  install(store.catalog, true);
  const original = store.read();
  const spellbook = store.spellbook().entries;

  for (const card of [amulet, censer, oar, glasses]) {
    store.addInventory({
      mutationId: randomUUID(), expectedRevision: store.read().revision, characterId: original.context.characterId,
      catalogId: card.id, quantity: 1,
    });
  }
  assert.equal(store.inventory().entries.length, 4);
  for (const entry of store.inventory().entries) {
    const card = [amulet, censer, oar, glasses].find(({ id }) => id === entry.catalogId);
    assert.deepEqual(entry, { catalogId: card.id, quantity: 1, entry: card });
  }
  assert.deepEqual(store.read().state, original.state);
  assert.deepEqual(store.spellbook().entries, spellbook);

  const target = openStore(':memory:');
  t.after(() => target.close());
  target.importActive({
    mutationId: randomUUID(), expectedRevision: target.read().revision, destination: 'new-campaign', file: store.exportActive(15),
  });
  assert.deepEqual(target.inventory().entries, store.inventory().entries);
  assert.deepEqual(target.read().state, original.state);
  assert.deepEqual(target.spellbook().entries, spellbook);
});
