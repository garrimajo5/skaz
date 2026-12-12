import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-centaur-minotaur.json');
const cards = validateCatalog(pack);
const [centaur, minotaur] = cards;

test('MotM centaur and minotaur keep different charge triggers, targets and damage', () => {
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['9', '27']);
  assert.deepEqual(cards.map(({ source }) => source.url), [
    'https://www.dndbeyond.com/species/1026381-centaur',
    'https://www.dndbeyond.com/species/1026397-minotaur'
  ]);
  assert.ok(cards.every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));

  assert.match(centaur.text, /типа фея.*40 футов.*1к6 \+ модификатор Силы дробящего урона/);
  assert.match(centaur.text, /не меньше 30 футов по прямой к цели.*в тот же ход попал по ней рукопашной атакой оружием.*бонусным действием один раз атаковать ту же цель копытами/);
  assert.match(centaur.text, /переносимого груза и веса для толкания или волочения.*лаза.*нужны руки и ноги.*ещё 4 фута вместо обычного 1/);
  assert.match(minotaur.text, /средний гуманоид.*30 футов.*1к6 \+ модификатор Силы колющего урона/i);
  assert.match(minotaur.text, /действие «Рывок».*не меньше чем на 20 футов.*бонусным действием сделать одну рукопашную атаку рогами/);
  assert.match(minotaur.text, /после попадания.*действия «Атака» в свой ход.*Цель должна быть в пределах 5 футов.*не больше тебя более чем на одну ступень.*спасброска Силы со СЛ 8 \+ бонус мастерства \+ модификатор Силы.*максимум на 10 футов/);
  assert.match(minotaur.text, /направление на север.*Мудрости \(Выживание\) для ориентирования или выслеживания/);
  assert.match(centaur.mechanic.effects.join(" "), /попадание рукопашной атакой оружием в тот же ход.*Сразу затем бонусная атака/);
  assert.match(minotaur.mechanic.effects.join(" "), /не меньше 20 футов в свой ход.*Сразу затем.*сразу после попадания рукопашной атакой в составе действия «Атака»/);
});

test('both creature rules resolve common links while leaving the bestiary and game separate', t => {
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
  const common = ['centaur', 'minotaur'].map(slug => lookup('srd51:2014:monster:'+slug));
  const before = store.read();
  const added = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(added.added - added.bundledLinks.length, 2);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 2);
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
  for (const monster of common) {
    const { entry } = monster;
    const search = store.catalog.search(new URLSearchParams({ kind: 'monster', q: entry.name.en })).entries;
    assert.ok(search.some(({ id }) => id === entry.id));
    assert.ok(search.every(({ kind }) => kind === 'monster'));
    assert.deepEqual(lookup(entry.id), monster);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
