
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageFile = read('legacy-2014-spelljammer-wildspace.json');
const cards = validateCatalog(packageFile);

test('the Wildspace previews separate breathing, contact gravity and piloting', () => {
  const [air, gravity, piloting] = cards;
  assert.equal(air.source.url, 'https://www.dndbeyond.com/posts/1238-the-spelljammers-guide-to-wildspace-in-dungeons');
  assert.equal(gravity.source.url, air.source.url);
  assert.equal(piloting.source.url, 'https://www.dndbeyond.com/posts/1285-building-your-character-to-survive-spelljammer');
  assert.match(air.text, /из пригодной для дыхания атмосферы в Дикий космос.*на 1 минуту.*запас иссякнет.*1 \+ модификатор Телосложения минут, минимум 30 секунд/);
  assert.match(air.text, /непереполненному судну.*120 дней.*испортиться раньше.*Отравление.*120 дней после порчи.*удушье/);
  assert.match(air.text, /пересечении воздушных оболочек больший корабль определяет качество/);
  assert.match(gravity.text, /вдоль горизонтальной оси судна.*корабля соприкасаются.*бо́льшим числом хитов.*пересечения воздушных оболочек для этого недостаточно/);
  assert.match(gravity.text, /к её заднему краю, против движения корабля.*10 футов в минуту/);
  assert.match(piloting.text, /Пилот космического корабля — заклинатель.*одну или несколько проверок Телосложения.*с его кораблём.*временно теряет управление/);
  assert.match(piloting.text, /Точную процедуру дуэли и срок потери управления сверяй по книге/);
  assert.ok(cards.every(isReviewedCatalogEntry));
});

test('each Wildspace note is readable by either name with unchanged old references', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  const spells = [
    read('legacy-2014-second-circle-summaries.json').entries[0],
    read('legacy-2014-fifth-circle-summaries.json').entries[0]
  ];
  catalog.importEntries({ schemaVersion: 1, entries: spells }, { apply: true, withBundledLinks: true });
  const previous = read('legacy-2014-spelljammer-action-speed-errata.json');
  catalog.importEntries(previous, { apply: true, withBundledLinks: true });
  const snapshot = store.read();
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const previousIds = [...spells, ...previous.entries].map(card => card.id);
  const old = previousIds.map(lookup);

  assert.equal(catalog.importEntries(packageFile, { apply: true, withBundledLinks: true }).added, 3);
  assert.equal(catalog.importEntries(packageFile, { apply: true }).unchanged, 3);
  for (const card of cards) {
    const found = lookup(card.id);
    assert.deepEqual(found.entry, card);
    assert.deepEqual(found.related.map(({ id }) => id), card.links);
    for (const { id } of found.related) assert.ok(isReviewedCatalogEntry(lookup(id).entry));
    for (const q of Object.values(card.name)) {
      const result = catalog.search(new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'exploration', q }));
      assert.ok(result.entries.some(({ id }) => id === card.id));
    }
  }
  assert.deepEqual(previousIds.map(lookup), old);
  assert.deepEqual(spells.map(({ id }) => lookup(id).entry.spell.level), [2, 5]);
  assert.deepEqual(store.read(), snapshot);
  assert.deepEqual(store.history(), []);
});
