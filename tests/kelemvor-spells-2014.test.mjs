import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createCatalog} from '../server/catalog.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const record = read('kelemvor-spell-evidence-2014');

test('Kelemvor spell mentions resolve in the catalog and retain the standard flameskull spell list',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const catalog=createCatalog(db);
  catalog.installBundled({version:catalog.previewBundled().version});
  catalog.importEntries(read('phb-2014-spell-summaries-2-5'),{apply:true});
  catalog.importEntries(read('legacy-2014-flameskull'),{apply:true});
  const lookup = id => catalog.lookup(new URLSearchParams({id})).entry;

  assert.match(record.source.sha256,/^[a-f0-9]{64}$/);
  assert.equal(record.source.pages,15);
  const {flameskull,illusionist}=record.casters;
  assert.equal(record.scenes.length,4);
  assert.equal(flameskull.spells.length,6);
  assert.equal(flameskull.remains.length,2);
  assert.equal(illusionist.spells.length,14);
  const rows=[...record.scenes.map(row=>row.spell),...flameskull.spells,...flameskull.remains,...illusionist.spells];
  const distinct=new Map();
  for(const {id,level} of rows){
    if(distinct.has(id))assert.equal(distinct.get(id),level,id);
    distinct.set(id,level);
  }
  assert.equal(distinct.size,24);
  assert.equal(Math.max(...distinct.values()),4);
  for(const [id,level] of distinct){
    const entry=lookup(id);
    assert.equal(entry.kind,'spell');
    assert.equal(entry.ruleset,record.ruleset);
    assert.equal(entry.spell.level,level);
    assert.match(entry.source.usage,/^(cc-by-4\.0|original-summary)$/);
    assert.ok(entry.text.trim(),id);
    const matches=catalog.search(new URLSearchParams({kind:'spell',q:entry.name.ru,level:String(level)})).entries;
    assert.ok(matches.some(match=>match.id===id),id);
  }
  const standard=lookup(flameskull.baselineId);
  assert.deepEqual(new Set(standard.links),new Set([...flameskull.spells,...flameskull.remains].map(spell=>spell.id)));
  const variation=record.scenes.find(row=>row.context==='flameskull-conditional-replacement');
  assert.deepEqual(variation.pages,[11,12]);
  assert.ok(!standard.links.includes(variation.spell.id));
  assert.equal(lookup(variation.spell.id).spell.level,lookup('srd51:2014:spell:fireball').spell.level);
});
