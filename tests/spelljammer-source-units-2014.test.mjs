import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const report = read('spelljammer-source-units-2014.json');

test('Spelljammer publisher contents separate six playable entries and eighteen individual stat blocks', () => {
  const {sources,groups} = report;
  assert.equal(report.ruleset,'5e-2014');
  assert.equal(report.evidence,'public-publisher-contents');
  assert.equal(report.bodyCoverage,'not-verified');
  assert.deepEqual(groups.map(({family,bestiary})=>[family,bestiary.length]),
    [['astral-elf',5],['autognome',1],['giff',3],['hadozee',3],['plasmoid',3],['thri-kreen',3]]);
  const rows=groups.flatMap(({playable,bestiary})=>[playable,...bestiary]);
  assert.equal(new Set(rows.map(({observationId})=>observationId)).size,24);
  assert.equal(new Set(rows.map(({url})=>url)).size,24);
  for (const [book,source] of Object.entries(sources)) {
    assert.match(source.sha256,/^[a-f\d]{64}$/);
    assert.ok(source.bytes>0);
    assert.equal(new URL(source.url).pathname,'/sources/dnd/sais/'+book);
  }
  for (const {book,url} of rows) {
    const link=new URL(url);
    assert.equal(link.origin,'https://www.dndbeyond.com');
    assert.equal(link.pathname,book==='aag'?'/sources/sais/aag/character-options':'/sources/sais/bam/bestiary');
    assert.ok(link.hash);
  }
  const autognome=groups.find(({family})=>family==='autognome');
  assert.equal(autognome.playable.heading,autognome.bestiary[0].heading);
  assert.equal(autognome.playable.book,'aag');
  assert.equal(autognome.bestiary[0].book,'bam');
});

test('each publisher heading matches one pinned index observation within its own section', () => {
  const records = new Map(read('scope-register-2014.json').records.map(row=>[row.id,row]));
  function requireMatch(row,book,section) {
    const observed=records.get(row.observationId);
    assert.ok(observed,row.observationId);
    assert.equal(row.book,book);
    assert.equal(observed.section,section);
    assert.equal(observed.names.en.toLowerCase(),row.heading.toLowerCase());
    assert.ok(observed.sourceIds.includes('160'));
  }
  for (const {playable,bestiary} of report.groups) {
    requireMatch(playable,'aag','race');
    for (const row of bestiary) requireMatch(row,'bam','bestiary');
  }
});

test('the AAG contents keep the two backgrounds and sixteen named vessels separate', () => {
 const {backgrounds,vessels}=report.additionalSections;
 assert.equal(new URL(backgrounds.sectionUrl).hash,'#Backgrounds');
 assert.equal(new URL(vessels.sectionUrl).hash,'#SpelljammerVessels');
 assert.deepEqual(backgrounds.entries.map(({heading})=>heading),['Astral Drifter','Wildspacer']);
 assert.deepEqual(vessels.entries.map(({heading})=>heading),[
  'Bombard','Damselfly Ship','Flying Fish Ship','Hammerhead Ship','Lamprey Ship','Living Ship',
  'Nautiloid','Nightspider','Scorpion Ship','Shrike Ship','Space Galleon','Squid Ship',
  'Star Moth','Turtle Ship','Tyrant Ship','Wasp Ship'
 ]);
 const records=read('scope-register-2014.json').records.filter(row=>row.sourceIds?.includes('160'));
 const byId=new Map(records.map(row=>[row.id,row]));
 for(const {heading,url,observationId} of backgrounds.entries){
  const observed=byId.get(observationId);
  assert.equal(observed?.section,'backgrounds');
  assert.equal(observed.names.en,heading);
  assert.equal(new URL(url).pathname,'/sources/sais/aag/character-options');
 }
 const key=text=>text.toLocaleLowerCase('en');
 for(const {heading,url,exactNameObservations} of vessels.entries){
  assert.equal(new URL(url).pathname,'/sources/sais/aag/astral-adventuring');
  assert.deepEqual(exactNameObservations,records.filter(row=>key(row.names.en)===key(heading)).map(row=>row.id));
 }
 assert.equal(new Set([...backgrounds.entries,...vessels.entries].map(({url})=>url)).size,18);
});
