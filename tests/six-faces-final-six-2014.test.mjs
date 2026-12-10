import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-final-six.json', import.meta.url), 'utf8'));
const [adult, spawn, captain, engine, shadow, diviner] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, input = pack) => catalog.importEntries(input, { apply: true, withBundledLinks: true });

test('last six 2014 entries install and open their ordinary links without replacing existing cards', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const links = [...new Set(pack.entries.flatMap(card => card.links))].filter(id => id !== adult.id);
  const ordinary = new Map(links.map(id => [id, lookup(reader, id)]));
  assert.equal(install(writer).added, 6);
  assert.equal(install(writer).unchanged, 6);
  for (const entry of [adult, spawn, captain, engine, shadow, diviner]) {
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(lookup(reader, entry.id).related.map(({ id }) => id), entry.links);
    for (const q of Object.values(entry.name)) {
      const filters = new URLSearchParams({ q, kind: 'monster', monsterType: entry.monster.type, challenge: entry.monster.challenge });
      assert.deepEqual(reader.search(filters).entries, [entry]);
    }
  }
  assert.equal(diviner.links.length, 24);
  assert.equal(spawn.links[0], adult.id);
  for (const [id, card] of ordinary) assert.deepEqual(lookup(reader, id), card);
});

test('2014 creature reading preserves the corrected stride, age-specific traits, and triggered choices', () => {
  assert.match(adult.text, /неотличима на ощупь.*серой/);
  assert.match(adult.text, /1к4 \+ 1.*120 футов.*1 дюйм/);
  assert.match(adult.text, /Конструкты, слизь, растения и нежить автоматически преуспевают.*к4, к6, к8, к10, к12, к20/);
  assert.doesNotMatch(spawn.text, /двойник|Пожирание воспоминаний/);
  assert.match(captain.text, /видит или слышит капитана, может реакцией.*Уклонение.*Засада/);
  assert.match(captain.text, /Парирование[.] Реакцией получает [+]3 к КД.*видимость нападающего и оружие ближнего боя в руке/);
  assert.match(engine.text, /При успехе его сдвигает в ближайшее место вне траектории машины/);
  assert.doesNotMatch(engine.text, /сдвигает на 5 футов/);
  assert.match(engine.text, /от немагических атак, кроме атак посеребрённым оружием/);
  assert.match(engine.text, /опутано, пока машина остаётся с ним в одном пространстве/);
  assert.match(engine.text, /адское оружие убивает существо, через 1к4 часа.*лемур/);
  assert.match(shadow.text, /Исходная и конечная точки.*Может прыгнуть между атаками оружием/);
  assert.match(shadow.text, /танцор выбирает один дополнительный эффект/);
  assert.match(diviner.text, /Предзнаменование.*может бросить к20.*школы Прорицания 1-го круга или выше/);
  assert.equal(diviner.monster.armorClass, 12);
});
