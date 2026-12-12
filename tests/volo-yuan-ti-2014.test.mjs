import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-volo-yuan-ti.json');
const [pureblood] = validateCatalog(pack);

test('Volo has the complete player roster and the pureblood retains its original defenses and magic', () => {
  const ancestryPrefix = 'legacy:2014:mechanic:volo-';
  const roster = [
    'aasimar', 'bugbear', 'firbolg', 'goblin', 'goliath', 'hobgoblin', 'kenku',
    'kobold', 'lizardfolk', 'orc', 'tabaxi', 'triton', 'yuan-ti-pureblood'
  ];
  const lineages = ['fallen-aasimar', 'protector-aasimar', 'scourge-aasimar'];
  const ancestry = reviewedSupplementalReferences().filter(card => card.id.startsWith(ancestryPrefix));
  assert.deepEqual(ancestry.map(({ id }) => id.slice(ancestryPrefix.length)).sort(), [...roster, ...lineages].sort());
  assert.ok(validateCatalog({ schemaVersion: 1, entries: ancestry })
    .every(card => card.ruleset === '5e-2014' && isReviewedCatalogEntry(card)));

  assert.equal(pureblood.source.url, 'https://www.dndbeyond.com/species/37-yuan-ti-pureblood');
  assert.match(pureblood.source.version, /с\. 120; эррата v3\.0/);
  assert.match(pureblood.text, /Харизма \+2, Интеллект \+1.*Средний размер.*ходьбы 30 футов.*тёмное зрение 60 футов/);
  assert.match(pureblood.text, /Харизма служит основой.*«Ядовитые брызги».*«Дружбу с животными».*сколько угодно раз, только на змей.*С 3-го уровня.*«Внушение».*один раз до продолжительного отдыха/);
  assert.match(pureblood.text, /преимущество на спасброски против заклинаний и других магических эффектов.*иммунитет к урону ядом и состоянию «Отравление»/);
});

test('both yuan-ti references coexist and their public spell links preserve game data', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const feat=read('legacy-2014-setting-feats.json').entries.find(({ id }) =>
    id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion: 1, entries: [feat] }, { apply: true });
  for (const name of ['eepc-other-ancestries', 'motm-ancestry-versions', 'motm-remaining-four']) {
    store.catalog.importEntries(read('legacy-2014-'+name+'.json'), { apply: true, withBundledLinks: true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const before = store.read();
  const oldMotm = lookup('legacy:2014:mechanic:motm-yuan-ti');
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
  const { entry, related } = lookup(pureblood.id);
  assert.deepEqual(entry, pureblood);
  assert.deepEqual(related.map(({ id }) => id), pureblood.links);
  assert.deepEqual(lookup(oldMotm.entry.id), oldMotm);
  const results=store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration',q:'Yuan-ti'}));
  assert.deepEqual(results.entries.map(({id})=>id).sort(),[oldMotm.entry.id,pureblood.id]);
  assert.match(oldMotm.entry.text, /Сопротивляешься урону ядом/);
  assert.equal(related.filter(({kind})=>kind==='spell').length,3);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
