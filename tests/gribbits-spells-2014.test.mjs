import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createCatalog} from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const record = read('gribbits-spell-evidence-2014');

test('Gribbits spell entries are playable without importing a printed sheet discrepancy',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const catalog=createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  catalog.importEntries(read('phb-2014-low-circle-summaries'),{apply:true});

  assert.match(record.source.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(record.characterSheets.map(sheet=>[sheet.page,sheet.spells.length]),[[13,0],[14,0],[15,5]]);
  const rows=record.characterSheets.flatMap(sheet=>sheet.spells);
  const exceptions=rows.filter(row=>row.printedLevel!==row.rulesLevel);
  assert.deepEqual(exceptions,[{id:'srd51:2014:spell:detect-magic',printedLevel:0,rulesLevel:1}]);
  for(const {id,rulesLevel} of rows){
    const entry=catalog.lookup(new URLSearchParams({id})).entry;
    assert.equal(entry.kind,'spell');
    assert.equal(entry.ruleset,record.ruleset);
    assert.equal(entry.spell.level,rulesLevel);
    assert.ok(entry.text.trim(),id);
    assert.match(entry.source.usage,/^(cc-by-4\.0|original-summary)$/);
    const matches=catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(rulesLevel)})).entries;
    assert.ok(matches.some(match=>match.id===id),id);
  }
  const id=exceptions[0].id;
  const entry=catalog.lookup(new URLSearchParams({id})).entry;
  assert.equal(entry.spell.ritual,true);
  assert.equal(entry.spell.concentration,true);
  const cantrips=catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:'0'})).entries;
  assert.ok(!cantrips.some(match=>match.id===id));
});
