import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createCatalog} from '../server/catalog.mjs';
import {catalogWithMaterialReferences} from '../server/spell-material-references.mjs';

const evidence=JSON.parse(readFileSync(new URL('../catalog/al-service-spell-evidence-2014.json',import.meta.url),'utf8'));

test('Adventurers League service spells resolve while preserving their ordinary component rules',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const catalog=createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  const versions=evidence.versions.map(({version})=>version);
  assert.deepEqual(versions,['8.0','8.1','9.1']);
  assert.ok(evidence.versions.every(({pdfPage,sha256})=>pdfPage===3&&/^[a-f0-9]{64}$/.test(sha256)));
  const ids=evidence.services.map(({id})=>id);
  assert.equal(ids.length,12);
  assert.equal(new Set(ids).size,12);
  assert.equal(evidence.services.filter(({level})=>level<=5).length,10);

  for(const {id, level, feesInGold} of evidence.services){
    assert.deepEqual(Object.keys(feesInGold),versions);
    const {entry}=catalog.lookup(new URLSearchParams({id}));
    assert.equal(entry.kind,'spell',id);
    assert.equal(entry.ruleset,evidence.ruleset,id);
    assert.equal(entry.spell.level,level,id);
    assert.equal(entry.source.usage,'cc-by-4.0',id);
    assert.match(entry.text,/[А-ЯЁа-яё]/,id);
    const matching=catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matching.some(candidate=>candidate.id===id),id);
  }

  const changed=evidence.services.filter(({feesInGold})=>new Set(Object.values(feesInGold)).size>1);
  assert.deepEqual(changed.map(({id})=>id),['srd51:2014:spell:raise-dead','srd51:2014:spell:true-resurrection']);
  for(const [{id,feesInGold},componentPrice] of [[changed[0],500],[changed[1],25000]]){
    const {materialReferences}=catalogWithMaterialReferences(catalog,new URLSearchParams({id,includeMaterials:'1'}),{lookup:true});
    assert.equal(materialReferences.length,1,id);
    const {price,consumption}=materialReferences[0].materials;
    assert.match(price.text.replace(/\s/g,''),new RegExp('(?:^|[^0-9])'+componentPrice+'зм'),id);
    assert.equal(consumption.kind,'consumed',id);
    assert.ok(Object.values(feesInGold).every(fee=>fee!==componentPrice),id);
  }
});
