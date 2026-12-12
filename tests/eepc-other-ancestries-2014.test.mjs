import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-eepc-other-ancestries.json');
const [aarakocra, deepGnome, goliath] = validateCatalog(pack);
const featId = 'legacy:2014:mechanic:feat-svirfneblin-magic';

test('EEPC keeps the distinct source restrictions for flight, camouflage and mountain traits', () => {
  assert.deepEqual([aarakocra, deepGnome, goliath].map(({name, source}) => [name.en, new URL(source.url).hash]), [
    ['Aarakocra','#page=5'], ['Deep Gnome','#page=7'], ['Goliath','#page=11'],
  ]);
  assert.match(aarakocra.text, /Ловкость \+2 и Мудрость \+1.*ходьба 25 футов/);
  assert.match(aarakocra.text, /полёта 50 футов\. Средний или тяжёлый доспех/);
  assert.match(aarakocra.text, /безоружными ударами.*1к4 рубящего.*пособия/);
  assert.match(deepGnome.text, /Интеллект \+2 и Ловкость \+1.*Маленький.*25 футов/);
  assert.match(deepGnome.text, /120 футов.*Интеллекта, Мудрости и Харизмы против магии.*спрятаться среди камней.*Ловкости \(Скрытность\)/);
  assert.match(deepGnome.text, /«Магия свирфнеблинов» доступна как отдельная черта/);
  assert.match(goliath.text, /Сила \+2 и Телосложение \+1.*Размер Средний.*Атлетикой/);
  assert.match(goliath.text, /получаешь урон.*реакцией.*1к12 \+ модификатор Телосложения.*короткого или продолжительного отдыха/);
  assert.match(goliath.text, /переносимого веса.*толкания, волочения и подъёма.*на одну ступень больше/);
  assert.match(goliath.text, /20 000 футов.*главы 5.*нет сопротивления урону холодом/);
});

test('the combined deep gnome reference leads to the existing separate feat without profile writes', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({id}) => id === featId);
  store.catalog.importEntries({ schemaVersion:1, entries:[feat] }, { apply:true });
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const priorFeat = lookup(featId);
  const state = store.read();
  const result = store.catalog.importEntries(pack, {apply:true,withBundledLinks:true});
  assert.equal(result.added - result.bundledLinks.length,3);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged,3);

  for (const card of [aarakocra, deepGnome, goliath]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset,'5e-2014');
    assert.equal(card.mechanic.category,'exploration');
    for (const q of Object.values(card.name)) {
      const match = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration', q}));
      assert.deepEqual(match.entries.find(({id}) => id === card.id),card);
    }
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id}) => id),card.links);
  }
  assert.equal(priorFeat.entry.mechanic.category,'feat');
  assert.deepEqual(lookup(featId),priorFeat);
  assert.ok(deepGnome.links.includes(featId));
  assert.deepEqual(store.read(),state);
  assert.deepEqual(store.history(),[]);
});
