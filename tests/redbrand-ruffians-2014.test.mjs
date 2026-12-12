import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-redbrand-ruffians.json');
const observations = read('redbrand-ruffian-version-observations-2014.json').groups[0].units;
const [original, revised] = validateCatalog(pack);
const shortSwordId = 'srd51:2014:item:shortsword';

test('same-name Redbrand Ruffians keep the mechanics and identity of the two publications', () => {
  const versions = [
    [original, observations[0], 'legacy:2014:monster:lmop-redbrand-ruffian', 14, 11, 14, /2014, с\. 61/],
    [revised, observations[1], 'legacy:2014:monster:pbtso-redbrand-ruffian', 11, 14, 10, /2023, с\. 216/]
  ];
  for (const [card, observation, id, armorClass, str, dex, citation] of versions) {
    assert.equal(card.id, id);
    assert.deepEqual(card.name, { ru: 'Красноклейменный головорез', en: 'Redbrand Ruffian' });
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.url, observation.publishedListing.cardUrl);
    assert.equal(card.source.title, observation.publishedListing.publication);
    assert.equal(card.source.usage, 'original-summary');
    assert.match(card.source.version, citation);
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(card.monster, {
      size: 'medium', type: 'humanoid', armorClass, hitPoints: 16, speed: { walk: 30 },
      abilities: { str, dex, con: 12, int: 9, wis: 9, cha: 11 }, challenge: '1/2', xp: 100
    });
    assert.match(card.text, /Запугивание \+2, пассивное Восприятие 9\. Говорит на Общем\./);
    assert.match(card.text, /\+4 к попаданию по одной цели в пределах 5 футов.*5 \(1к6 \+ 2\) колющего/);
  }
  assert.match(original.text, /гуманоид \(человек\), нейтрально-злой/);
  assert.match(original.text, /Мультиатака позволяет провести две рукопашные атаки/);
  assert.match(revised.text, /гуманоид, обычно нейтрально-злой.*Бонус мастерства \+2/);
  assert.doesNotMatch(revised.text, /человек|мультиатака/i);
});

test('both entries can be found by either language and selected by source after a repeated install', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const firstInstall = writer.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(firstInstall.added, 3);
  assert.deepEqual(firstInstall.bundledLinks, [shortSwordId]);
  assert.equal(writer.importEntries(pack, { apply: true, withBundledLinks: true }).unchanged, 2);

  for (const q of Object.values(original.name)) {
    const params = new URLSearchParams({ q, kind: 'monster', movement: 'walk', challenge: '1/2' });
    assert.deepEqual(reader.search(params).entries.map(({ id }) => id).sort(), [original.id, revised.id]);
    for (const card of [original, revised]) {
      params.set('source', card.source.title);
      assert.deepEqual(reader.search(params).entries, [card]);
      const { entry, related } = reader.lookup(new URLSearchParams({ id: card.id }));
      assert.deepEqual(entry, card);
      assert.deepEqual(related.map(({ id }) => id), [shortSwordId]);
    }
  }
});
