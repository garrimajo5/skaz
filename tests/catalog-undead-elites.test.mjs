import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {openStore} from '../server/store.mjs';import {bundledCatalog} from '../server/bundled-catalog.mjs';import {validateCatalog} from '../server/catalog.mjs';
const pack=JSON.parse(readFileSync(new URL('../catalog/srd51-undead-elites.json',import.meta.url),'utf8')),manifest=JSON.parse(readFileSync(new URL('../catalog/srd51-undead-elites.coverage.json',import.meta.url),'utf8'));
test('undead elites preserve exact statistics, source and all fifteen mummy spell references',()=>{const all=validateCatalog(bundledCatalog().bundle),expected=[[17,97,{walk:20},[18,10,17,11,18,16],'15',13000],[15,82,{walk:30},[16,16,16,11,10,12],'5',1800]];assert.equal(validateCatalog(pack).length,2);for(const [i,e]of pack.entries.entries()){const x=e.monster;assert.deepEqual([x.armorClass,x.hitPoints,x.speed,Object.values(x.abilities),x.challenge,x.xp],expected[i]);assert.equal(e.ruleset,'5e-2014');assert.equal(e.source.usage,'cc-by-4.0');assert.equal(e.source.url,manifest.sourceUrl+'#page='+manifest.entries[i].pages[0]);for(const id of e.links)assert.ok(all.some(c=>c.id===id),id);}const spells=pack.entries[0].links.filter(id=>id.includes(':spell:'));assert.equal(spells.length,16);for(const s of ['harm','insect-plague','contagion','remove-curse','divination'])assert.ok(spells.includes('srd51:2014:spell:'+s));});
test('mummy lord keeps legendary costs, source slot oddity and different timed effects',()=>{const t=pack.entries[0].text;for(const p of ['сердце цело','через 24 часа','в пределах 5 футов сердца','Заклинатель 10 уровня','6 (1 ячейка) — harm','Телосложения Сл 16','каждые 24 часа','всех мумий и лордов-мумий','в конце хода другого существа','в начале своего хода','Ослепляющая пыль (1)','до конца следующего хода самой цели','Богохульное слово (2)','слышащее магическое слово','Отрицательная энергия (2)','за преградами и углами','Песчаный вихрь (2)','иммунитет только во время вихря'])assert.ok(t.includes(p),p);assert.doesNotMatch(t,/легендарное сопротивление/i);});
test('vampire spawn keeps destruction by stake and heals only actual necrotic bite damage',()=>{const e=pack.entries[1],t=e.text;for(const p of ['хотя бы 1 хит','святой водой','20 кислотного урона','20 урона излучением','недееспособно в своём месте отдыха','не более одного укуса','Вместо урона','захваченное именно порождением','полученного некротического урона','до окончания продолжительного отдыха','Иммунитеты к состояниям не указаны','создание нового порождения этому блоку не предоставлены'])assert.ok(t.includes(p),p);assert.match(t,/Кол в сердце: уничтожается/);assert.deepEqual(e.links,['srd51:2014:mechanic:grappled','srd51:2014:mechanic:incapacitated','srd51:2014:mechanic:restrained']);});
test('elite install repeats exactly and preserves game, history and the full linked spell list', () => {
 const store = openStore(':memory:');
 try {
  const {baseline, dependents} = withoutCatalogRecords(bundledCatalog().bundle, pack.entries);
  assert.ok(dependents.includes('srd51:2014:monster:vampire')); // Vampire links to Spawn.
  store.catalog.importEntries(baseline, {apply: true});
  const before = store.read(), history = store.history(), preview = store.catalog.previewBundled();
  assert.equal(preview.added, pack.entries.length + dependents.length);
  assert.equal(preview.updated, 0);
  assert.equal(store.catalog.installBundled({version: preview.version}).added, preview.added);
  assert.equal(store.catalog.importEntries(pack, {apply: true}).unchanged, 2);
  for (const entry of pack.entries) {
   const card = store.catalog.lookup(new URLSearchParams({id: entry.id}));
   assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), history);
 } finally {
  store.close();
 }
});
