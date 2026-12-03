import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {auditSpellGap,loadSpellPublisherEvidence} from '../scripts/audit-spell-catalog-gap-2014.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const load = name => JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const index = load('dndsu-spell-index-metadata');
const sources = load('numeric-source-scope-policy-2014');
const evidence = loadSpellPublisherEvidence();
const aliases = load('dndsu-name-aliases');
const entries = bundledCatalog().bundle.entries;
const inputs = {index,sources,evidence,aliases,entries};

test('public 5e14 completeness audit reconciles distinct official index pages without assigning an approved total', ()=>{
  const result = auditSpellGap(inputs);
  assert.deepEqual(result,load('spell-catalog-gap-2014'));
  assert.equal(result.canonicalDenominator,null);
  assert.equal(result.counts.observed,524);
  assert.equal(result.counts.hasNoBundledMatch,205);
  assert.equal(result.counts.distinctCardsMatched,319);
  assert.equal(result.counts.phbPublisherLinks,42);
  assert.equal(result.counts.publisherLinks,205);
  assert.equal(result.counts.openPublisherPdfLinks,43);
  assert.deepEqual(result.byLevel,[22,30,34,32,22,25,17,8,8,7]);
  assert.equal(result.missing.length,new Set(result.missing.map(row=>row.id)).size);
  assert.equal(result.missing.filter(row=>row.sourceIds.length>1).length,47);
  assert.equal(result.review.length,0);
  assert.equal(result.bySource.find(row=>row.sourceId==='109').missing,95);
  assert.ok(result.missing.some(row=>row.en.toLowerCase()==='armor of agathys' &&
    row.publisher.sourceId==='102'&&row.publisher.url==='https://www.dndbeyond.com/spells/2310-armor-of-agathys'));
  assert.equal(new Set(result.missing.map(row=>row.publisher.url)).size,205);
  assert.equal(result.missing.find(row=>row.en.toLowerCase()==='create magen').publisher.sourceId,'120');
  assert.match(result.missing.find(row=>row.en.toLowerCase()==='absorb elements').openPublisherPdf,
    /^https:\/\/media\.wizards\.com\/2015\/downloads\/dnd\/EE_PlayersCompanion\.pdf#page=/);
  assert.equal(result.missing.find(row=>row.en.toLowerCase()==='gravity sinkhole').publisher.url,
    'https://www.dndbeyond.com/spells/416802-gravity-sinkhole');
});

test('same title on a different circle, unknown sources and multiple candidates require review', ()=>{
  const matched = index.records.find(row=>row.en.toLowerCase()==='fireball');
  const fireball = entries.find(row=>row.id==='srd51:2014:spell:fireball');
  const {fields}=matched;
  const choose=(records,cards)=>auditSpellGap({...inputs,index:{...index,records},entries:cards,aliases:[]});
  assert.equal(choose([{...matched,fields:{...fields,level:4}}],[fireball]).review[0].reason,'level-conflict');
  assert.equal(choose([{...matched,sourceIds:['9999']}],[fireball]).review[0].reason,'source-eligibility');
  assert.equal(choose([matched],[fireball,{...fireball,id:'alternative:2014:spell:fireball'}]).review[0].reason,'ambiguous-title');
  assert.throws(()=>choose([matched,matched],[fireball]),/Duplicate observation ID/);
});

test('publication gaps treat a trusted reference link separately from a full card or a personal match', ()=>{
  const observed = index.records.find(row=>row.en.toLowerCase()==='armor of agathys');
  const entry = {
    id:'reference:2014:spell:armor-of-agathys', kind:'spell', ruleset:'5e-2014',
    name:{ru:observed.ru,en:observed.en},
    source:{usage:'reference-only',url:'https://www.dndbeyond.com/spells/2310-armor-of-agathys'},
  };
  const pick=card=>auditSpellGap({...inputs,index:{...index,records:[observed]},entries:[card],aliases:[]});
  assert.equal(pick(entry).counts.bundledReferenceOnly,1);
  assert.equal(pick(entry).counts.bundledOpen,0);
  assert.equal(pick(entry).counts.hasNoBundledMatch,0);
  assert.equal(pick({...entry,source:{...entry.source,usage:'personal'}}).counts.hasNoBundledMatch,1);
});
