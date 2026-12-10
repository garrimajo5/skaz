import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-combining-magical-effects.json',import.meta.url),'utf8'));
const [rule]=validateCatalog(pack);
const aid='srd51:2014:spell:aid';
const bless='srd51:2014:spell:bless';

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer=createCatalog(database);
  const reader=createCatalog(database,{visible:isReviewedCatalogEntry});
  writer.installBundled({ version:writer.previewBundled().version });
  return {writer,reader};
}

test('the 2014 rule opens through ordinary search and links to the two cited spell cards', t => {
  const {writer,reader}=fixture(t);
  const before=writer.coverage().total;
  assert.equal(writer.importEntries(pack).added,1);
  assert.equal(writer.coverage().total,before);
  assert.equal(writer.importEntries(pack,{apply:true}).added,1);
  assert.equal(writer.importEntries(pack,{apply:true}).unchanged,1);
  assert.equal(writer.coverage().total,before+1);
  const search = q => reader.search(new URLSearchParams({ q, kind:'mechanic', mechanicCategory:'spellcasting' }));
  for (const query of ['Совмещение магических эффектов','Combining Magical Effects']) {
    assert.deepEqual(search(query).entries.map(card=>card.id),[rule.id]);
  }
  const {entry,related}=reader.lookup(new URLSearchParams({ id:rule.id }));
  assert.deepEqual(entry,rule);
  assert.deepEqual(related.map(card=>card.id).sort(),[aid,bless]);
  assert.match(entry.text,/Эффекты разных заклинаний могут действовать вместе/);
  assert.match(entry.text,/используй самый сильный эффект на время перекрытия/);
  assert.match(entry.text,/равны по силе, действует наложенное последним/);
  assert.match(entry.text,/Два наложения «Благословения» дают цели одну дополнительную к4/);
  assert.match(entry.text,/При «Помощи» на \+5 и \+10 хитов один больший бонус, \+10/);
  assert.match(entry.text,/отмечать вручную с учётом решений мастера/);
  assert.match(entry.source.version,/поправка к Книге игрока 2014/);
});

test('a different private entry with the same ID stays unchanged and cannot become public', t => {
  const {writer,reader}=fixture(t);
  const edited={...rule,text:'Личное правило кампании.'};
  writer.importEntries({schemaVersion:1,entries:[edited]},{apply:true});
  assert.equal(isReviewedCatalogEntry(edited),false);
  assert.throws(()=>writer.importEntries(pack,{apply:true}),{status:409});
  assert.deepEqual(writer.lookup(new URLSearchParams({ id:rule.id })).entry,edited);
  assert.throws(()=>reader.lookup(new URLSearchParams({ id:rule.id })),{status:404});
});
