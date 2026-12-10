import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-guards.json', import.meta.url), 'utf8'));
const [monodrone, merregon] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(pack, { apply, withBundledLinks: true });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader: createCatalog(db, { visible: isReviewedCatalogEntry }) };
}

test('the 2014 Monodrone and 2018 Merregon are reviewed base creatures and searchable by their exact facts', t => {
  const { writer, reader } = fixture(t);
  const old = writer.coverage().total;
  const overLimit = { schemaVersion: 1, entries: Array.from({ length: 1001 }, (_, index) => ({
    ...monodrone, id: 'legacy:2014:monster:limit-check-' + index,
  })) };
  assert.throws(() => writer.importEntries(overLimit), { status: 422, message: /от 1 до 1000 записей/ });
  assert.equal(install(writer, false).added, 2);
  assert.throws(() => lookup(reader, monodrone.id), { status: 404 });
  assert.equal(install(writer, true).added, 2);
  assert.equal(install(writer, true).unchanged, 2);
  assert.equal(writer.coverage().total, old + 2);

  for (const card of [monodrone, merregon]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(lookup(reader, card.id).entry, card);
    for (const q of Object.values(card.name)) {
      const params = new URLSearchParams({ q, kind: 'monster', monsterType: card.monster.type, challenge: card.monster.challenge });
      assert.deepEqual(reader.search(params).entries, [card]);
      params.set('monsterType', 'beast');
      assert.deepEqual(reader.search(params).entries, []);
    }
  }

  assert.deepEqual(monodrone.monster, {
    size: 'medium', type: 'construct', armorClass: 15, hitPoints: 5, speed: { walk: 30, fly: 30 },
    abilities: { str: 10, dex: 13, con: 12, int: 4, wis: 10, cha: 5 }, challenge: '1/8', xp: 25,
  });
  assert.match(monodrone.text, /истинное зрение 120 футов/i);
  assert.match(monodrone.text, /Метательное копьё.*\+2.*30\/120 футов.*3 \(1к6\)/);
  assert.match(monodrone.source.terms, /monster-manual-2014/);
  assert.doesNotMatch(monodrone.text, /очарован|пикселизац|Безымянн|чтени[ея] мыслей/i);
  assert.deepEqual(merregon.monster, {
    size: 'medium', type: 'fiend', armorClass: 16, hitPoints: 45, speed: { walk: 30 },
    abilities: { str: 18, dex: 14, con: 17, int: 6, wis: 12, cha: 8 }, challenge: '4', xp: 1100,
  });
  assert.match(merregon.text, /от немагических атак, кроме атак посеребрённым оружием/);
  assert.match(merregon.text, /Дважды атакует алебардой.*60 футов.*союзное исчадие.*опасности 6 или выше.*трижды/);
  assert.match(merregon.text, /Тяжёлый арбалет.*\+4.*100\/400 футов.*7 \(1к10 \+ 2\)/);
  assert.match(merregon.text, /Реакцией принимает на себя попадание.*другому исчадию в пределах 5 футов/);
  assert.doesNotMatch(merregon.text, /пикселизир|законно-нейтральн|даёт преимущество на Скрытность/i);
});

test('same-ID personal scene variants block the package without changing any other creature', t => {
  const { writer, reader } = fixture(t);
  const variant = { ...merregon, text: merregon.text + '\n\nЛичный вариант сцены.' };
  writer.importEntries({ schemaVersion: 1, entries: [variant] }, { apply: true });
  const old = writer.coverage().total;
  assert.ok(!isReviewedCatalogEntry(variant));
  assert.throws(() => install(writer, true), { status: 409 });
  assert.equal(writer.coverage().total, old);
  assert.deepEqual(lookup(writer, merregon.id).entry, variant);
  assert.throws(() => lookup(reader, monodrone.id), { status: 404 });
  assert.throws(() => lookup(reader, merregon.id), { status: 404 });
});
