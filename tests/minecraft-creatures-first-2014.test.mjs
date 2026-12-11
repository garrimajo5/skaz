import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-minecraft-creatures-first.json');
const inventory = read('minecraft-source-units-2014.json');
const [enderman, wolf] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const baseWolfId = 'srd51:2014:monster:wolf';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('the first two Minecraft cards use the revised publisher pages and preserve their encounter conditions', () => {
  assert.deepEqual(enderman.monster, {size:'medium',type:'aberration',armorClass:14,hitPoints:78,speed:{walk:40},abilities:{str:15,dex:18,con:15,int:10,wis:18,cha:11},challenge:'6',xp:2300});
  assert.deepEqual(wolf.monster, {size:'medium',type:'beast',armorClass:13,hitPoints:11,speed:{walk:40},abilities:{str:12,dex:15,con:12,int:3,wis:12,cha:6},challenge:'1/4',xp:50});
  assert.equal(inventory.reviewedSummaries.length, 2);
  assert.equal(inventory.approvedDenominator, null);
  for (const card of [enderman, wolf]) {
    const witness = inventory.reviewedSummaries.find(({ canonicalId }) => canonicalId === card.id);
    assert.ok(witness);
    assert.ok(witness.factsMatch);
    assert.equal(witness.pages.original, witness.pages.revised);
    assert.equal(card.source.url, inventory.revisedSourceUrl + '#page=' + witness.pages.revised);
    assert.equal(inventory.records.find(({ observationId }) => observationId === witness.observationId).nameEn, card.name.en);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.match(enderman.text, /получает урон или становится целью дальнобойной атаки.*20 футов.*реакция.*атака промахивается.*Недееспособность отключает/);
  assert.match(enderman.text, /тело схлопывается.*1к10.*1–9 останков нет.*На 10.*500 зм.*до 60 футов.*свободном пространстве.*жемчужина исчезает/);
  assert.match(wolf.text, /Восприятие \+5.*пассивное Восприятие 15/);
  assert.match(wolf.text, /дееспособный союзник волка.*5 футов от цели/);
  assert.match(wolf.text, /спасбросок Силы СЛ 11, сбита с ног/);
});

test('both entries work in the bestiary, with no second pearl item or change to the original wolf', t => {
  const { writer, reader } = fixture(t);
  const existingWolf = lookup(reader, baseWolfId);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 2);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 2);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 2);
  assert.equal(writer.coverage().total, total + 2);
  assert.deepEqual(lookup(reader, baseWolfId), existingWolf);
  for (const card of [enderman, wolf]) {
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', movement: 'walk', challenge: card.monster.challenge });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('movement', 'fly');
      assert.deepEqual(reader.search(params).entries, []);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
  assert.deepEqual(reader.search(new URLSearchParams({ q: 'Ender Pearl' })).entries, []);
});

test('the import preserves a personal creature with the same stable ID', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...wolf, text: 'Тестовое правило ведущего для этого волка.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, personal.id).entry, personal);
  assert.throws(() => lookup(reader, wolf.id), { status: 404 });
  assert.throws(() => lookup(reader, enderman.id), { status: 404 });
});
