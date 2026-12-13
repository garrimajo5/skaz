import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const report = read('spelljammer-bestiary-source-units-2014.json');
const families = read('spelljammer-source-units-2014.json');
const {entries} = report;
const key = text => text.toLocaleLowerCase('en').replace(/[\u2018\u2019]/g,"'");

test('the 88 publisher anchors preserve group, creature, item, and source-only evidence separately', () => {
  const totals=new Map();
  let parent;
  for (const [position,entry] of entries.entries()) {
    assert.match(entry.anchor,/^#[a-zA-Z0-9]+$/);
    if (entry.parent) assert.equal(entry.parent,parent);
    else parent=entry.anchor;
    if (entry.type==='group') {
      assert.equal(entry.parent,undefined);
      assert.equal(entries[position+1].parent,entry.anchor);
    }
    totals.set(entry.type,(totals.get(entry.type)??0)+1);
  }
  assert.equal(new Set(entries.map(({anchor})=>anchor)).size,88);
  assert.deepEqual(Object.fromEntries(totals),{'group':15,'stat-block':72,'magic-item':1});
  assert.equal(report.bodyCoverage,'not-verified');
  assert.equal(report.source.sha256,families.sources.bam.sha256);
  assert.equal(report.source.bytes,families.sources.bam.bytes);
  const brohg=entries.find(row=>row.anchor==='#Brohg');
  assert.deepEqual(brohg,{anchor:'#Brohg',heading:'B’rohg',type:'stat-block',listing:'brohg',
    metadata:{challenge:6,creatureType:'giant',size:'huge',alignment:'any'}});
  const talarith=entries.find(row=>row.anchor==='#Talarith');
  assert.deepEqual(talarith,{anchor:'#Talarith',heading:'Talarith',parent:'#Reigar',type:'magic-item',observationId:'dndsu:items:4501',
    listing:'talarith',metadata:{type:'wondrous',rarity:'legendary',attunement:'reigar-creator'}});
  assert.deepEqual(Object.values(report.publicListings).map(({entryUrl})=>new URL(entryUrl).pathname),
    ['/monsters/2821157-brohg','/magic-items/5439868-talarith']);
  for (const {sha256,bodyAccess} of Object.values(report.publicListings)) {
    assert.match(sha256,/^[a-f\d]{64}$/);
    assert.equal(bodyAccess,'redirected-to-publisher-store');
  }
});

test('each matched title joins the pinned observations within the correct kind and book', () => {
  const records = new Map(read('scope-register-2014.json').records.map(row=>[row.id,row]));
  const matched=entries.filter(row=>row.observationId);
  assert.equal(new Set(matched.map(row=>row.observationId)).size,72);
  for (const row of matched) {
    const observed=records.get(row.observationId);
    assert.ok(observed,row.observationId);
    assert.equal(observed.section,row.type==='magic-item'?'items':'bestiary');
    assert.equal(key(observed.names.en),key(row.heading));
    assert.ok(observed.sourceIds.includes('160'));
  }
  const byAnchor = new Map(entries.map(row=>[row.anchor,row]));
  for (const {bestiary} of families.groups) {
    for (const row of bestiary) assert.equal(byAnchor.get(new URL(row.url).hash)?.observationId,row.observationId);
  }
});
