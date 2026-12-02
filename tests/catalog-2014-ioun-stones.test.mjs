import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const family = read('srd51-wondrous-variants').groups.find(group=>group.heading==='Ioun Stone');
const records=family.variants.map(variant=>{
  const slug=variant.id.split(':').at(-1).replace(/^ioun-stone-/u,'');
  const file='srd51-ioun-stone-'+slug, single=read(file);
  return {slug,variant,single,entry:single.entries[0],coverage:read(file+'.coverage')};
});
const card = slug=>records.find(row=>row.slug===slug).entry;

test('all fourteen Ioun stones preserve their own canonical ID, attunement and orbit and removal rules', () => {
  assert.deepEqual(family.pages,[227,228]);
  assert.equal(records.length,14);
  assert.equal(new Set(records.map(({entry})=>entry.id)).size,14);
  for(const {variant,entry,coverage} of records) {
    assert.equal(entry.id,variant.id);
    assert.equal(entry.name.en,variant.nameEn);
    assert.equal(entry.item.rarity,variant.rarity);
    assert.equal(entry.item.attunement,true);
    assert.equal(entry.item.type,'wondrous');
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=227');
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[227,228]}]);
    assert.match(entry.text,/Действием подбрось.*на расстоянии 1к3 футов.*надетым предметом/u);
    assert.match(entry.text,/схватить его или поймать сетью.*КД 24/u);
    assert.match(entry.text,/Ловкости \(Акробатика\) СЛ 24.*схватить и убрать камень.*10 хитов и сопротивление всему урону/u);
  }
});

test('each 2014 Ioun effect uses its own conditions, limits and ability', () => {
  const stat={
    agility:'Ловкость', fortitude:'Телосложение', insight:'Мудрость', intellect:'Интеллект',
    leadership:'Харизма', strength:'Сила'
  };
  for(const [slug,ability] of Object.entries(stat))
    assert.ok(card(slug).text.includes(ability+' увеличивается на 2, максимум до 20.'),slug);
  assert.match(card('awareness').text,/нельзя застать врасплох/u);
  assert.match(card('mastery').text,/бонус мастерства увеличивается на 1/u);
  assert.match(card('protection').text,/\+1 к КД/u);
  assert.match(card('regeneration').text,/В конце каждого часа.*15 хитов.*хотя бы 1 хит/u);
  assert.match(card('sustenance').text,/не нужно есть и пить/u);
  const reserve=card('reserve');
  assert.match(reserve.text,/до 3 кругов.*1к4 − 1 кругов по выбору мастера/u);
  assert.match(reserve.text,/1–3 круга.*каса(ясь|ется).*немедленного эффекта.*расходуется без эффекта.*круг ячейки/u);
  assert.match(reserve.text,/круг ячейки, СЛ спасброска, бонус атаки заклинанием и заклинательная характеристика исходного заклинателя/u);
  assert.match(reserve.text,/считается наложенным тобой.*освобождает место/u);
  for(const [slug,level,max] of [['absorption',4,20],['greater-absorption',8,50]]){
    const stone=card(slug);
    assert.equal(stone.item.charges.max,max);
    assert.match(stone.text,new RegExp('отменить заклинание '+level+' круга или ниже от видимого тобой существа','u'));
    assert.match(stone.text,/единственная цель — ты/u);
    assert.match(stone.text,new RegExp('После отмены '+max+' суммарных кругов заклинаний','u'));
    assert.match(stone.text,/выше оставшегося запаса, отменить его камнем нельзя/u);
  }
  assert.deepEqual(records.filter(({entry})=>entry.item.charges).map(({slug})=>slug),['absorption','greater-absorption']);
});

test('fourteen separate imports and v15 preserve manual absorption use and leave hero rules untouched', () => {
  const store=openStore(':memory:');
  const restore=openStore(':memory:');
  try {
    const {bundle}=bundledCatalog();
    const {baseline,dependents}=withoutCatalogRecords(bundle,records.map(({entry})=>entry));
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(), preview=store.catalog.previewBundled();
    assert.equal(preview.added,records.length+dependents.length);
    const command=(id,change)=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:id,...change});
    for(const {single,entry} of records) {
      assert.equal(store.catalog.importEntries(single,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(single,{apply:true}).unchanged,1);
      store.addInventory(command(entry.id,{quantity:1}));
    }
    for(const [slug,amount] of [['absorption',4],['greater-absorption',8]]) {
      const stone=card(slug);
      const change=(operation,amount)=>command(stone.id,{unit:0,operation,amount});
      assert.throws(()=>store.changeCharges(change('spend',amount)),{status:422});
      store.changeCharges(change('set',amount));
      const spend=change('spend',amount);
      store.changeCharges(spend);
      assert.equal(store.changeCharges(spend).replayed,true);
      assert.deepEqual(store.inventory().entries.find(row=>row.catalogId===stone.id).chargeCounts,[0]);
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read().state,before.state);
    assert.equal(store.inventory().entries.length,14);
    restore.importActive({mutationId:randomUUID(),expectedRevision:restore.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restore.inventory().entries,store.inventory().entries);
  } finally {
    store.close();
    restore.close();
  }
});
