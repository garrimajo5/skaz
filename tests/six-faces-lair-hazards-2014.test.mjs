import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-lair-hazards.json', import.meta.url), 'utf8'));
const [alkilith, balhannoth, bulezau, flower] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, input = pack) => catalog.importEntries(input, { apply: true, withBundledLinks: true });

test('all four 2018 creatures open their unchanged ordinary cards after import and exact repeat', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const links = [...new Set(pack.entries.flatMap(card => card.links))];
  const ordinary = new Map(links.map(id => [id, lookup(reader, id)]));
  assert.equal(install(writer).added, 4);
  assert.equal(install(writer).unchanged, 4);
  for (const entry of [alkilith, balhannoth, bulezau, flower]) {
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(lookup(reader, entry.id).related.map(({ id }) => id), entry.links);
    for (const q of Object.values(entry.name)) {
      const filters = new URLSearchParams({ q, kind: 'monster', monsterType: entry.monster.type, challenge: entry.monster.challenge });
      assert.deepEqual(reader.search(filters).entries, [entry]);
    }
  }
  for (const [id, card] of ordinary) assert.deepEqual(lookup(reader, id), card);
});

test('the 2018 creature effects distinguish the triggering rules and summons', () => {
  assert.match(alkilith.text, /При провале на 5 и больше вместо помехи действует «Смятение» на 1 минуту.*не требуется концентрация/);
  assert.match(balhannoth.text, /до двух ударов щупальцами либо до четырёх.*СЛ освобождения 15.*к балханноту на расстояние до 5 футов.*Всего щупалец четыре/);
  assert.match(balhannoth.text, /В бою в собственном логове на инициативе 20.*нельзя применять два раунда подряд.*квадратный участок вокруг себя.*за 10 минут.*до гибели балханнота/);
  assert.match(balhannoth.text, /в пределах 500 футов.*Мудрости СЛ 16.*невидимым только для цели на 1 минуту/);
  assert.match(bulezau.text, /одного или нескольких булезау.*1к6 некротического урона и ещё 1 за каждого/);
  assert.match(bulezau.text, /против болезни.*Каждые 24 часа.*максимум хитов уменьшается на 4 \(1к8\)/);
  assert.match(flower.text, /1к6 \+ 3 тела гуманоидов, вместимость 9/);
  assert.match(flower.text, /выбросив снаряжение в своё пространство. Тело исчезает целиком/);
  assert.match(flower.text, /Зомби получает ход сразу после цветка по инициативе.*союзник, действует самостоятельно/);
  assert.match(flower.text, /Иммунитет к яду или отравлению даёт автоматический успех.*всех трупных цветков на 24 часа/);
  for (const entry of [alkilith, balhannoth, bulezau, flower]) assert.doesNotMatch(entry.text, /Варго|Стикс|пикселиз/i);
});
