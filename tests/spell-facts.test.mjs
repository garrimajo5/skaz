import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{bundledCatalog}from'../server/bundled-catalog.mjs';import{definitions,records,render,coverage}from'../scripts/build-spell-facts.mjs';import Facts from'../client/spell-facts.js';
const entries=bundledCatalog().bundle.entries.filter(e=>e.kind==='spell'),get=slug=>entries.find(e=>e.id==='srd51:2014:spell:'+slug);
test('40 licensed spells produce repeatable facts for checked snapshots; 279 others are explicitly uncovered',()=>{
 assert.equal(Facts.count,68);assert.equal(entries.length,319);assert.equal(entries.filter(e=>Facts.summary(e,5)!==null).length,40);assert.equal(render(),readFileSync(new URL('../client/spell-facts.js',import.meta.url),'utf8').replaceAll('\r\n','\n'));
 assert.deepEqual(coverage(),JSON.parse(readFileSync(new URL('../catalog/spell-quick-facts.coverage.json',import.meta.url),'utf8')));assert.equal(coverage().uncovered.length,279);
 const facts=records();for(const id of coverage().covered){const r=facts[id];assert.equal(r.source.usage,'cc-by-4.0');assert.ok(r.source.attribution.includes('Wizards of the Coast'));assert.ok(r.source.url.includes('SRD_CC_v5.1.pdf'));const f=r.facts,dice=f.damage||f.healing;if(dice)assert.ok(r.text.includes(dice[0]+'d'+dice[1]),id);if(f.save)assert.ok(r.text.includes({str:'Силы',dex:'Ловкости',con:'Телосложения',wis:'Мудрости'}[f.save]),id);}
});
test('2014 cantrips use total character thresholds, not class level or 2024 damage',()=>{
 for(const[level,dice]of[[1,'1к4'],[4,'1к4'],[5,'2к4'],[10,'2к4'],[11,'3к4'],[16,'3к4'],[17,'4к4'],[20,'4к4']])assert.equal(Facts.summary(get('vicious-mockery'),level),'спас МДР · '+dice+' психический');
 assert.match(Facts.summary(get('vicious-mockery'),undefined),/1к4 психический \(база\)/);assert.match(Facts.summary(get('chill-touch'),5),/дальн. атака · 2к8 некротический/);
});
test('healing and leveled damage are marked base; projectiles and successful save retain their qualifiers',()=>{
 assert.equal(Facts.summary(get('cure-wounds'),5),'лечение 1к8+мод. (база)');assert.equal(Facts.summary(get('healing-word'),5),'лечение 1к4+мод. (база)');
 assert.equal(Facts.summary(get('magic-missile'),5),'3×(1к4+1) силовое поле (база)');assert.equal(Facts.summary(get('fireball'),5),'спас ЛОВ · 8к6 огонь (база) · успех: ½');assert.equal(Facts.summary(get('hold-person'),5),'спас МДР · паралич гуманоида');
 assert.equal(Object.keys(definitions).length,40);
});
test('changed personal snapshots, source versions, edition and circle never inherit facts by name or ID alone',()=>{
 for(const change of[e=>e.text+=' Local house rule',e=>e.source.version+=' edited',e=>e.source.url='https://example.com',e=>e.ruleset='5e-2024',e=>e.kind='item',e=>e.spell.level=1,e=>e.id='personal:mockery']){const e=structuredClone(get('vicious-mockery'));change(e);assert.equal(Facts.calculate(e,5),null);assert.equal(Facts.summary(e,5),null);}
 assert.equal(Facts.summary(null,5),null);assert.equal(Facts.summary(get('druidcraft'),5),null);
});

test('structured cantrip facts scale at total-level boundaries without Russian presentation',()=>{
 const entry=get('acid-splash'),before=structuredClone(entry);
 for(const[level,count]of[[1,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4],[20,4]]){
  assert.deepEqual(Facts.calculate(entry,level),{savingThrow:'dex',attack:null,damage:{dice:{count,sides:6},bonus:0,type:'acid',projectiles:null,basis:'character-level'},healing:null,onSuccessfulSave:null,effect:null});
 }
 assert.deepEqual(entry,before);
});

test('unknown or invalid character level means base dice, never an assumed fifth level',()=>{
 for(const level of[undefined,null,NaN,'5',0,21,4.5]){
  const f=Facts.calculate(get('acid-splash'),level);assert.deepEqual(f.damage.dice,{count:1,sides:6});assert.equal(f.damage.basis,'base');assert.equal(Facts.summary(get('acid-splash'),level),'спас ЛОВ · 1к6 кислота (база)');
 }
});

test('Russian formatter is separate from the rule calculation and does not mutate facts',()=>{
 const f=Facts.calculate(get('acid-splash'),5);f.damage.dice.count=7;const before=structuredClone(f);
 assert.equal(Facts.format(f),'спас ЛОВ · 7к6 кислота');assert.deepEqual(f,before);assert.equal(Facts.calculate(get('acid-splash'),5).damage.dice.count,2);
 for(const[level,dice]of[[4,'1к6'],[5,'2к6'],[10,'2к6'],[11,'3к6'],[16,'3к6'],[17,'4к6']])assert.equal(Facts.format(Facts.calculate(get('acid-splash'),level)),'спас ЛОВ · '+dice+' кислота');
 assert.equal(Facts.format(null),null);
});

test('half-on-save, projectiles, healing modifier and effect are structured facts',()=>{
 const fire=Facts.calculate(get('fireball'),17);assert.deepEqual(fire.damage,{dice:{count:8,sides:6},bonus:0,type:'fire',projectiles:null,basis:'base'});assert.deepEqual(fire.onSuccessfulSave,{damageMultiplier:0.5});assert.equal(fire.savingThrow,'dex');
 assert.deepEqual(Facts.calculate(get('magic-missile'),5).damage,{dice:{count:1,sides:4},bonus:1,type:'force',projectiles:3,basis:'base'});
 assert.deepEqual(Facts.calculate(get('cure-wounds'),5).healing,{dice:{count:1,sides:8},addSpellcastingModifier:true,basis:'base'});assert.equal(Facts.calculate(get('hold-person'),5).effect,'humanoid-paralysis');
 for(const entry of entries)for(const level of[undefined,5,17])assert.equal(Facts.summary(entry,level),Facts.format(Facts.calculate(entry,level)));
});

test('personal changed text with original ID and prototype-like IDs cannot claim checked facts',()=>{
 const e=structuredClone(get('acid-splash'));e.source.usage='personal';e.text+=' Личное изменение: 9d20.';assert.equal(Facts.calculate(e,5),null);assert.equal(Facts.summary(e,5),null);
 for(const id of['__proto__','constructor','toString'])assert.equal(Facts.calculate({...e,id},5),null);
});


test('Acid Splash uses one formula for both reviewed source snapshots', () => {
 const current=get('acid-splash');
 const before=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'))
  .entries.find(entry=>entry.id===current.id);
 assert.match(current.text,/одно видимое существо или два видимых существа/);
 for(const level of [undefined,1,4,5,10,11,16,17]){
  assert.deepEqual(Facts.calculate(before,level),Facts.calculate(current,level));
  assert.equal(Facts.summary(before,level),Facts.summary(current,level));
 }
 const privateCopy=structuredClone(before);
 privateCopy.source.usage='personal';
 assert.equal(Facts.summary(privateCopy,5),null);
 privateCopy.source.usage='cc-by-4.0';
 privateCopy.text+=' Личная правка.';
 assert.equal(Facts.summary(privateCopy,5),null);
});

test('Chill Touch uses the same level thresholds for both reviewed card versions', () => {
 const current=get('chill-touch');
 const before=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'))
  .entries.find(entry=>entry.id===current.id);
 for(const [level,count] of [[undefined,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4]]){
  const facts=Facts.calculate(current,level);
  assert.deepEqual(facts.damage.dice,{count,sides:8});
  assert.deepEqual(Facts.calculate(before,level),facts);
  assert.equal(Facts.summary(before,level),Facts.summary(current,level));
 }
 assert.equal(Facts.calculate({...current,text:current.text+' Личная правка.'},5),null);
});


test('Fireball keeps one exact base summary for both reviewed source snapshots', () => {
 const current=get('fireball');
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const prior=history.entries.find(entry=>entry.id===current.id);
 const expected='спас ЛОВ · 8к6 огонь (база) · успех: ½';
 for(const entry of [prior,current]){
  assert.equal(Facts.summary(entry,5),expected);
  assert.equal(Facts.summary({...entry,text:entry.text+' Ручная правка.'},5),null);
 }
});

test('direct healing uses the same base dice for both reviewed versions', () => {
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 for(const [slug,sides] of [['cure-wounds',8],['healing-word',4]]){
  const current=get(slug);
  const prior=history.entries.find(entry=>entry.id===current.id);
  for(const entry of [prior,current]){
   assert.deepEqual(Facts.calculate(entry,5).healing,{dice:{count:1,sides},addSpellcastingModifier:true,basis:'base'});
   assert.equal(Facts.summary(entry,5),'лечение 1к'+sides+'+мод. (база)');
   assert.equal(Facts.summary({...entry,text:entry.text+' Ручная правка.'},5),null);
  }
 }
});

test('Hold Person describes the same saving throw and effect for both reviewed versions', () => {
 const current=get('hold-person');
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const prior=history.entries.find(entry=>entry.id===current.id);
 for(const entry of [prior,current]){
  const {savingThrow,effect}=Facts.calculate(entry,5);
  assert.deepEqual({savingThrow,effect},{savingThrow:'wis',effect:'humanoid-paralysis'});
  assert.equal(Facts.summary(entry,5),'спас МДР · паралич гуманоида');
  assert.equal(Facts.summary({...entry,text:entry.text+' Ручная правка.'},5),null);
 }
});


test('area spells keep a single base calculation for both reviewed source snapshots', () => {
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const examples=[
  ['thunderwave','con',2,8,'thunder','спас ТЕЛ · 2к8 звук (база) · успех: ½'],
  ['shatter','con',3,8,'thunder','спас ТЕЛ · 3к8 звук (база) · успех: ½'],
  ['burning-hands','dex',3,6,'fire','спас ЛОВ · 3к6 огонь (база) · успех: ½'],
  ['lightning-bolt','dex',8,6,'lightning','спас ЛОВ · 8к6 электричество (база) · успех: ½'],
 ];
 for(const [slug,ability,count,sides,type,summary] of examples){
  const current=get(slug);
  const prior=history.entries.find(entry=>entry.id===current.id);
  for(const entry of [prior,current]){
   const facts=Facts.calculate(entry,5);
   assert.equal(facts.savingThrow,ability);
   assert.deepEqual(facts.damage,{dice:{count,sides},bonus:0,type,projectiles:null,basis:'base'});
   assert.deepEqual(facts.onSuccessfulSave,{damageMultiplier:0.5});
   assert.equal(Facts.summary(entry,5),summary);
   assert.equal(Facts.summary({...entry,text:entry.text+' Личная правка.'},5),null);
  }
 }
});

test('first and second circle combat and healing retain exact base summaries on both reviewed versions', () => {
 const samples=[["guiding-bolt","дальн. атака · 4к6 излучение (база)"],["hellish-rebuke","спас ЛОВ · 2к10 огонь (база) · успех: ½"],["prayer-of-healing","лечение 2к8+мод. (база)"]];
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8')).entries;
 for(const [slug,expected] of samples){
  const card=get(slug),previous=history.find(old=>old.id===card.id);
  assert.ok(previous,card.id);
  assert.equal(Facts.summary(card,9),expected);
  assert.deepEqual(Facts.calculate(card,9),Facts.calculate(previous,9));
  assert.equal(Facts.summary({...card,text:card.text+' Личная заметка.'},9),null);
 }
});

test('ray, cold and necrotic damage retain exact base summaries on both reviewed versions', () => {
 const samples=[["scorching-ray","дальн. атака · 3×(2к6) огонь (база)"],["cone-of-cold","спас ТЕЛ · 8к8 холод (база) · успех: ½"],["blight","спас ТЕЛ · 8к8 некротический (база) · успех: ½"]];
 const history=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8')).entries;
 for(const [slug,expected] of samples){
  const card=get(slug),previous=history.find(old=>old.id===card.id);
  assert.ok(previous,card.id);
  assert.equal(Facts.summary(card,9),expected);
  assert.deepEqual(Facts.calculate(card,9),Facts.calculate(previous,9));
  assert.equal(Facts.summary({...card,text:card.text+' Личная заметка.'},9),null);
 }
});

test('EEPC summaries preserve exact provenance, structured damage and Russian output', () => {
 const packs=['eepc-2014-spell-summaries','eepc-2014-low-circle-summaries','eepc-2014-spell-summaries-2-5'];
 const supplement=packs.flatMap(name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8')).entries);
 const expected=[
  ['catapult','dex','bludgeoning',3,8,false,false,'спас ЛОВ · 3к8 дробящий (база) · обоим при столкновении','спас ЛОВ · 3к8 дробящий (база) · обоим при столкновении'],
  ['aganazzars-scorcher','dex','fire',3,8,false,true,'спас ЛОВ · 3к8 огонь (база) · успех: ½','спас ЛОВ · 3к8 огонь (база) · успех: ½'],
  ['create-bonfire','dex','fire',1,8,true,false,'спас ЛОВ · 1к8 огонь (база)','спас ЛОВ · 2к8 огонь'],
  ['frostbite','con','cold',1,6,true,false,'спас ТЕЛ · 1к6 холод (база)','спас ТЕЛ · 2к6 холод'],
  ['earth-tremor','dex','bludgeoning',1,6,false,false,'спас ЛОВ · 1к6 дробящий (база)','спас ЛОВ · 1к6 дробящий (база)'],
  ['tidal-wave','dex','bludgeoning',4,8,false,true,'спас ЛОВ · 4к8 дробящий (база) · успех: ½','спас ЛОВ · 4к8 дробящий (база) · успех: ½'],
  ["thunderclap","con","thunder",1,6,true,false,"спас ТЕЛ · 1к6 звук (база)","спас ТЕЛ · 2к6 звук"],
  ["dust-devil","str","bludgeoning",1,8,false,true,"спас СИЛ · 1к8 дробящий (база) · успех: ½","спас СИЛ · 1к8 дробящий (база) · успех: ½"],
  ["snillocs-snowball-swarm","dex","cold",3,6,false,true,"спас ЛОВ · 3к6 холод (база) · успех: ½","спас ЛОВ · 3к6 холод (база) · успех: ½"],
  ["erupting-earth","dex","bludgeoning",3,12,false,true,"спас ЛОВ · 3к12 дробящий (база) · успех: ½","спас ЛОВ · 3к12 дробящий (база) · успех: ½"],
 ];
 const group=coverage().supplemental;
 assert.equal(group.total,43);
 assert.equal(group.uncovered.length,31);
 assert.deepEqual(group.covered,[...expected.map(([slug])=>slug),'ice-knife','melfs-minute-meteors'].map(slug=>'eepc:2014:spell:'+slug).sort());
 for(const [slug,save,type,count,sides,cantrip,half,baseText,levelNineText] of expected){
  const card=supplement.find(entry=>entry.id==='eepc:2014:spell:'+slug);
  assert.equal(card.source.usage,'original-summary');
  assert.match(card.text,new RegExp(count+'к'+sides));
  assert.equal(Facts.summary(card,undefined),baseText);
  assert.equal(Facts.summary(card,9),levelNineText);
  for(const [level,scaled] of [[4,1],[5,2],[10,2],[11,3],[16,3],[17,4]]){
   const facts=Facts.calculate(card,level);
   assert.equal(facts.savingThrow,save);
   assert.deepEqual(facts.damage,{dice:{count:cantrip?scaled:count,sides},bonus:0,type,projectiles:null,basis:cantrip?'character-level':'base'});
   assert.deepEqual(facts.onSuccessfulSave,half?{damageMultiplier:0.5}:null);
  }
  for(const change of [
   item=>item.text+=' Личная заметка.',
   item=>item.source.usage='personal',
   item=>item.source.url='https://example.test/spell',
   item=>item.source.version='Личное издание',
   item=>item.spell.level++,
   item=>item.ruleset='5e-2024',
  ]){
   const changed=structuredClone(card);change(changed);
   assert.equal(Facts.summary(changed,9),null);
  }
 }
 assert.equal(Facts.summary(supplement.find(card=>card.id.endsWith(':control-flames')),9),null);
});

test('four Xanathar summaries describe the checked base spell and retain an independent book denominator', () => {
 const packs=['second-circle','third-circle','fifth-circle'].flatMap(part=>
  JSON.parse(readFileSync(new URL('../catalog/legacy-2014-'+part+'-summaries.json',import.meta.url),'utf8')).entries);
 const samples=[
  ["mind-spike",2,"wis","psychic",3,8,"спас МДР · 3к8 психический (база) · успех: ½"],
  ["thunder-step",3,"con","thunder",3,10,"спас ТЕЛ · 3к10 звук (база) · успех: ½"],
  ["synaptic-static",5,"int","psychic",8,6,"спас ИНТ · 8к6 психический (база) · успех: ½"],
  ["dawn",5,"con","radiant",4,10,"спас ТЕЛ · 4к10 излучение (база) · успех: ½"],
 ];
 const group=coverage().xanathar;
 assert.equal(group.total,52);
 assert.equal(group.uncovered.length,39);
 const explicitlyReviewed=['word-of-radiance','primal-savagery','infestation','sickening-radiance','toll-the-dead',
  'dragons-breath','shadow-blade','cause-fear','enemies-abound'];
 assert.deepEqual(group.covered,[...samples.map(([slug])=>slug),...explicitlyReviewed]
  .map(slug=>'legacy:2014:spell:'+slug).sort());
 for(const [slug,level,save,type,count,sides,text] of samples){
  const card=packs.find(entry=>entry.id==='legacy:2014:spell:'+slug);
  assert.equal(card.spell.level,level);
  assert.equal(card.source.title,'Xanathar’s Guide to Everything');
  assert.equal(card.source.usage,'original-summary');
  assert.match(card.text,new RegExp(count+'к'+sides));
  const result={savingThrow:save,attack:null,damage:{dice:{count,sides},bonus:0,type,projectiles:null,basis:'base'},
   healing:null,onSuccessfulSave:{damageMultiplier:0.5},effect:null};
  for(const level of [undefined,1,9,20]){
   assert.deepEqual(Facts.calculate(card,level),result);
   assert.equal(Facts.summary(card,level),text);
  }
  for(const change of [
   item=>item.text+=' Личная заметка.',
   item=>item.source.usage='personal',
   item=>item.source.url='https://example.test/spell',
   item=>item.source.version='Личное издание',
   item=>item.spell.level++,
   item=>item.ruleset='5e-2024',
  ]){
   const changed=structuredClone(card);change(changed);
   assert.equal(Facts.summary(changed,9),null);
  }
 }
 assert.equal(Facts.summary(packs.find(card=>card.id==='legacy:2014:spell:summon-lesser-demons'),9),null);
});

test('Xanathar cantrip damage scales by total level and Sickening Radiance uses base dice on a failed save', () => {
 const packs=['cantrip','fourth-circle'].flatMap(part=>
  JSON.parse(readFileSync(new URL('../catalog/legacy-2014-'+part+'-summaries.json',import.meta.url),'utf8')).entries);
 const samples=[
  ['word-of-radiance','con',null,'radiant','спас ТЕЛ','излучение',6],
  ['primal-savagery',null,'melee','acid','рукоп. атака','кислота',10],
  ['infestation','con',null,'poison','спас ТЕЛ','яд',6],
 ];
 for(const [slug,save,attack,type,label,dmg,sides] of samples){
  const card=packs.find(entry=>entry.id==='legacy:2014:spell:'+slug);
  for(const [level,count] of [[undefined,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4]]){
   const facts=Facts.calculate(card,level);
   assert.equal(facts.savingThrow,save);
   assert.equal(facts.attack,attack);
   assert.deepEqual(facts.damage,{dice:{count,sides},bonus:0,type,projectiles:null,basis:level?'character-level':'base'});
   assert.equal(facts.onSuccessfulSave,null);
   assert.equal(Facts.summary(card,level),label+' · '+count+'к'+sides+' '+dmg+(level?'':' (база)'));
  }
  assert.equal(Facts.summary({...card,text:card.text+' Личная заметка.'},9),null);
 }
 const card=packs.find(entry=>entry.id==='legacy:2014:spell:sickening-radiance');
 assert.match(card.text,/впервые за ход/);
 assert.match(card.text,/одну степень истощения/);
 for(const level of [undefined,1,9,20]){
  const facts=Facts.calculate(card,level);
  assert.deepEqual(facts.damage.dice,{count:4,sides:10});
  assert.equal(facts.savingThrow,'con');
  assert.equal(facts.onSuccessfulSave,null);
  assert.equal(Facts.summary(card,level),'спас ТЕЛ · 4к10 излучение (база)');
 }
});

test('Toll the Dead retains both dice and their condition at the same cantrip tier', () => {
 const {entries}=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-cantrip-summaries.json',import.meta.url),'utf8'));
 const card=entries.find(entry=>entry.id==='legacy:2014:spell:toll-the-dead');
 assert.match(card.text,/не полный запас хитов/);
 for(const [level,count] of [[undefined,1],[0,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4]]){
  const facts=Facts.calculate(card,level);
  assert.equal(facts.savingThrow,'wis');
  assert.deepEqual(facts.damage,{
   dice:{count,sides:8},bonus:0,type:'necrotic',projectiles:null,basis:level?'character-level':'base',
   alternative:{when:'target-missing-hit-points',dice:{count,sides:12}},
  });
  assert.equal(facts.onSuccessfulSave,null);
  assert.equal(Facts.format(facts),'спас МДР · '+count+'к8 некротический'+
   ' или '+count+'к12 при неполных хитах цели'+(level?'':' (база)'));
 }
 assert.equal(Facts.summary({...card,ruleset:'5e-2024'},17),null);
 assert.equal(Facts.summary({...card,text:card.text+' Личная заметка.'},17),null);
});

test('Ice Knife has an attack and a separate burst that also triggers on a miss', () => {
 const {entries}=JSON.parse(readFileSync(new URL('../catalog/eepc-2014-spell-summaries.json',import.meta.url),'utf8'));
 const card=entries.find(entry=>entry.id==='eepc:2014:spell:ice-knife');
 assert.match(card.text,/взрывается и при попадании, и при промахе/);
 assert.match(card.text,/при успехе урона холодом нет/);
 for(const level of [undefined,1,9,20]){
  const facts=Facts.calculate(card,level);
  assert.equal(facts.attack,'ranged');
  assert.equal(facts.savingThrow,null);
  assert.deepEqual(facts.damage,{dice:{count:1,sides:10},bonus:0,type:'piercing',projectiles:null,basis:'base'});
  assert.deepEqual(facts.burst,{trigger:'hit-or-miss',savingThrow:'dex',damage:{dice:{count:2,sides:6},type:'cold',basis:'base'}});
  assert.equal(facts.onSuccessfulSave,null);
  assert.equal(Facts.format(facts),'дальн. атака · 1к10 колющий (база) · взрыв при любом исходе атаки: спас ЛОВ, 2к6 холод');
 }
 assert.equal(Facts.summary({...card,text:card.text+' Личная заметка.'},9),null);
 assert.equal(Facts.summary({...card,source:{...card.source,version:'Другая редакция'}},9),null);
});

test('Xanathar spell summaries retain chosen damage and condition boundaries without assuming a target', () => {
 const cards=['first-circle','second-circle','third-circle'].flatMap(part=>
  JSON.parse(readFileSync(new URL('../catalog/legacy-2014-'+part+'-summaries.json',import.meta.url),'utf8')).entries);
 const spell=slug=>cards.find(card=>card.id==='legacy:2014:spell:'+slug);
 const breath=spell('dragons-breath'), blade=spell('shadow-blade'), fear=spell('cause-fear'), enemies=spell('enemies-abound');
 for(const level of [undefined,1,9,20]){
  const facts=Facts.calculate(breath,level);
  assert.equal(facts.savingThrow,'dex');
  assert.deepEqual(facts.damage,{dice:{count:3,sides:6},bonus:0,types:['acid','cold','fire','lightning','poison'],projectiles:null,basis:'base'});
  assert.deepEqual(facts.onSuccessfulSave,{damageMultiplier:0.5});
  assert.equal(Facts.format(facts),'спас ЛОВ · 3к6 (база) · тип урона на выбор · успех: ½');
  assert.equal(Facts.calculate(blade,level).attack,null);
  assert.equal(Facts.calculate(blade,level).effect,'shadow-weapon-low-light');
  assert.equal(Facts.summary(blade,level),'2к8 психический (база) · преимущество атаки клинком по цели в полумраке или темноте');
  assert.equal(Facts.calculate(fear,level).damage,null);
  assert.equal(Facts.summary(fear,level),'спас МДР · испуг перед заклинателем при провале');
  assert.equal(Facts.calculate(enemies,level).onSuccessfulSave,null);
  assert.equal(Facts.summary(enemies,level),'спас ИНТ · иммунитет к испугу: автоматический успех');
 }
 for(const card of [breath,blade,fear,enemies]){
  assert.equal(Facts.summary({...card,text:card.text+' Ручная правка.'},9),null);
 }
});

test('ongoing area summaries preserve their trigger timing and refer to each separate meteor explosion', () => {
 const stock=bundledCatalog().bundle.entries;
 const {entries:old}=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const {entries:eepc}=JSON.parse(readFileSync(new URL('../catalog/eepc-2014-spell-summaries-2-5.json',import.meta.url),'utf8'));
 const scenarios=[
  ["srd51","moonbeam","con","radiant",2,10,"enter-or-start-in-area","спас ТЕЛ · 2к10 излучение (база) · успех: ½ · первый вход за ход или начало хода внутри"],
  ["srd51","cloudkill","con","poison",5,8,"enter-or-start-in-area","спас ТЕЛ · 5к8 яд (база) · успех: ½ · первый вход за ход или начало хода внутри"],
  ["srd51","insect-plague","con","piercing",4,10,"appearance-enter-or-end-in-area","спас ТЕЛ · 4к10 колющий (база) · успех: ½ · появление области, первый вход за ход или конец хода внутри"],
  ["srd51","flaming-sphere","dex","fire",2,6,"ram-or-end-near-sphere","спас ЛОВ · 2к6 огонь (база) · успех: ½ · таран сферой или конец хода в 5 фт от неё"],
  ["eepc","melfs-minute-meteors","dex","fire",2,6,"per-meteor-explosion","спас ЛОВ · 2к6 огонь (база) · успех: ½ · за каждый взрыв"],
 ];
 for(const [prefix,slug,save,type,count,sides,effect,label] of scenarios){
  const id=prefix+':2014:spell:'+slug, card=[...stock,...eepc].find(entry=>entry.id===id);
  const prior=old.find(entry=>entry.id===id);
  for(const snapshot of prior?[card,prior]:[card]){
   const facts=Facts.calculate(snapshot,9);
   assert.equal(facts.savingThrow,save);
   assert.deepEqual(facts.damage,{dice:{count,sides},bonus:0,type,projectiles:null,basis:'base'});
   assert.deepEqual(facts.onSuccessfulSave,{damageMultiplier:0.5});
   assert.equal(facts.effect,effect);
   assert.equal(Facts.format(facts),label);
  }
  assert.equal(Facts.summary({...card,text:card.text+' Решение мастера.'},9),null);
 }
});

test('area control summaries do not invent repeated saves, damage or lost reactions', () => {
 const {entries:old}=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const scenarios=[
  ["entangle","str","restrain-on-cast-in-area","в области при сотворении · провал: опутывание","новый спасбросок только за вход не требуется"],
  ["grease","dex","prone-on-cast-enter-or-end","при появлении жира под ногами, входе или конце хода внутри · провал: ничком","Такой же спасбросок требуется при входе в область или завершении в ней хода"],
  ["web","dex","restrain-on-own-turn-in-web","начало хода внутри или вход в свой ход · провал: опутывание","когда оно входит в неё в свой ход"],
  ["stinking-cloud","con","lose-action-start-fully-inside","начало хода целиком внутри · провал: тратит действие","Полностью находящееся внутри в начале своего хода"],
  ["faerie-fire","dex","outlines-on-cast","в области при сотворении · провал: подсветка","даже если она вышла из куба"],
 ];
 for(const [slug,save,effect,label,detail] of scenarios){
  const card=get(slug), prior=old.find(entry=>entry.id===card.id);
  assert.ok(card.text.includes(detail),slug);
  for(const snapshot of [card,prior]){
   const facts=Facts.calculate(snapshot,9);
   assert.deepEqual(facts,{savingThrow:save,attack:null,damage:null,healing:null,onSuccessfulSave:null,effect});
   assert.equal(Facts.format(facts),'спас '+{str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ'}[save]+' · '+label);
  }
  assert.equal(Facts.summary({...card,text:card.text+' Личное правило.'},9),null);
 }
});

test('conditions, movement and recurring damage stay distinct in four checked spell summaries', () => {
 const {entries:old}=JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json',import.meta.url),'utf8'));
 const cases=[
  ["spike-growth",null,[2,4,"piercing"],"every-five-feet-on-spikes","2к4 колющий (база) · за каждые 5 фт пути по шипам"],
  ["black-tentacles","dex",[3,6,"bludgeoning"],"tentacles-restrain-or-repeat-damage","спас ЛОВ · 3к6 дробящий (база) · первый вход за ход или начало хода внутри · провал: урон и опутывание · уже опутанным щупальцами: урон без броска в начале хода внутри"],
  ["slow","wis",null,"slow-repeat-at-end-of-turn","спас МДР · до 6 целей · повтор спасброска в конце хода цели"],
  ["hypnotic-pattern","wis",null,"charm-if-sees-pattern","спас МДР · в области и видит узор · провал: очарование, недееспособность и скорость 0"],
 ];
 for(const [slug,save,dice,effect,label] of cases){
  const card=get(slug), prior=old.find(entry=>entry.id===card.id);
  const damage=dice?{dice:{count:dice[0],sides:dice[1]},bonus:0,type:dice[2],projectiles:null,basis:'base'}:null;
  for(const snapshot of [card,prior]){
   const facts=Facts.calculate(snapshot,9);
   assert.deepEqual(facts,{savingThrow:save,attack:null,damage,healing:null,onSuccessfulSave:null,effect});
   assert.equal(Facts.format(facts),label);
  }
  assert.equal(Facts.summary({...card,text:card.text+' Личная договорённость.'},9),null);
 }
});

test('three exact 2014 starter spells distinguish on-hit saves from weapon bonuses', () => {
 const phbPacks=['phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5']
  .flatMap(file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8')).entries);
 const fromPhb=name=>phbPacks.find(entry=>entry.id==='phb:2014:spell:'+name);
 const ray=fromPhb('ray-of-sickness');
 const favor=get('divine-favor');
 const mantle=fromPhb('crusaders-mantle');
 assert.deepEqual(coverage().playerHandbook.covered,[mantle.id,ray.id,'phb:2014:spell:thorn-whip']);
 const poison=Facts.calculate(ray,9);
 assert.equal(poison.attack,'ranged');
 assert.equal(poison.savingThrow,null);
 assert.equal(poison.onSuccessfulSave,null);
 assert.deepEqual(poison.damage.dice,{count:2,sides:8});
 assert.deepEqual(poison.onHitSave,{ability:'con',onFailure:'poisoned',until:'end-of-casters-next-turn'});
 assert.equal(Facts.summary(ray,9),'дальн. атака · 2к8 яд (база) · при попадании: спас ТЕЛ, провал: отравление до конца твоего следующего хода');
 for(const [entry,recipient,radiusFeet,caption] of [
  [favor,'caster',null,'+1к4 излучение к твоим попаданиям оружием'],
  [mantle,'nonhostile-aura',30,'+1к4 излучение к попаданиям оружием · ты и невраждебные существа в ауре 30 фт'],
 ]){
  const facts=Facts.calculate(entry,9);
  assert.equal(facts.damage,null);
  assert.equal(facts.attack,null);
  assert.deepEqual(facts.weaponHitBonus,{dice:{count:1,sides:4},type:'radiant',recipient,radiusFeet});
  assert.equal(Facts.summary(entry,9),caption);
 }
 for(const entry of [ray,favor,mantle]){
  assert.equal(Facts.summary({...entry,text:entry.text+' Личная правка.'},9),null);
  assert.equal(Facts.summary({...entry,source:{...entry.source,usage:'personal'}},9),null);
  assert.equal(Facts.summary({...entry,ruleset:'5e-2024'},9),null);
 }
});

test('Ice Storm displays both damage types under a single saving throw and one base label', () => {
 const entry = get('ice-storm');
 const facts = Facts.calculate(entry, 17);
 assert.equal(facts.savingThrow, 'dex');
 assert.deepEqual(facts.damage, {
  dice:{count:2,sides:8}, bonus:0, type:'bludgeoning', projectiles:null, basis:'base',
  additional:[{dice:{count:4,sides:6},type:'cold'}],
 });
 assert.deepEqual(facts.onSuccessfulSave, {damageMultiplier:0.5});
 assert.equal(Facts.format(facts), 'спас ЛОВ · 2к8 дробящий + 4к6 холод (база) · успех: ½');
 assert.deepEqual(Facts.calculate(entry, undefined), facts);
 assert.equal(Facts.summary({...entry,text:entry.text+' Личная правка.'}, 17), null);
});

test('2014 Thorn Whip scales at character thresholds and rejects a personal snapshot', () => {
 const entry = JSON.parse(readFileSync(new URL('../catalog/phb-2014-low-circle-summaries.json', import.meta.url), 'utf8'))
  .entries.find(card=>card.id==='phb:2014:spell:thorn-whip');
 for (const [level,count] of [[4,1],[5,2],[10,2],[11,3],[16,3],[17,4]]) {
  const facts = Facts.calculate(entry, level);
  assert.equal(facts.attack, 'melee');
  assert.equal(facts.savingThrow, null);
  assert.deepEqual(facts.damage.dice, {count,sides:6});
  assert.equal(Facts.format(facts), 'рукоп. атака · '+count+'к6 колющий');
 }
 assert.equal(Facts.summary(entry, undefined), 'рукоп. атака · 1к6 колющий (база)');
 assert.equal(Facts.calculate({...entry,text:entry.text+' Личная правка.'}, 17), null);
});
