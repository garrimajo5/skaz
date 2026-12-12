import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-genasi.json');
const elder = read('legacy-2014-eepc-genasi.json');
const [air, earth, fire, water] = validateCatalog(pack);
const variants = [air, earth, fire, water];
const spells = card => card.links.filter(id => id.includes(':spell:'));

test('MotM Genasi preserve separate options, source pages, ability and spell links', () => {
  assert.deepEqual(variants.map(({name, source}) => [name.en, new URL(source.url).hash, source.version.match(/с\. (\d+)/)[1]]), [
    ['Air Genasi','#AirGenasiTraits','16'], ['Earth Genasi','#EarthGenasiTraits','17'],
    ['Fire Genasi','#FireGenasiTraits','17'], ['Water Genasi','#WaterGenasiTraits','17']
  ]);
  assert.deepEqual(spells(air), ['srd51:2014:spell:feather-fall','srd51:2014:spell:levitate','srd51:2014:spell:shocking-grasp']);
  assert.deepEqual(spells(earth), ['phb:2014:spell:blade-ward','srd51:2014:spell:pass-without-trace']);
  assert.deepEqual(spells(fire), ['srd51:2014:spell:burning-hands','srd51:2014:spell:flame-blade','srd51:2014:spell:produce-flame']);
  assert.deepEqual(spells(water), ['srd51:2014:spell:acid-splash','srd51:2014:spell:create-or-destroy-water','srd51:2014:spell:water-walk']);
  for (const card of variants) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset, '5e-2014');
    assert.ok(card.links.includes('legacy:2014:mechanic:motm-ancestry-defaults'));
    assert.match(card.text, /Маленький или Средний/);
    assert.match(card.text, /Тёмное зрение 60 футов.*оттенки серого/);
    assert.match(card.text, /Интеллект, Мудрость или Харизму/);
  }
});

test('level gates, material waivers and recoveries stay specific to each variant', () => {
  assert.match(air.text, /ходьбы 35 футов/);
  assert.match(air.text, /электричеством.*«Недееспособность».*задерживать дыхание/);
  assert.match(air.text, /3-го уровня.*Падение пёрышком.*с 5-го.*Левитацию.*обоих расовых наложений материальные компоненты не требуются/);
  assert.match(earth.text, /ходьбы на земле или по полу.*труднопроходимая местность не требует/);
  assert.match(earth.text, /бонусным действием.*равно бонусу мастерства.*продолжительного отдыха/);
  assert.match(earth.text, /5-го уровня.*«Бесследное передвижение» без материального компонента.*один раз.*ячейками 2-го круга/);
  assert.match(fire.text, /3-го уровня.*«Огненные ладони», с 5-го — «Огненный клинок»\. Для расового наложения «Огненного клинка» материальный компонент не требуется/);
  assert.match(water.text, /плавания равна скорости ходьбы/);
  assert.match(water.text, /3-го уровня.*«Сотворение или уничтожение воды» на базовом 1-м круге, с 5-го — «Хождение по воде»\. Для расового наложения «Хождения по воде» материальный компонент не требуется/);
  for (const card of [air,fire,water]) assert.match(card.text, /У каждого заклинания одно отдельное применение до окончания продолжительного отдыха.*ячейками подходящих кругов/);
});

test('both Genasi versions and all eleven spell links remain distinct without writing a profile', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const stable = ['eepc:2014:spell:shape-water','phb:2014:spell:blade-ward','legacy:2014:mechanic:feat-svirfneblin-magic'];
  const candidates = ['eepc-2014-spell-summaries','phb-2014-low-circle-summaries','legacy-2014-setting-feats'];
  const dependencies = candidates.flatMap(file => read(file+'.json').entries).filter(({id}) => stable.includes(id));
  store.catalog.importEntries({ schemaVersion:1, entries:dependencies }, { apply:true });
  for (const file of ['eepc-genasi','eepc-other-ancestries','motm-ancestry-versions']) {
    store.catalog.importEntries(read('legacy-2014-'+file+'.json'), { apply:true, withBundledLinks:true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({id}));
  const known = elder.entries.slice(1).map(({id}) => lookup(id));
  const spellIds = [...new Set(variants.flatMap(spells))];
  const previousSpells = spellIds.map(id => lookup(id));
  assert.equal(previousSpells.length,11);
  const before = store.read();
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added,4);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged,4);

  for (const [index, card] of variants.entries()) {
    const earlier = known[index].entry;
    assert.ok(card.links.includes(earlier.id));
    for (const q of [earlier.name.ru, earlier.name.en]) {
      const match = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q}));
      assert.deepEqual(match.entries.map(({id}) => id).sort(),[earlier.id,card.id].sort());
    }
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
  }
  assert.deepEqual(known.map(({entry})=>lookup(entry.id)),known);
  assert.deepEqual(spellIds.map(id=>lookup(id)),previousSpells);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
