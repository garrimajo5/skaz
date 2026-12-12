import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-changeling-satyr-shifter.json');
const cards = validateCatalog(pack);
const [changeling, satyr, shifter] = cards;

test('MotM shape changes, spell resistance and all four shifting variants preserve the printed boundaries', () => {
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['10', '29', '32']);
  assert.deepEqual(cards.map(({ source }) => source.url), [
    'https://www.dndbeyond.com/species/1026382-changeling',
    'https://www.dndbeyond.com/species/1026399-satyr',
    'https://www.dndbeyond.com/species/1026402-shifter'
  ]);
  assert.ok(cards.every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));
  assert.match(changeling.text, /двумя навыками из пяти.*Обман, Проницательность, Запугивание, Выступление или Убеждение/);
  assert.match(changeling.text, /Действием можешь изменить внешность и голос.*менять размер между Средним и Маленьким.*Остальные игровые показатели сохраняются.*нужно прежде его видеть.*расположение конечностей/);
  assert.match(changeling.text, /Одежда и снаряжение сохраняют прежний вид.*до смерти.*действием/);
  assert.match(satyr.text, /ходьбы 35 футов.*безоружные удары.*1к6 \+ модификатор Силы дробящего урона/);
  assert.match(satyr.text, /преимущество на спасброски против заклинаний.*в длину или высоту, в том числе с места.*к8 футов.*расходует движение/);
  assert.match(satyr.text, /Выступлением, Убеждением и одним музыкальным инструментом/);
  assert.match(shifter.text, /Бонусным действием.*1 минуту.*при смерти.*бонусным действием.*удвоенному бонусу мастерства.*Количество применений равно бонусу мастерства.*после продолжительного отдыха/);
  assert.match(shifter.text, /одно свойство формы при выборе перевёртыша.*Beasthide.*1к6 к временным хитам.*\+1 к КД/);
  assert.match(shifter.text, /Longtooth.*при превращении и бонусным действием в другие свои ходы.*1к6 \+ модификатор Силы колющего урона/);
  assert.match(shifter.text, /Swiftstride.*на 10 футов.*Пока форма действует.*заканчивает ход в пределах 5 футов.*реакцией.*до 10 футов.*не провоцирует атак по возможности/);
  assert.match(shifter.text, /Wildhunt.*преимущество на проверки Мудрости.*Пока форма действует.*нет состояния «Недееспособность».*в пределах 30 футов.*не могут атаковать тебя с преимуществом/);
});

test('three reviewed MotM cards resolve common links while keeping the observed older editions separate', t => {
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
  const groups = read('effective-m0-review-2014.json').identityGroups;
  for (const [name, ids] of [
    ['changeling', ['dndsu:multiverse:race:283', 'dndsu:race:170']],
    ['satyr', ['dndsu:multiverse:race:303', 'dndsu:race:182']],
    ['shifter', ['dndsu:multiverse:race:306', 'dndsu:race:186']]
  ]) {
    const group = groups.find(({ section, comparisonKey }) => section === 'race' && comparisonKey === name);
    assert.deepEqual(group.members.map(({ id }) => id), ids);
    assert.equal(group.accepted, false);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
