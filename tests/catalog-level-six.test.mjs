import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import { DatabaseSync } from 'node:sqlite';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack=read('srd51-level-six.json'),manifest=read('srd51-level-six.coverage.json');
test('sixth-level package matches all 31 pinned SRD headings and records precise provenance',()=>{
 const entries=validateCatalog(pack),index=read('srd51-spells.index.json').entries.filter(e=>e.level===6);
 assert.equal(entries.length,31);assert.equal(manifest.expectedSubsetCount,31);assert.equal(manifest.completeGameCatalog,false);
 assert.deepEqual(entries.map(e=>e.id).sort(),index.map(e=>e.id).sort());assert.deepEqual(entries.map(e=>e.id).sort(),manifest.entries.map(e=>e.id).sort());
 for(const e of entries){const ref=index.find(x=>x.id===e.id),audit=manifest.entries.find(x=>x.id===e.id);assert.equal(e.name.en,ref.nameEn);assert.equal(e.spell.level,6);assert.equal(e.spell.school,ref.school);assert.equal(audit.pages[0],ref.page);assert.ok(audit.pages.every(Number.isInteger));assert.equal(e.source.url,manifest.sourceUrl+'#page='+ref.page);assert.equal(e.source.usage,'cc-by-4.0');assert.match(e.source.attribution,/Wizards of the Coast/);assert.ok(e.source.changes);}
});
test('sixth-level edition-sensitive triggers and costs stay explicit without automatic effects',()=>{
 const get=en=>pack.entries.find(e=>e.name.en===en);
 assert.match(get('Disintegrate').text,/10d6\+40/);assert.match(get('Disintegrate').text,/при успехе урона нет/);
 assert.match(get('Disintegrate').text,/после учёта этого урона у цели остаётся 0 хитов/);
 assert.match(get('Disintegrate').text,/носит на себе и несёт, кроме магических предметов/);
 assert.match(get('Disintegrate').text,/по поправке к Книге игрока 2014/);
 assert.match(get('Harm').text,/не снижает хиты ниже 1/);assert.match(get('Harm').text,/Только при провале/);
 assert.match(get('Heal').text,/70 хитов/);assert.equal(get('Mass Suggestion').spell.concentration,false);
 assert.match(get('Irresistible Dance').text,/без начального спасброска/);assert.match(get('Irresistible Dance').text,/действием сделать/);
 assert.match(get('Wall of Thorns').text,/7d8 колющим/);assert.match(get('Wall of Thorns').text,/7d8 рубящим/);assert.match(get('Wall of Thorns').text,/4 фута движения/);
 assert.match(get('Sunbeam').text,/это солнечный свет/);assert.match(get('Conjure Fey').text,/Потеря концентрации вместо исчезновения/);
 assert.match(get('Contingency').text,/расходуя обе ячейки/);assert.match(get('Forbiddance').text,/только при последнем наложении/);assert.equal(get('Forbiddance').spell.ritual,true);
 assert.match(get('Instant Summons').text,/уничтожается при вызове/);const feast=get('Heroes’ Feast');
  assert.match(feast.text,/По исправленной Книге игрока 2014 пир рассчитан на 12 существ всего, включая заклинателя, если он участвует\./);
  assert.match(feast.text,/Вариант SRD 5\.1\..*двенадцати других/);
 assert.match(get('Magic Jar').text,/100 футов/);assert.match(get('Magic Jar').text,/сосуд уничтожается/);
});
test('sixth-level installation resolves all prepared links and reports missing higher levels honestly',()=>{
 const s=openStore(':memory:');try{const before=s.read();assert.throws(()=>s.catalog.importEntries(pack,{apply:true}),{status:422});assert.equal(s.catalog.coverage().total,0);
 const p=s.catalog.previewBundled();s.catalog.installBundled({version:p.version});assert.equal(s.catalog.importEntries({...pack,entries:[...pack.entries].reverse()},{apply:true}).unchanged,31);
 assert.deepEqual(s.catalog.coverage().scopes.srd51Spells.byLevel[6],{level:6,expected:31,prepared:31,installed:31});
 assert.equal(s.catalog.spellInventory().entries.filter(e=>e.level>=7&&e.status==='missing').length,0);assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),[]);
 }finally{s.close();}
});

test('Heroes’ Feast displays the PHB 2014 limit first and can roll back without altering a personal entry', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const id = 'srd51:2014:spell:heroes-feast';
  const [previous] = validateCatalog(read('history/2026-12-10/heroes-feast-phb-errata-prior.json'));
  const current = validateCatalog(read('history/2026-12-18/hit-point-spell-links-prior.json')).find(card => card.id === id);
  const scope = new URLSearchParams({ id });
  const { bundle } = bundledCatalog();
  catalog.importEntries({ schemaVersion: 1, entries: bundle.entries.map(card => card.id === id ? previous : card) }, { apply: true });
  const put = text => database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(text, id);
  const update = mode => updateReviewedSpellClarifications(database, mode, 'heroes-feast-phb-errata');
  const currentMaterials = spellMaterialReferences([current]);
  assert.equal(currentMaterials.length, 1);
  assert.match(currentMaterials[0].materials.price.text, /1000 зм/);
  assert.equal(currentMaterials[0].materials.consumption.kind, 'consumed');
  put(JSON.stringify({ ...previous, text: 'Правило моей кампании.' }));
  assert.throws(() => update('--apply'), /Unreviewed version.*heroes-feast/);
  assert.equal(catalog.lookup(scope).entry.text, 'Правило моей кампании.');
  put(JSON.stringify(previous));
  assert.equal(update('--preview').pending.length, 1);
  assert.equal(update('--apply').changed, 1);
  assert.deepEqual(catalog.lookup(scope).entry, current);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--rollback').changed, 1);
  assert.deepEqual(catalog.lookup(scope).entry, previous);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(spellMaterialReferences([previous])[0].materials, currentMaterials[0].materials);
});
