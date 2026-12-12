import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-remaining-four.json');
const cards = validateCatalog(pack);
const [duergar, githyanki, githzerai, yuanTi] = cards;

test('all 33 MotM options have reviewed IDs and the final four preserve distinct spell conditions', () => {
  const ancestryPrefix = 'legacy:2014:mechanic:motm-';
  const roster = [
    'aarakocra', 'aasimar', 'air-genasi', 'bugbear', 'centaur', 'changeling', 'deep-gnome',
    'duergar', 'earth-genasi', 'eladrin', 'fairy', 'firbolg', 'fire-genasi', 'githyanki',
    'githzerai', 'goblin', 'goliath', 'harengon', 'hobgoblin', 'kenku', 'kobold',
    'lizardfolk', 'minotaur', 'orc', 'satyr', 'sea-elf', 'shadar-kai', 'shifter', 'tabaxi',
    'tortle', 'triton', 'water-genasi', 'yuan-ti'
  ];
  const ancestry = reviewedSupplementalReferences().filter(card => card.id.startsWith(ancestryPrefix) &&
    card.id !== ancestryPrefix + 'ancestry-defaults');
  assert.deepEqual(ancestry.map(({ id }) => id.slice(ancestryPrefix.length)).sort(), roster.sort());
  assert.ok(validateCatalog({ schemaVersion: 1, entries: ancestry }).every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['12', '18', '19', '36']);
  assert.deepEqual(cards.map(({ source }) => source.url), [
    'https://www.dndbeyond.com/species/1026384-duergar',
    'https://www.dndbeyond.com/species/1026389-githyanki',
    'https://www.dndbeyond.com/species/1026390-githzerai',
    'https://www.dndbeyond.com/species/1026407-yuan-ti'
  ]);

  assert.match(duergar.text, /Считаешься дварфом.*Тёмное зрение 120 футов/);
  assert.match(duergar.text, /С 3-го уровня.*на себя «Увеличение\/Уменьшение», с 5-го — «Невидимость».*нацеливаются только на тебя.*без материального компонента.*одно отдельное применение.*ячейками подходящего круга/);
  assert.match(duergar.text, /урону ядом.*избежать или снять у себя отравление, очарование или ошеломление/);
  assert.match(githyanki.text, /завершении продолжительного отдыха.*одним навыком.*ещё одно владение оружием или инструментом.*до конца следующего продолжительного отдыха/);
  assert.match(githyanki.text, /рука невидима.*С 3-го уровня.*«Прыжок», с 5-го — «Туманный шаг»/);
  assert.match(githzerai.text, /Сопротивляешься психическому урону.*избежать или снять у себя очарование или испуг/);
  assert.match(githzerai.text, /рука невидима.*С 3-го уровня.*«Щит», с 5-го — «Обнаружение мыслей»/);
  for (const card of [githyanki, githzerai]) {
    assert.match(card.text, /через это свойство все три заклинания обходятся без компонентов.*по одному отдельному применению.*до продолжительного отдыха.*для наложения этих заклинаний через расовое свойство/);
  }
  assert.match(yuanTi.text, /преимущество на спасброски против заклинаний/);
  assert.match(yuanTi.text, /Сопротивляешься урону ядом.*избежать или снять у себя отравление/);
  assert.match(yuanTi.text, /«Ядовитые брызги».*«Дружбу с животными» через это свойство сколько угодно раз, только на змей.*с 3-го уровня.*«Внушение».*один раз до продолжительного отдыха.*ячейками 2-го круга или выше.*через расовое свойство/i);
});

test('the final four resolve ten existing spell IDs without changing prior evidence or game data', t => {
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
  assert.equal(added.added - added.bundledLinks.length, 4);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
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
  const spellIds = [...new Set(cards.flatMap(({ links }) => links.filter(id => id.includes(':spell:'))))];
  assert.equal(spellIds.length, 10);
  assert.ok(spellIds.every(id => lookup(id).entry.kind === 'spell'));
  const records = read('scope-register-2014.json').records;
  for (const sourceId of ['dndsu:multiverse:race:287','dndsu:multiverse:race:292','dndsu:multiverse:race:293','dndsu:multiverse:race:311']) {
    assert.deepEqual(records.find(({ id }) => id === sourceId).sourceIds, ['158']);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
