import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-six-faces-temple.json', import.meta.url), 'utf8'));
const [abishai, eidolon, statue] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const install = (catalog, apply) => catalog.importEntries(pack, { apply, withBundledLinks: true });
const darkness = 'srd51:2014:spell:darkness';
const dispel = 'srd51:2014:spell:dispel-evil-and-good';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader: createCatalog(db, { visible: isReviewedCatalogEntry }) };
}

test('the 2018 temple variants link to their playable rules without inventing a challenge rating for the statue', t => {
  const { writer, reader } = fixture(t);
  const oldDarkness = lookup(reader, darkness);
  const oldDispel = lookup(reader, dispel);
  const initial = writer.coverage().total;
  assert.equal(install(writer, false).added, 3);
  assert.throws(() => lookup(reader, statue.id), { status: 404 });
  assert.equal(install(writer, true).added, 3);
  assert.equal(install(writer, true).unchanged, 3);
  assert.equal(writer.coverage().total, initial + 3);

  for(const entry of [abishai,eidolon,statue]){
    assert.ok(isReviewedCatalogEntry(entry));
    assert.deepEqual(lookup(reader,entry.id).related.map(({id})=>id),entry.links);
    for(const q of Object.values(entry.name)){
      const params = new URLSearchParams({ q, kind: entry.kind });
      if(entry.kind==='monster')params.set('challenge',entry.monster.challenge);
      else params.set('mechanicCategory','combat');
      assert.deepEqual(reader.search(params).entries,[entry]);
    }
  }
  assert.equal(statue.monster,undefined);
  assert.equal(reader.search(new URLSearchParams({q:statue.name.en,kind:'monster',challenge:'0'})).total,0);
  assert.deepEqual(lookup(reader,darkness),oldDarkness);
  assert.deepEqual(lookup(reader,dispel),oldDispel);
  assert.match(abishai.text,/Два удара скимитаром и один укус/);
  assert.match(abishai.text,/Ползущая тьма \(восстановление на 6\).*в пределах 120 футов без компонентов.*бонусным действием.*до 60 футов/);
  assert.match(eidolon.text,/ему не нужны воздух, еда, питьё и сон/i);
  assert.match(eidolon.text,/5 \(1к10\) урона силовым полем.*Внутри Священной статуи этот урон не получает/);
  assert.match(eidolon.text,/Божественный ужас.*60 футов.*Мудрости СЛ 15.*1 минуту.*ошеломлена.*В конце каждого своего хода может повторить спасбросок.*24 часа/);
  assert.match(statue.text,/Без обитателя это предмет/);
  assert.match(statue.text,/КД 19.*95 \(10к10 \+ 40\).*25 футов/);
  assert.match(statue.text,/0 хитов.*бонусным действием.*изгоняют или вытесняют.*свободном месте в пределах 5 футов/);
  assert.match(statue.text,/43 \(6к12 \+ 4\).*60\/240 футов.*37 \(6к10 \+ 4\)/);
});

test('the authored mechanic requires both full text and structured effects, and local replacements remain private', t => {
  const { writer, reader } = fixture(t);
  for(const field of ['text','mechanic']){
    const invalid = {...statue};
    delete invalid[field];
    assert.throws(()=>validateCatalog({schemaVersion:1,entries:[invalid]}),{status:422});
  }
  const personal = {...statue,links:[dispel],text:statue.text + ' Личное правило.'};
  writer.importEntries({schemaVersion:1,entries:[personal]},{apply:true});
  assert.ok(!isReviewedCatalogEntry(personal));
  assert.throws(()=>install(writer,true),{status:409});
  assert.throws(()=>lookup(reader,eidolon.id),{status:404});
  assert.throws(()=>lookup(reader,statue.id),{status:404});
  assert.deepEqual(lookup(writer,statue.id).entry,personal);
});
