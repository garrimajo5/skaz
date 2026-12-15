import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { classProgression } from '../server/class-progression.mjs';
import { previewSpellcastingLevels } from '../scripts/rehearse-multiclass-spellcasting-2014.mjs';

const row=(classId,level)=>({classId,level,confirmed:1});
const pair=(wizard,companion,level)=>previewSpellcastingLevels([row('wizard',wizard),row(companion,level)]);

test('M09 rounds Ranger down and Artificer up without raising the Wizard’s own spell circle',()=>{
 const ranger=pair(3,'ranger',3);
 const artificer=pair(3,'artificer',3);
 assert.deepEqual(ranger.shared,{effectiveCasterLevel:4,slots:[4,3,0,0,0,0,0,0,0]});
 assert.deepEqual(artificer.shared,{effectiveCasterLevel:5,slots:[4,3,2,0,0,0,0,0,0]});
 assert.deepEqual(ranger.classCircles,{wizard:2,ranger:1});
 assert.deepEqual(artificer.classCircles,{wizard:2,artificer:1});
 assert.deepEqual(previewSpellcastingLevels([row('artificer',3),row('wizard',3)]),artificer);
});

test('M01 and M02 have different class eligibility at the same total character level',()=>{
 const before=pair(6,'artificer',3);
 const artificerRaised=pair(6,'artificer',4);
 const wizardRaised=pair(7,'artificer',3);
 assert.deepEqual(artificerRaised,before);
 assert.deepEqual(artificerRaised.shared,{effectiveCasterLevel:8,slots:[4,3,3,2,0,0,0,0,0]});
 assert.deepEqual(artificerRaised.classCircles,{wizard:3,artificer:1});
 assert.deepEqual(wizardRaised.shared,{effectiveCasterLevel:9,slots:[4,3,3,3,1,0,0,0,0]});
 assert.deepEqual(wizardRaised.classCircles,{wizard:4,artificer:1});
});

test('single Spellcasting uses the Wizard table and Pact Magic remains a separate pool',()=>{
 assert.deepEqual(pair(3,'ranger',1),{
  shared:{effectiveCasterLevel:null,slots:[4,2,0,0,0,0,0,0,0]},
  classCircles:{wizard:2,ranger:0},
  pact:null,
 });
 assert.deepEqual(pair(3,'warlock',3),{
  shared:{effectiveCasterLevel:null,slots:[4,2,0,0,0,0,0,0,0]},
  classCircles:{wizard:2},
  pact:{circle:2,count:2},
 });
 const advancedPact=pair(3,'warlock',11);
 assert.deepEqual(advancedPact.classCircles,{wizard:2});
 assert.deepEqual(advancedPact.pact,{circle:5,count:3});
});

test('the verified slot table witnesses agree without treating unknown class data as zero',()=>{
 const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
 const rows=read('wizard-multiclass-2014').slotTableWitness.rows;
 assert.equal(rows.length,20);
 for(const {effectiveCasterLevel,spellSlots} of rows){
  assert.deepEqual(classProgression('wizard',effectiveCasterLevel).progression.spellSlots,spellSlots);
 }
 const tasha=read('legacy-2014-tasha-artificer-start-and-progression').entries.find(entry=>entry.source.version.includes('таблица класса'));
 const artificerRows=tasha.text.split('\n').filter(line=>/^\d+ \/ /u.test(line));
 assert.equal(artificerRows.length,20);
 for(const line of artificerRows){
  const [level,,,,,slots]=line.split(' / ');
  const actual=classProgression('wizard',Math.ceil(Number(level)/2)).progression.spellSlots.slice(0,5);
  assert.deepEqual(actual,slots.split(', ').map(Number),'Artificer '+level);
 }
 const sparse=[row('wizard',3)];
 sparse.length=2;
 for(const classes of [
  sparse,
  [row('wizard',3),row('ranger',null)],
  [row('wizard',3),{...row('ranger',3),confirmed:0}],
  [row('wizard',3),row('Воин / Волшебник',3)],
  [row('wizard',3),row('fighter',3)],
  [row('wizard',3),row('wizard',3)],
  [row('wizard',3),row('ranger',18)],
  [row('wizard',3),row('ranger',3),row('artificer',3)],
 ])assert.equal(previewSpellcastingLevels(classes),null);
});
