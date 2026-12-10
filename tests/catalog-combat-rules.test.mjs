import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createCatalog, isReviewedCatalogEntry, validateCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack=read('srd51-combat-rules.json'),audit=read('srd51-combat-rules.coverage.json');
test('combat rule summaries retain action costs, contest rules and source provenance',()=>{
 const entries=validateCatalog(pack),get=en=>entries.find(e=>e.name.en===en);assert.equal(entries.length,11);assert.equal(audit.expectedSubsetCount,11);assert.equal(audit.completeGameCatalog,false);
 assert.deepEqual(entries.map(e=>e.id).sort(),audit.entries.map(e=>e.id).sort());
 for(const e of entries){const a=audit.entries.find(x=>x.id===e.id);assert.equal(e.name.en,a.nameEn);assert.equal(e.source.url,audit.sourceUrl+'#page='+a.pages[0]);assert.equal(e.source.usage,'cc-by-4.0');assert.match(e.source.attribution,/Wizards of the Coast/);assert.equal(e.mechanic.category,'combat');assert.ok(e.mechanic.effects.every(x=>e.text.includes(x)));}
 assert.match(get('Reactions').text,/в начале твоего следующего хода/);assert.match(get('Ready').text,/требует концентрации/);assert.match(get('Ready').text,/Когда триггер завершится/);
 assert.match(get('Grappling').text,/Силы \(Атлетика\).*Ловкости \(Акробатика\)/);assert.match(get('Grappling').text,/свободная рука/);assert.match(get('Shoving a Creature').text,/оттолкни от себя на 5 футов/);
 const mounted=get('Mounted Combat');
 assert.match(mounted.text,/половине твоей скорости/);
 assert.match(mounted.text,/спасбросок Ловкости Сл 10/);
 assert.match(mounted.text,/только скакуном, обученным принимать всадника/);
 assert.match(mounted.text,/Рывок, Отход или Уклонение/);
 assert.match(mounted.text,/Самостоятельный скакун сохраняет свою инициативу/);
 assert.match(mounted.text,/может выбрать целью тебя или скакуна/);
 assert.match(get('Cover').text,/\+2 КД/);assert.match(get('Cover').text,/\+5 КД/);assert.match(get('Dodge').text,/скорости до 0/);assert.match(get('Opportunity Attacks').text,/одну ближнюю атаку/);
});
test('combat rules install atomically with cyclic references, repeat unchanged and remain read-only for the game',()=>{
 const s=openStore(':memory:');try{const before=s.read();assert.throws(()=>s.catalog.importEntries(pack,{apply:true}),{status:422});assert.equal(s.catalog.coverage().total,0);
 const p=s.catalog.previewBundled();s.catalog.installBundled({version:p.version});assert.equal(s.catalog.importEntries({...pack,entries:[...pack.entries].reverse()},{apply:true}).unchanged,11);
 const rules=s.catalog.search(new URLSearchParams('kind=mechanic&mechanicCategory=combat'));assert.equal(rules.total,12);assert.ok(rules.entries.some(e=>e.name.en==='Death Saving Throws'));
 assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),[]);
 }finally{s.close();}
});

test('PHB incapacitated targets skip the contest in both cards and can be found through the condition link', () => {
  const cases = [
    ['grappling', /нужна свободная рука/, /захват удаётся без состязания/],
    ['shoving', /не более чем на один размер больше/, /толчок удаётся без состязания/],
  ];
  const store = openStore(':memory:');
  try {
    store.catalog.installBundled({ version: store.catalog.previewBundled().version });
    for (const [slug, ordinary, automatic] of cases) {
      const result = store.catalog.lookup(new URLSearchParams({ id: 'srd51:2014:mechanic:' + slug }));
      assert.match(result.entry.text, ordinary);
      assert.match(result.entry.text, /Силы \(Атлетика\).*Ловкости \(Акробатика\) цели/);
      assert.match(result.entry.text, automatic);
      assert.ok(result.entry.mechanic.effects.some(effect => automatic.test(effect)));
      assert.ok(result.related.some(entry => entry.id === 'srd51:2014:mechanic:incapacitated'));
    }
  } finally { store.close(); }
});

test('both combat cards update and roll back exactly and reject a personal variant atomically', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const previous = validateCatalog(read('history/2026-12-11/grapple-shove-incapacitated-prior.json'));
  const ids = previous.map(entry => entry.id);
  const current = validateCatalog(pack).filter(entry => ids.includes(entry.id));
  const saved = database.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  const save = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const total = writer.coverage().total;
  const set = cards => { for (const card of cards) save.run(JSON.stringify(card), card.id); };
  const rows = () => ids.map(id => JSON.parse(saved.get(id).entry_json));
  const update = mode => updateReviewedSpellClarifications(database, mode, 'grapple-shove-incapacitated');

  set(previous);
  assert.deepEqual(update('--preview').pending, ids);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(rows(), current);
  for (const id of ids) {
    const { entry } = reader.lookup(new URLSearchParams({ id }));
    assert.match(entry.text, /Если цель недееспособна/);
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), previous);
  const variant = { ...previous[1], text: 'Личное правило для толчка.' };
  set([variant]);
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(rows(), [previous[0], variant]);
  assert.equal(writer.coverage().total, total);
});
