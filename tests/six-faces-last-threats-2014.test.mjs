import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-last-threats.json', import.meta.url), 'utf8'));
const [allip, skullLord, steelPredator] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

test('all three original creatures and their dependencies are visible after exact repeat', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const links = [...new Set(pack.entries.flatMap(card => card.links))];
  const ordinary = new Map(links.map(id => [id, lookup(reader, id)]));
  const options = { apply: true, withBundledLinks: true };
  assert.equal(writer.importEntries(pack, options).added, 3);
  assert.equal(writer.importEntries(pack, options).unchanged, 3);
  for (const entry of [allip, skullLord, steelPredator]) {
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(lookup(reader, entry.id).related.map(({ id }) => id), entry.links);
    for (const q of Object.values(entry.name)) {
      const filters = new URLSearchParams({ q, kind: 'monster', monsterType: entry.monster.type, challenge: entry.monster.challenge });
      assert.deepEqual(reader.search(filters).entries, [entry]);
    }
  }
  assert.equal(skullLord.links.filter(id => id.includes(':spell:')).length, 19);
  assert.deepEqual(skullLord.links.filter(id => id.includes(':monster:')), ['srd51:2014:monster:skeleton', 'srd51:2014:monster:zombie']);
  for (const [id, card] of ordinary) assert.deepEqual(lookup(reader, id), card);
});

test('the 2018 combat differences stay with each creature instead of the encounter', () => {
  assert.deepEqual(allip.monster.speed, { walk: 0, fly: 40 });
  assert.match(allip.text, /до трёх видимых существ в пределах 60 футов.*тратит реакцию.*Конструкты и нежить/);
  assert.match(allip.text, /восстановление на 6.*слышащее аллипа существо в пределах 30 футов.*до конца следующего хода цели/);
  assert.equal(skullLord.monster.hitPoints, 105);
  assert.match(skullLord.text, /7-го \(1\): «Перст смерти»/);
  assert.match(skullLord.text, /Запас 3 восстанавливается в начале своего хода.*суммарно до пяти.*бросают инициативу/);
  assert.equal(steelPredator.monster.armorClass, 20);
  assert.match(steelPredator.text, /«Дверь в пространстве» и «Уход в иной мир» только на себя, по 3 раза в день каждое/);
  assert.match(steelPredator.text, /в 60-футовом конусе.*СЛ 19.*роняют всё из рук.*ошеломлены на 1 минуту.*половину урона/);
  for (const entry of [allip, skullLord, steelPredator]) assert.doesNotMatch(entry.text, /Варго|Стикс|пикселиз/i);
});
