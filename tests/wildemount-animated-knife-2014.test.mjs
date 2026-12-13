import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-wildemount-animated-knife.json');
const [knife] = validateCatalog(pack);
const swordId = 'srd51:2014:monster:flying-sword';
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));

test('S11 Animated Knife distinguishes encounter damage from the stand-alone block', () => {
  assert.ok(isReviewedCatalogEntry(knife));
  assert.equal(knife.source.url, 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick#S11Kitchen');
  assert.deepEqual(knife.monster, {
    size:'tiny', type:'construct', armorClass:17, hitPoints:12, speed:{walk:0,fly:50},
    abilities:{str:12,dex:15,con:11,int:1,wis:5,cha:1}, challenge:'1/8', xp:25,
  });
  assert.match(knife.text, /Нож\. Рукопашная атака оружием: \+4.*5 футов.*одна цель/);
  assert.match(knife.text, /В сцене S11.*3 \(1к4 \+ 1\).*напечатано 5 при той же формуле/);
  assert.match(knife.text, /В S11 сохраняет способность зависать от Летающего меча. Отдельная карточка издателя не уточняет зависание/);
  assert.match(knife.text, /поле антимагии нож недееспособен/);
  assert.match(knife.text, /«Рассеивание магии».*спасбросок Телосложения.*При провале теряет сознание на 1 минуту/);
  assert.match(knife.text, /неподвижен и не летит.*невозможно отличить/);
});

test('the scene variant can be installed once with all references and leaves the Flying Sword intact', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const sword = lookup(store,swordId);
  const state = store.read();
  assert.equal(sword.entry.monster.hitPoints,17);
  assert.equal(store.catalog.importEntries(pack).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
  const installed = lookup(store,knife.id);
  assert.deepEqual(installed.entry,knife);
  assert.deepEqual(installed.related.map(({id})=>id),knife.links);
  assert.deepEqual(lookup(store,swordId),sword);
  assert.deepEqual(store.read(),state);
});
