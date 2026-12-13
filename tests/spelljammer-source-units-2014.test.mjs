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
test('all sixteen Spelljammer ships have exact public equipment and vehicle listing identities', () => {
 const {entries,publicListings}=report.additionalSections.vessels;
 assert.equal(publicListings.detailAccess,'requires-book-access');
 assert.equal(publicListings.vehicles.url,'https://www.dndbeyond.com/vehicles');
 assert.equal(publicListings.equipment.url,'https://www.dndbeyond.com/equipment?filter-source=90');
 for(const source of [publicListings.vehicles,publicListings.equipment]){
  assert.match(source.sha256,/^[a-f\d]{64}$/);
  assert.ok(source.bytes>0);
 }
 assert.equal(new Set(entries.map(({listing})=>listing.equipmentUrl)).size,16);
 assert.equal(new Set(entries.map(({listing})=>listing.vehicleUrl)).size,16);
 for(const {heading,listing} of entries){
  const slug=heading.toLowerCase().replaceAll(' ','-');
  assert.equal(new URL(listing.vehicleUrl).pathname,'/vehicles/'+slug);
  assert.match(new URL(listing.equipmentUrl).pathname,new RegExp('^/equipment/[0-9]+-'+slug+'$'));
  assert.ok(listing.priceGold===null||Number.isSafeInteger(listing.priceGold)&&listing.priceGold>0,heading);
  assert.equal(listing.speed.filter(row=>row.mode==='fly').length,1,heading);
  assert.ok(listing.speed.every(row=>Number.isSafeInteger(row.feet)&&row.feet>0&&row.milesPerHour>0),heading);
  assert.ok(listing.components.length&&listing.components.every(row=>row.count>0&&Number.isSafeInteger(row.count)),heading);
 }
 const ships=new Map(entries.map(({heading,listing})=>[heading,listing]));
 assert.deepEqual([...ships].filter(([,listing])=>listing.priceGold===null).map(([name])=>name),['Tyrant Ship']);
 assert.deepEqual(ships.get('Turtle Ship').speed,[{mode:'fly',feet:25,milesPerHour:3},{mode:'swim',feet:25,milesPerHour:3}]);
 assert.deepEqual(ships.get('Scorpion Ship').speed,[{mode:'unspecified',feet:30,milesPerHour:3.5},{mode:'fly',feet:30,milesPerHour:3.5}]);
 assert.deepEqual(ships.get('Squid Ship').components,[{kind:'ballista',count:2},{kind:'mangonel',count:1},{kind:'piercing-ram',count:1}]);
 assert.equal(ships.get('Space Galleon').priceGold,30000);
});

test('Spelljammer item listings retain four distinct source-160 identities and explicit qualifications', () => {
 const {entries,publicListing,detailAccess}=report.additionalSections.magicItems;
 const byId=new Map(read('scope-register-2014.json').records.map(row=>[row.id,row]));
 assert.equal(detailAccess,'redirected-to-publisher-store');
 assert.equal(publicListing.url,'https://www.dndbeyond.com/magic-items?filter-source=90');
 assert.deepEqual([publicListing.sourceId,publicListing.source],[90,'Spelljammer: Adventures in Space']);
 assert.match(publicListing.sha256,/^[a-f\d]{64}$/);
 assert.ok(publicListing.bytes>0);
 assert.deepEqual(entries.map(row=>[row.heading,row.rarity,row.attunement,new URL(row.entryUrl).pathname]),[
  ['Fish Suit','very-rare',{required:false},'/magic-items/5439866-fish-suit'],
  ['Spelljamming Helm','rare',{required:true,qualification:'spellcaster'},'/magic-items/5439867-spelljamming-helm'],
  ['Talarith','legendary',{required:true,qualification:'reigar-creator'},'/magic-items/5439868-talarith'],
  ['Wildspace Orrery','uncommon',{required:false},'/magic-items/5439869-wildspace-orrery']
 ]);
 assert.equal(new Set(entries.map(row=>row.observationId)).size,4);
 for(const row of entries){
  const observed=byId.get(row.observationId);
  assert.equal(observed?.section,'items');
  assert.equal(observed.names.en.toLowerCase(),row.heading.toLowerCase());
  assert.ok(observed.sourceIds.includes('160'));
  assert.equal(row.type,'wondrous');
 }
 assert.deepEqual(entries[0].speedModes,['fly','swim']);
 assert.equal(entries[2].damageType,'force');
 const bestiary=read('spelljammer-bestiary-source-units-2014.json');
 const talarith=bestiary.entries.find(row=>row.anchor==='#Talarith');
 assert.equal(entries[2].observationId,talarith.observationId);
 assert.equal(entries[2].attunement.qualification,talarith.metadata.attunement);
});
