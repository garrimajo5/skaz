import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-ancestry-versions.json');
const elder = read('legacy-2014-eepc-other-ancestries.json');
const [common, aarakocra, deepGnome, goliath] = validateCatalog(pack);
const variants = [aarakocra, deepGnome, goliath];
const featId = 'legacy:2014:mechanic:feat-svirfneblin-magic';

test('MotM uses the shared character creation rules and its distinct three 2014 traits', () => {
  assert.deepEqual([common, ...variants].map(({source}) => source.version.match(/с\. (\d+)/)[1]), ['5','6','11','21']);
  assert.deepEqual(variants.map(({source}) => new URL(source.url).pathname), [
    '/species/1026377-aarakocra','/species/1026383-deep-gnome','/species/1026392-goliath'
  ]);
  assert.match(common.text, /\+2 к одной.*\+1 к другой.*\+1 к каждой из трёх.*больше 20/);
  assert.match(common.text, /Общем и ещё одном согласованном с мастером языке/);
  assert.deepEqual(common.links.filter(id => id.startsWith('legacy:2014:mechanic:motm-')), variants.map(({id}) => id));
  for (const card of variants) {
    assert.ok(card.links.includes(common.id));
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset,'5e-2014');
    assert.match(card.name.ru,/\(Монстры Мультивселенной\)$/);
  }
  assert.match(aarakocra.text, /полёта равна текущей скорости ходьбы.*среднем или тяжёлом доспехе/);
  assert.match(aarakocra.text, /1к6 \+ модификатор Силы.*рубящий/);
  assert.match(aarakocra.text, /3-го уровня.*Порыв ветра.*без материального.*продолжительного отдыха.*ячейками 2-го круга и выше/);
  assert.match(deepGnome.text, /считаешься гномом.*гномам.*120 футов/i);
  assert.match(deepGnome.text, /Интеллекта, Мудрости и Харизмы против заклинаний.*Скрытность.*равно бонусу мастерства/);
  assert.match(deepGnome.text, /3-го уровня.*Маскировку.*5-го.*Необнаружимость.*без материального.*отдельное применение/);
  assert.match(goliath.text, /сопротивление урону холодом.*20 000 футов/);
  assert.match(goliath.text, /реакцией.*1к12 \+ модификатор Телосложения.*равно бонусу мастерства.*продолжительного отдыха/);
  assert.doesNotMatch(goliath.text, /короткого отдыха/);
});

test('both editions open with separate IDs and preserve the original feat and profile', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({id}) => id === featId);
  store.catalog.importEntries({ schemaVersion:1, entries:[feat] }, { apply:true });
  store.catalog.importEntries(elder,{apply:true,withBundledLinks:true});
  const lookup = id => store.catalog.lookup(new URLSearchParams({id}));
  const knownFeat = lookup(featId);
  const knownVariants = elder.entries.map(({id}) => lookup(id));
  const before = store.read();
  const result = store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(result.added - result.bundledLinks.length,4);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,4);

  for (const [index, card] of variants.entries()) {
    const earlier = knownVariants[index].entry;
    assert.ok(card.links.includes(earlier.id));
    for (const q of [earlier.name.ru, earlier.name.en]) {
      const match = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q}));
      assert.deepEqual(match.entries.map(({id})=>id).sort(),[earlier.id,card.id].sort());
    }
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id}) => id),card.links);
  }
  assert.deepEqual(lookup(featId),knownFeat);
  assert.deepEqual(knownVariants.map(({entry}) => lookup(entry.id)),knownVariants);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
