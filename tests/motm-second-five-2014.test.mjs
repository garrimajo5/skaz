import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-motm-second-five.json');
const [firbolg, kenku, lizardfolk, tabaxi, triton] = validateCatalog(pack);
const variants = [firbolg, kenku, lizardfolk, tabaxi, triton];
const comparison = read('race-publication-identity-evidence-2014.json').records;

test('five 2014 versions keep exact source and the combat and movement boundaries', () => {
  assert.deepEqual(variants.map(({source})=>source.version.match(/с\. (\d+)/)[1]),['15','24','26','33','35']);
  for (const card of variants) {
    const source = comparison.find(({name, publication})=>name===card.name.en&&publication.includes('Mordenkainen'));
    assert.equal(card.source.url,source.url);
    assert.ok(card.links.includes('legacy:2014:mechanic:motm-ancestry-defaults'));
    assert.equal(card.ruleset,'5e-2014');
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.match(firbolg.text, /3 футов ниже или выше собственного роста/);
  assert.match(firbolg.text, /невидимым до начала своего следующего хода.*атакуешь, бросаешь урон или вынуждаешь другого сделать спасбросок/);
  assert.match(firbolg.mechanic.effects.join(" "), /атакуешь, бросаешь урон или вынуждаешь другого сделать спасбросок/);
  assert.match(firbolg.text, /Звери, растения и растительность.*не даёт способности понимать.*проверки Харизмы/);
  assert.match(kenku.text, /двумя навыками на выбор.*любого навыка, которым владеешь.*до броска к20.*бонусу мастерства/);
  assert.match(kenku.text, /Проницательность.*8 \+ твой бонус мастерства \+ модификатор Харизмы/);
  assert.match(lizardfolk.text, /1к6 \+ модификатор Силы рубящего.*Бонусным действием.*При попадании.*временные хиты, равные бонусу мастерства/);
  assert.match(lizardfolk.text, /13 \+ модификатор Ловкости.*КД был бы ниже.*Щит/);
  assert.match(lizardfolk.text, /плавания равна скорости ходьбы.*15 минут/);
  assert.match(tabaxi.text, /лазания равна скорости ходьбы/);
  assert.match(tabaxi.text, /удвоить свою скорость до конца хода.*один свой ход с перемещением 0 футов/);
  assert.match(triton.text, /«Туманное облако», с 3-го уровня.*«Порыв ветра», с 5-го.*«Хождение по воде».*отдельное применение/);
  assert.match(triton.text, /зверям, элементалям и чудовищам со скоростью плавания.*понимания их ответов ты не получаешь/);
});

test('new player references link existing spells and preserve the bestiary and game history', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const feat=read('legacy-2014-setting-feats.json').entries.find(({id})=>id==='legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({schemaVersion:1, entries:[feat]},{apply:true});
  for (const name of ['eepc-other-ancestries','motm-ancestry-versions']) {
    store.catalog.importEntries(read('legacy-2014-'+name+'.json'),{apply:true,withBundledLinks:true});
  }
  const lookup = id=>store.catalog.lookup(new URLSearchParams({id}));
  const beast = lookup('srd51:2014:monster:lizardfolk');
  const before = store.read();
  const added=store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(added.added - added.bundledLinks.length,5);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,5);

  for (const card of variants) {
    const { entry, related }=lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
    for (const q of Object.values(card.name)) {
      const match=store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q}));
      assert.ok(match.entries.some(({id})=>id===card.id));
    }
  }
  const spellIds = variants.flatMap(card=>card.links.filter(id=>id.includes(':spell:')));
  assert.equal(new Set(spellIds).size,5);
  assert.ok(spellIds.every(id=>lookup(id).entry.kind==='spell'));
  assert.deepEqual(lookup(beast.entry.id),beast);
  const monsters=store.catalog.search(new URLSearchParams({kind:'monster',q:'Lizardfolk'}));
  assert.ok(monsters.entries.every(({kind})=>kind==='monster'));
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
