import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-minecraft-creatures-battle.json');
const inventory = read('minecraft-source-units-2014.json');
const [blaze, creeper] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const efreetiId = 'srd51:2014:monster:efreeti';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('the revised Creeper keeps its lightning charge but deals force damage, and Blaze preserves vertical-only flight', () => {
  assert.deepEqual(blaze.monster, {size:'medium',type:'elemental',armorClass:13,hitPoints:75,speed:{walk:20,fly:20},abilities:{str:16,dex:17,con:16,int:6,wis:10,cha:7},challenge:'5',xp:1800});
  assert.deepEqual(creeper.monster, {size:'medium',type:'monstrosity',armorClass:12,hitPoints:19,speed:{walk:30},abilities:{str:10,dex:11,con:14,int:6,wis:8,cha:3},challenge:'1/2',xp:100});
  assert.equal(new Set(inventory.reviewedSummaries.map(({ canonicalId }) => canonicalId)).size, inventory.reviewedSummaries.length);
  for (const [card, expectedPage] of [[blaze, 3], [creeper, 4]]) {
    const witness = inventory.reviewedSummaries.find(({ canonicalId }) => canonicalId === card.id);
    assert.ok(witness);
    assert.deepEqual(witness.pages, { original: expectedPage, revised: expectedPage });
    assert.equal(card.source.url, inventory.revisedSourceUrl + '#page=' + expectedPage);
    assert.equal(inventory.records.find(({ observationId }) => observationId === witness.observationId).nameEn, card.name.en);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(isReviewedCatalogEntry(card));
  }
  const creepEvidence = inventory.reviewedSummaries.find(({ canonicalId }) => canonicalId === creeper.id);
  assert.equal(creepEvidence.factsMatch, false);
  assert.deepEqual(creepEvidence.editionDifference, {
    field: 'destruction.damage.type', original: 'lightning', revised: 'force', selected: 'revised',
  });
  assert.match(creeper.text, /Электрический урон заряжает Крипера на минуту/);
  assert.match(creeper.text, /в начале следующего хода.*20 футов огибает углы.*СЛ 12.*Урон силовым полем.*14 \(4к6\) плюс 7 \(2к6\).*половину от общей суммы.*21 \(6к6\)/);
  assert.match(creeper.text, /0 хитов именно от взрыва заряженного Крипера/);
  assert.match(creeper.text, /в пределах 60 футов от видимого существа семейства кошачьих.*своего следующего хода/);
  assert.match(blaze.text, /20 футов только вертикально и может зависать/);
  assert.match(blaze.text, /50%.*100 зм.*Силы СЛ 14.*радиусом 5 футов.*Ловкости СЛ 14/);
  assert.match(blaze.text, /три атаки.*5 футов или дальнобойная до 60 футов.*в конце каждого своего хода.*действием не погасит/);
});

test('both cards can be found with the right filters without changing the existing Efreeti', t => {
  const { writer, reader } = fixture(t);
  const before = lookup(reader, efreetiId);
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(pack).added, 2);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 2);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 2);
  assert.equal(writer.coverage().total, total + 2);
  assert.deepEqual(lookup(reader, efreetiId), before);
  const samePrefix = reader.search(new URLSearchParams({ q: 'Ифрит', kind: 'monster' })).entries;
  assert.deepEqual(new Set(samePrefix.map(({ id }) => id)), new Set([blaze.id, efreetiId]));
  for (const [card, movement] of [[blaze, 'fly'], [creeper, 'walk']]) {
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', movement, challenge: card.monster.challenge });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('movement', 'swim');
      assert.deepEqual(reader.search(params).entries, []);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
});

test('a same-ID personal creature blocks both additions and remains unchanged', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...creeper, text: 'Тестовое правило ведущего для этого крипера.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, personal.id).entry, personal);
  assert.throws(() => lookup(reader, creeper.id), { status: 404 });
  assert.throws(() => lookup(reader, blaze.id), { status: 404 });
});
