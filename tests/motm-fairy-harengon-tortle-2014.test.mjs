import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-fairy-harengon-tortle.json');
const cards = validateCatalog(pack);
const [fairy, harengon, tortle] = cards;

test('three MotM references keep the exact printed flight, magic, jump and shell rules', () => {
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['14', '22', '34']);
  assert.deepEqual(cards.map(({ source }) => source.url), [
    'https://www.dndbeyond.com/species/814913-fairy',
    'https://www.dndbeyond.com/species/814914-harengon',
    'https://www.dndbeyond.com/species/1026404-tortle'
  ]);
  assert.ok(cards.every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));

  assert.match(fairy.text, /Скорость полёта равна скорости ходьбы.*среднем или тяжёлом доспехе/);
  assert.match(fairy.text, /«Искусство друидов».*С 3-го уровня.*«Огонь фей», с 5-го — «Увеличение\/Уменьшение».*одно отдельное применение.*до продолжительного отдыха.*ячейками подходящего круга/);
  assert.match(fairy.text, /Интеллект, Мудрость или Харизму/);
  assert.match(harengon.text, /Добавляй бонус мастерства к броскам инициативы.*Внимательностью/);
  assert.match(harengon.text, /При провале спасброска Ловкости.*реакцией бросить к4.*лежишь ничком или твоя скорость равна 0/);
  assert.match(harengon.text, /скорость больше 0.*бонусным действием прыгнуть на 5 футов, умноженные на бонус мастерства.*не провоцирует атак по возможности.*Число применений равно бонусу мастерства.*после продолжительного отдыха/);
  assert.match(tortle.text, /дыхание до 1 часа.*1к6 \+ модификатор Силы рубящего урона/);
  assert.match(tortle.mechanic.effects.join(" "), /задержка дыхания до 1 часа.*преимущество на спасброски Силы и Телосложения, помеха на спасброски Ловкости/);
  assert.match(tortle.text, /базовый КД 17 без модификатора Ловкости.*Лёгкие, средние и тяжёлые доспехи.*Щит добавляет свой обычный бонус/);
  assert.match(tortle.text, /Действием можешь спрятаться.*\+4 к КД.*спасброски Силы и Телосложения.*скорость равна 0 и не может увеличиться.*Ловкости совершаешь с помехой, реакции недоступны.*бонусное действие, чтобы выбраться/);
});

test('the published player entries resolve spell and gear links without rewriting D02 or the game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const feat=read('legacy-2014-setting-feats.json').entries.find(({ id }) =>
    id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion: 1, entries: [feat] }, { apply: true });
  for (const name of ['eepc-other-ancestries', 'motm-ancestry-versions']) {
    store.catalog.importEntries(read('legacy-2014-'+name+'.json'), { apply: true, withBundledLinks: true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const before = store.read();
  const added = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(added.added - added.bundledLinks.length, 3);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
  for (const card of cards) {
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id), card.links);
    for (const q of Object.values(card.name)) {
      const results = store.catalog.search(new URLSearchParams({
        kind: 'mechanic', mechanicCategory: 'exploration', q
      }));
      assert.ok(results.entries.some(({ id }) => id === card.id));
    }
  }
  assert.deepEqual(fairy.links.filter(id => id.includes(':spell:')), [
    'srd51:2014:spell:druidcraft', 'srd51:2014:spell:enlarge-reduce', 'srd51:2014:spell:faerie-fire'
  ]);
  assert.equal(lookup('srd51:2014:item:shield').entry.kind, 'item');
  const groups = read('effective-m0-review-2014.json').identityGroups;
  for (const [name, ids] of [
    ['fairy', ['dndsu:multiverse:race:289', 'dndsu:race:204']],
    ['harengon', ['dndsu:multiverse:race:296', 'dndsu:race:207']],
    ['tortle', ['dndsu:multiverse:race:309', 'dndsu:race:184']]
  ]) {
    const group = groups.find(({ section, comparisonKey }) => section === 'race' && comparisonKey === name);
    assert.deepEqual(group.members.map(({ id }) => id), ids);
    assert.equal(group.accepted, false);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
