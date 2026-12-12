import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-elves.json');
const cards = validateCatalog(pack);
const [eladrin, seaElf, shadarKai] = cards;

test('MotM elves retain their shared trance rules and separate movement and resistance', () => {
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['13', '30', '31']);
  assert.deepEqual(cards.map(({ source }) => source.url), [
    'https://www.dndbeyond.com/species/1026386-eladrin',
    'https://www.dndbeyond.com/species/1026400-sea-elf',
    'https://www.dndbeyond.com/species/1026401-shadar-kai'
  ]);
  assert.ok(cards.every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));
  for (const card of cards) {
    assert.match(card.text, /гуманоид.*Считаешься эльфом для требований и эффектов.*Тёмное зрение 60 футов.*Внимательностью.*избежать или снять очарование/);
    assert.match(card.text, /магия не может тебя усыпить.*Четыре часа транса в сознании.*два владения.*оружие или инструмент.*до конца следующего продолжительного отдыха/);
  }
  assert.match(eladrin.text, /Выбери начальный сезон или брось к4: 1 — осень, 2 — зима, 3 — весна, 4 — лето.*транса можешь сменить сезон/);
  assert.match(eladrin.text, /Бонусным действием.*до 30 футов в видимое свободное место.*равно бонусу мастерства.*после продолжительного отдыха.*С 3-го уровня.*8 \+ бонус мастерства \+ модификатор Интеллекта, Мудрости или Харизмы/);
  assert.match(eladrin.text, /Осень.*после шага.*до двух видимых существ в пределах 10 футов.*спасброска Мудрости.*до 1 минуты.*тебя или твоих спутников/);
  assert.match(eladrin.text, /Зима.*одно существо.*видишь в пределах 5 футов до телепортации.*спасброска Мудрости.*до конца твоего следующего хода/);
  assert.match(eladrin.text, /Весна.*При использовании Шага феи.*одного согласного существа в пределах 5 футов.*телепортируется вместо тебя.*видимое свободное место в пределах 30 футов/);
  assert.match(eladrin.text, /Лето.*после шага.*каждое выбранное тобой видимое существо в пределах 5 футов.*урон огнём.*бонусу мастерства/);
  assert.match(seaElf.text, /плавания равна скорости ходьбы.*дышать воздухом и водой.*урону холодом/);
  assert.match(seaElf.text, /любому зверю со скоростью плавания.*особой способности понимать его ответы/);
  assert.match(shadarKai.text, /Сопротивляешься некротическому урону/);
  assert.match(shadarKai.text, /Бонусным действием.*до 30 футов.*равно бонусу мастерства.*после продолжительного отдыха.*с 3-го уровня при такой телепортации.*всему урону до начала своего следующего хода/);
});

test('three MotM elves remain distinct and resolve the existing conditions and rules', t => {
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
  const records = read('scope-register-2014.json').records;
  for (const sourceId of ['dndsu:multiverse:race:288', 'dndsu:multiverse:race:304', 'dndsu:multiverse:race:305']) {
    assert.deepEqual(records.find(({ id }) => id === sourceId).sourceIds, ['158']);
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
