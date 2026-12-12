import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-volo-five-ancestries.json');
const [aasimar, protector, scourge, fallen, bugbear, goblin, hobgoblin, goliath] = validateCatalog(pack);
const documented = read('race-publication-identity-evidence-2014.json').records;

test('Volo ancestry references preserve the print options and apply the scoped publisher errata', () => {
  const ancestry = [aasimar,bugbear,goblin,hobgoblin,goliath];
  assert.deepEqual(ancestry.map(({source}) => source.version.match(/с\. (\d+(?:–\d+)?)/)[1]),['104–105','119','119','119','109']);
  const subraces = [protector,scourge,fallen];
  assert.deepEqual(aasimar.links.filter(id => id.startsWith('legacy:2014:mechanic:volo-')).sort(),subraces.map(({id})=>id).sort());
  for (const card of [...ancestry,...subraces]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset,'5e-2014');
    assert.match(card.source.version,/эррата v3\.0/);
  }
  for (const card of ancestry.slice(0,4)) {
    const source = documented.find(row => row.name===card.name.en && row.publication.includes('Volo'));
    assert.equal(card.source.url,source.url);
  }
  assert.equal(new URL(goliath.source.url).hash,'#Goliath');

  assert.match(aasimar.text, /Харизма \+2/);
  assert.match(aasimar.text, /Действием можешь коснуться.*хиты в количестве, равном твоему уровню персонажа.*продолжительного отдыха/);
  for (const card of subraces) {
    assert.ok(card.links.includes(aasimar.id));
    assert.match(card.text, /3-го уровня.*действием начать преображение.*1 минуты.*окончить бонусным действием.*продолжительный отдых/);
  }
  assert.match(protector.text, /Мудрость \+1/);
  assert.match(protector.text, /скорость полёта 30 футов.*равный твоему уровню персонажа/);
  assert.match(scourge.text, /Телосложение \+1/);
  assert.match(scourge.text, /ты и каждое существо в пределах 10 футов.*половине твоего уровня персонажа с округлением вверх/);
  assert.match(fallen.text, /Силу \+1/);
  assert.match(fallen.text, /каждое другое существо.*10 футов и видит тебя.*спасбросок Харизмы.*конца твоего следующего хода/);
  assert.match(bugbear.text, /врасплох.*свой первый ход.*2к6 урона.*один раз за бой/);
  assert.match(goblin.text, /существу крупнее тебя.*равный твоему уровню персонажа.*короткий или продолжительный отдых/);
  assert.match(hobgoblin.text, /лёгкими доспехами и двумя видами воинского оружия/);
  assert.match(hobgoblin.text, /союзников, которых видишь в пределах 30 футов.*Максимальный бонус \+5.*короткий или продолжительный отдых/);
  assert.match(goliath.text, /реакцией.*1к12 \+ модификатор Телосложения.*короткий или продолжительный отдых/);
  assert.match(goliath.text, /эрраты Воло v3\.0.*сопротивление урону холодом.*20 000 футов/);
});

test('Volo/MotM/EEPC IDs stay distinct and old links and profiles remain readable', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({id}) => id==='legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion:1, entries:[feat] }, {apply:true});
  for (const file of ['eepc-other-ancestries','motm-ancestry-versions','motm-four-ancestries']) {
    store.catalog.importEntries(read('legacy-2014-'+file+'.json'), {apply:true,withBundledLinks:true});
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({id}));
  const ancestors = ['aasimar','bugbear','goblin','hobgoblin','goliath'].map(id => 'legacy:2014:mechanic:motm-'+id);
  const oldIds = [...ancestors,'legacy:2014:mechanic:eepc-goliath','srd51:2014:monster:bugbear','srd51:2014:monster:goblin','srd51:2014:monster:hobgoblin'];
  const old = oldIds.map(lookup);
  const before = store.read();
  const added = store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(added.added - added.bundledLinks.length,8);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,8);
  for (const card of validateCatalog(pack)) {
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id),card.links);
  }
  for (const [index, card] of [aasimar,bugbear,goblin,hobgoblin,goliath].entries()) {
    for (const q of Object.values(card.name)) {
      const match = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q}));
      assert.ok(match.entries.some(({id}) => id===card.id));
    }
    const match = store.catalog.search(new URLSearchParams({kind:'mechanic',q:card.name.en}));
    assert.ok(match.entries.some(({id}) => id===ancestors[index]));
  }
  assert.deepEqual(oldIds.map(lookup),old);
  assert.deepEqual(store.read(),before);
  assert.deepEqual(store.history(),[]);
});
