import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {isKnownBundledUpgrade, validateCatalog} from '../server/catalog.mjs';
import {readFileSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
// Manually checked against these bundled SRD 5.1 texts (2014). No text parsing
// or inference runs in the product. Full exact text guards changed snapshots.
export const definitions={
 'spike-growth':{damage:[2,4],type:'piercing',effect:'every-five-feet-on-spikes'},
 'black-tentacles':{save:'dex',damage:[3,6],type:'bludgeoning',effect:'tentacles-restrain-or-repeat-damage'},
 'slow':{save:'wis',effect:'slow-repeat-at-end-of-turn'},
 'hypnotic-pattern':{save:'wis',effect:'charm-if-sees-pattern'},
 'entangle':{save:'str',effect:'restrain-on-cast-in-area'},
 'grease':{save:'dex',effect:'prone-on-cast-enter-or-end'},
 'web':{save:'dex',effect:'restrain-on-own-turn-in-web'},
 'stinking-cloud':{save:'con',effect:'lose-action-start-fully-inside'},
 'faerie-fire':{save:'dex',effect:'outlines-on-cast'},
 'moonbeam':{save:'con',damage:[2,10],type:'radiant',half:true,effect:'enter-or-start-in-area'},
 'cloudkill':{save:'con',damage:[5,8],type:'poison',half:true,effect:'enter-or-start-in-area'},
 'insect-plague':{save:'con',damage:[4,10],type:'piercing',half:true,effect:'appearance-enter-or-end-in-area'},
 'flaming-sphere':{save:'dex',damage:[2,6],type:'fire',half:true,effect:'ram-or-end-near-sphere'},
 'cure-wounds':{healing:[1,8],modifier:true},
 'divine-favor':{weaponHitBonus:{damage:[1,4],type:'radiant',recipient:'caster'}},
 'healing-word':{healing:[1,4],modifier:true},
 'acid-splash':{save:'dex',damage:[1,6],type:'acid',cantrip:true},
 'chill-touch':{attack:'ranged',damage:[1,8],type:'necrotic',cantrip:true},
 'fire-bolt':{attack:'ranged',damage:[1,10],type:'fire',cantrip:true},
 'eldritch-blast':{attack:'ranged',damage:[1,10],type:'force',cantripProjectiles:true},
 'produce-flame':{attack:'ranged',damage:[1,8],type:'fire',cantrip:true},
 'shocking-grasp':{attack:'melee',damage:[1,8],type:'lightning',cantrip:true},
 'ray-of-frost':{attack:'ranged',damage:[1,8],type:'cold',cantrip:true},
 'poison-spray':{save:'con',damage:[1,12],type:'poison',cantrip:true},
 'sacred-flame':{save:'dex',damage:[1,8],type:'radiant',cantrip:true},
 'vicious-mockery':{save:'wis',damage:[1,4],type:'psychic',cantrip:true},
 'burning-hands':{save:'dex',damage:[3,6],type:'fire',half:true},
 'magic-missile':{damage:[1,4],bonus:1,projectiles:3,type:'force'},
 'thunderwave':{save:'con',damage:[2,8],type:'thunder',half:true},
 'shatter':{save:'con',damage:[3,8],type:'thunder',half:true},
 'fireball':{save:'dex',damage:[8,6],type:'fire',half:true},
 'lightning-bolt':{save:'dex',damage:[8,6],type:'lightning',half:true},
 'guiding-bolt':{attack:'ranged',damage:[4,6],type:'radiant'},
 'hellish-rebuke':{save:'dex',damage:[2,10],type:'fire',half:true},
 'prayer-of-healing':{healing:[2,8],modifier:true},
 'scorching-ray':{attack:'ranged',damage:[2,6],projectiles:3,type:'fire'},
 'ice-storm':{save:'dex',damage:[2,8],type:'bludgeoning',additionalDamage:[{dice:[4,6],type:'cold'}],half:true},
 'cone-of-cold':{save:'con',damage:[8,8],type:'cold',half:true},
 'blight':{save:'con',damage:[8,8],type:'necrotic',half:true},
 'hold-person':{save:'wis',effect:'humanoid-paralysis'},
};
const eepcPacks=[
 'eepc-2014-spell-summaries',
 'eepc-2014-low-circle-summaries',
 'eepc-2014-spell-summaries-2-5',
 'legacy-2014-sixth-circle-summaries',
 'legacy-2014-seventh-circle-summaries',
 'legacy-2014-upper-circle-summaries',
];
const readEntries=file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8')).entries;
const eepcEntries=eepcPacks.flatMap(readEntries)
 .filter(entry=>entry.id.startsWith('eepc:2014:spell:'));
const eepcDefinitions={
 'eepc:2014:spell:melfs-minute-meteors':{save:'dex',damage:[2,6],type:'fire',half:true,effect:'per-meteor-explosion'},
 'eepc:2014:spell:ice-knife':{attack:'ranged',damage:[1,10],type:'piercing',burst:{trigger:'hit-or-miss',save:'dex',damage:[2,6],type:'cold'}},
 'eepc:2014:spell:catapult':{save:'dex',damage:[3,8],type:'bludgeoning',effect:'both-on-collision'},
 'eepc:2014:spell:aganazzars-scorcher':{save:'dex',damage:[3,8],type:'fire',half:true},
 'eepc:2014:spell:create-bonfire':{save:'dex',damage:[1,8],type:'fire',cantrip:true},
 'eepc:2014:spell:frostbite':{save:'con',damage:[1,6],type:'cold',cantrip:true},
 'eepc:2014:spell:earth-tremor':{save:'dex',damage:[1,6],type:'bludgeoning'},
 'eepc:2014:spell:tidal-wave':{save:'dex',damage:[4,8],type:'bludgeoning',half:true},
 'eepc:2014:spell:thunderclap':{save:'con',damage:[1,6],type:'thunder',cantrip:true},
 'eepc:2014:spell:dust-devil':{save:'str',damage:[1,8],type:'bludgeoning',half:true},
 'eepc:2014:spell:snillocs-snowball-swarm':{save:'dex',damage:[3,6],type:'cold',half:true},
 'eepc:2014:spell:erupting-earth':{save:'dex',damage:[3,12],type:'bludgeoning',half:true},
};
const xgeTitle='Xanathar’s Guide to Everything';
const eepcTitle='Elemental Evil Player’s Companion';
const legacySpellPacks=['cantrip','first-circle','second-circle','third-circle','fourth-circle','fifth-circle',
 'sixth-circle','seventh-circle','upper-circle'];
const xgeEntries=legacySpellPacks.flatMap(pack=>readEntries('legacy-2014-'+pack+'-summaries'))
 .filter(entry=>entry.kind==='spell'&&entry.source.title===xgeTitle);
const xgeDefinitions={
 'legacy:2014:spell:dragons-breath':{save:'dex',damage:[3,6],types:['acid','cold','fire','lightning','poison'],half:true},
 'legacy:2014:spell:shadow-blade':{damage:[2,8],type:'psychic',effect:'shadow-weapon-low-light'},
 'legacy:2014:spell:cause-fear':{save:'wis',effect:'frightened-of-caster'},
 'legacy:2014:spell:enemies-abound':{save:'int',effect:'frightened-immunity-auto-success'},
 'legacy:2014:spell:word-of-radiance':{save:'con',damage:[1,6],type:'radiant',cantrip:true},
 'legacy:2014:spell:primal-savagery':{attack:'melee',damage:[1,10],type:'acid',cantrip:true},
 'legacy:2014:spell:infestation':{save:'con',damage:[1,6],type:'poison',cantrip:true},
 'legacy:2014:spell:sickening-radiance':{save:'con',damage:[4,10],type:'radiant'},
 'legacy:2014:spell:toll-the-dead':{save:'wis',damage:[1,8],type:'necrotic',cantrip:true,damageAlternative:{when:'target-missing-hit-points',sides:12}},
 'legacy:2014:spell:mind-spike':{save:'wis',damage:[3,8],type:'psychic',half:true},
 'legacy:2014:spell:thunder-step':{save:'con',damage:[3,10],type:'thunder',half:true},
 'legacy:2014:spell:synaptic-static':{save:'int',damage:[8,6],type:'psychic',half:true},
 'legacy:2014:spell:dawn':{save:'con',damage:[4,10],type:'radiant',half:true},
};
const phbTitle="Player's Handbook";
const phbEntries=['phb-2014-low-circle-summaries','phb-2014-spell-summaries-2-5'].flatMap(readEntries);
const phbDefinitions={
 'phb:2014:spell:thorn-whip':{attack:'melee',damage:[1,6],type:'piercing',cantrip:true},
 'phb:2014:spell:ray-of-sickness':{
  attack:'ranged',damage:[2,8],type:'poison',
  onHitSave:{ability:'con',onFailure:'poisoned',until:'end-of-casters-next-turn'},
 },
 'phb:2014:spell:crusaders-mantle':{
  weaponHitBonus:{damage:[1,4],type:'radiant',recipient:'nonhostile-aura',radiusFeet:30},
 },
};
const supplementaryBooks=[
 {title:eepcTitle,entries:eepcEntries,definitions:eepcDefinitions},
 {title:xgeTitle,entries:xgeEntries,definitions:xgeDefinitions},
 {title:phbTitle,entries:phbEntries,definitions:phbDefinitions},
];
export function records(){
 const {bundle,upgrades}=bundledCatalog();
 const history=readEntries('history/2026-11-28/bundled-catalog');
 const additionalHistory=[
  ...readEntries('history/2026-12-10/named-spell-limits-prior'),
  ...readEntries('history/2026-12-10/phb-errata-main-rules-prior'),
 ];
 const withReviewedPredecessor=['spike-growth','black-tentacles','slow','hypnotic-pattern','entangle','grease','web','stinking-cloud','faerie-fire','moonbeam','cloudkill','insect-plague','flaming-sphere','acid-splash','chill-touch','fireball','cure-wounds','healing-word','hold-person','thunderwave','shatter','burning-hands','lightning-bolt','fire-bolt','ray-of-frost','eldritch-blast','produce-flame','shocking-grasp','poison-spray','sacred-flame','vicious-mockery','magic-missile','guiding-bolt','hellish-rebuke','prayer-of-healing','scorching-ray','cone-of-cold','blight'];
 const core=Object.fromEntries(Object.entries(definitions).map(([slug,facts])=>{
  const id='srd51:2014:spell:'+slug;
  const entry=bundle.entries.find(card=>card.id===id);
  if(!entry||entry.ruleset!=='5e-2014'||entry.source.usage!=='cc-by-4.0')throw Error('Missing licensed source '+id);
  const record={source:entry.source,level:entry.spell.level,text:entry.text,facts};
  if(withReviewedPredecessor.includes(slug)){
   const previous=[history.find(card=>card.id===id)];
   const intermediate=additionalHistory.find(card=>card.id===id);
   if(intermediate)previous.push(intermediate);
   const [after,...predecessors]=[entry,...previous].map(card=>validateCatalog({schemaVersion:1,entries:[card]})[0]);
   record.predecessors=predecessors.map(before=>{
    if(before.spell.level!==after.spell.level||!isKnownBundledUpgrade(before,after,upgrades)){
     throw Error('Missing verified spell snapshot pair: '+id);
    }
    return {source:before.source,text:before.text};
   });
  }
  return [id,record];
 }));
 for(const book of supplementaryBooks){
  for(const [id,facts] of Object.entries(book.definitions)){
   const entry=book.entries.find(card=>card.id===id);
   if(!entry||entry.ruleset!=='5e-2014'||entry.kind!=='spell'||entry.source.usage!=='original-summary'||
    entry.source.title!==book.title)throw Error('Missing reviewed spell card '+id);
   core[id]={source:entry.source,level:entry.spell.level,text:entry.text,facts};
  }
 }
 return core;
}
export function render(){return `// Generated by scripts/build-spell-facts.mjs from checked D&D 2014 cards.
// SRD attribution and the provenance of each original summary stay with its exact snapshot.
const SkazSpellFacts = (()=>{
 const records=${JSON.stringify(records())};
 // Edit this generator, then run node scripts/build-spell-facts.mjs.
 // Rule calculation contains codes/numbers only; Russian belongs to format().
 function cantripScalingCount(level){return level>=17?4:level>=11?3:level>=5?2:1;}
 /** Pure calculation for exact checked snapshots; unknown level retains base dice.
  * Dice are {count, sides} per hit; projectiles count separately resolved attacks.
  * Damage basis is character-level or base; healing remains a base spell effect.
  * Damage alternatives state the condition; the calculation does not assume target HP.
  * Additional damage parts use the same resolution as the main damage.
  * A burst is resolved separately from the attack, using its own save and trigger.
  */
 function matchesSnapshot(entry,snapshot){
  return !!snapshot&&entry.source?.usage===snapshot.source.usage&&entry.source?.version===snapshot.source.version&&
   entry.source?.url===snapshot.source.url&&entry.text===snapshot.text;
 }
 function calculate(entry,level){
  const record=Object.hasOwn(records,entry?.id)?records[entry.id]:null;
  if(!record||entry.ruleset!=='5e-2014'||entry.kind!=='spell'||entry.spell?.level!==record.level)return null;
  if(!matchesSnapshot(entry,record)&&!record.predecessors?.some(snapshot=>matchesSnapshot(entry,snapshot)))return null;
  const f=record.facts,knownLevel=Number.isInteger(level)&&level>=1&&level<=20;
  const scale=knownLevel&&(f.cantrip||f.cantripProjectiles)?cantripScalingCount(level):null;
  const damageDiceCount=f.damage?(f.cantrip&&scale!==null?scale:f.damage[0]):null;
  const projectiles=f.cantripProjectiles?(scale??1):(f.projectiles??null);
  return {
   savingThrow:f.save??null,
   attack:f.attack??null,
   damage:f.damage?{
    dice:{count:damageDiceCount,sides:f.damage[1]},bonus:f.bonus??0,...(f.types?{types:[...f.types]}:{type:f.type}),projectiles,basis:scale!==null?'character-level':'base',
    ...(f.additionalDamage&&{additional:f.additionalDamage.map(part=>({
     dice:{count:part.dice[0],sides:part.dice[1]},type:part.type,
    }))}),
    ...(f.damageAlternative&&{alternative:{
     when:f.damageAlternative.when,dice:{count:damageDiceCount,sides:f.damageAlternative.sides},
    }}),
   }:null,
   ...(f.burst&&{burst:{
    trigger:f.burst.trigger,savingThrow:f.burst.save,
    damage:{dice:{count:f.burst.damage[0],sides:f.burst.damage[1]},type:f.burst.type,basis:'base'},
   }}),
   ...(f.onHitSave&&{onHitSave:{...f.onHitSave}}),
   ...(f.weaponHitBonus&&{weaponHitBonus:{
    dice:{count:f.weaponHitBonus.damage[0],sides:f.weaponHitBonus.damage[1]},
    type:f.weaponHitBonus.type,recipient:f.weaponHitBonus.recipient,
    radiusFeet:f.weaponHitBonus.radiusFeet??null,
   }}),
   healing:f.healing?{dice:{count:f.healing[0],sides:f.healing[1]},addSpellcastingModifier:!!f.modifier,basis:'base'}:null,
   onSuccessfulSave:f.half?{damageMultiplier:0.5}:null,
   effect:f.effect??null,
  };
 }
 /** Common plain-text presentation for catalog and play; never HTML. */
 function format(facts){
  if(!facts)return null;
  const ru={
   save:'спас ',abilities:{str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР'},attacks:{ranged:'дальн. атака',melee:'рукоп. атака'},
   types:{acid:'кислота',bludgeoning:'дробящий',piercing:'колющий',necrotic:'некротический',fire:'огонь',cold:'холод',poison:'яд',radiant:'излучение',psychic:'психический',force:'силовое поле',thunder:'звук',lightning:'электричество'},
   healing:'лечение ',modifier:'+мод.',base:' (база)',half:'успех: ½',
   effects:{
    'humanoid-paralysis':'паралич гуманоида','both-on-collision':'обоим при столкновении',
    'enter-or-start-in-area':'первый вход за ход или начало хода внутри',
    'appearance-enter-or-end-in-area':'появление области, первый вход за ход или конец хода внутри',
    'ram-or-end-near-sphere':'таран сферой или конец хода в 5 фт от неё',
    'per-meteor-explosion':'за каждый взрыв',
    'restrain-on-cast-in-area':'в области при сотворении · провал: опутывание',
    'prone-on-cast-enter-or-end':'при появлении жира под ногами, входе или конце хода внутри · провал: ничком',
    'restrain-on-own-turn-in-web':'начало хода внутри или вход в свой ход · провал: опутывание',
    'lose-action-start-fully-inside':'начало хода целиком внутри · провал: тратит действие',
    'outlines-on-cast':'в области при сотворении · провал: подсветка',
    'every-five-feet-on-spikes':'за каждые 5 фт пути по шипам',
    'tentacles-restrain-or-repeat-damage':'первый вход за ход или начало хода внутри · провал: урон и опутывание · уже опутанным щупальцами: урон без броска в начале хода внутри',
    'slow-repeat-at-end-of-turn':'до 6 целей · повтор спасброска в конце хода цели',
    'charm-if-sees-pattern':'в области и видит узор · провал: очарование, недееспособность и скорость 0',
    'shadow-weapon-low-light':'преимущество атаки клинком по цели в полумраке или темноте',
    'frightened-of-caster':'испуг перед заклинателем при провале',
    'frightened-immunity-auto-success':'иммунитет к испугу: автоматический успех',
   },die:'к',separator:' · ',
   burstTriggers:{'hit-or-miss':'взрыв при любом исходе атаки'},
   onHit:'при попадании',failure:'провал',conditions:{poisoned:'отравление'},
   deadlines:{'end-of-casters-next-turn':'до конца твоего следующего хода'},
   weaponHitRecipients:{caster:'к твоим попаданиям оружием','nonhostile-aura':'к попаданиям оружием'},
   auraRecipients:{'nonhostile-aura':'ты и невраждебные существа в ауре'},
   feet:'фт',
   chosenType:'тип урона на выбор',or:' или ',damageConditions:{'target-missing-hit-points':'при неполных хитах цели'},
  };
  const dice=value=>value.count+ru.die+value.sides,parts=[];
  if(facts.savingThrow)parts.push(ru.save+ru.abilities[facts.savingThrow]);
  if(ru.attacks[facts.attack])parts.push(ru.attacks[facts.attack]);
  if(facts.damage){const d=facts.damage,roll=dice(d.dice)+(d.bonus?'+'+d.bonus:'');
   const alternative=d.alternative;
   const typeLabel=d.type?' '+ru.types[d.type]:'';
   const label=(d.projectiles>1?d.projectiles+'×('+roll+')':roll)+typeLabel;
   const alternativeLabel=alternative?ru.or+dice(alternative.dice)+' '+ru.damageConditions[alternative.when]:'';
   const additional=d.additional?.map(part=>dice(part.dice)+' '+ru.types[part.type])??[];
   const combined=[label,...additional].join(' + ');
   parts.push(combined+alternativeLabel+(d.basis==='base'?ru.base:''));
   if(d.types)parts.push(ru.chosenType);
  }
  if(facts.burst){
   const b=facts.burst;
   parts.push(ru.burstTriggers[b.trigger]+': '+ru.save+ru.abilities[b.savingThrow]+', '+dice(b.damage.dice)+' '+ru.types[b.damage.type]);
  }
  if(facts.onHitSave){
   const f=facts.onHitSave;
   parts.push(ru.onHit+': '+ru.save+ru.abilities[f.ability]+', '+ru.failure+': '+ru.conditions[f.onFailure]+' '+ru.deadlines[f.until]);
  }
  if(facts.weaponHitBonus){
   const w=facts.weaponHitBonus;
   const aura=w.radiusFeet===null?'':ru.separator+ru.auraRecipients[w.recipient]+' '+w.radiusFeet+' '+ru.feet;
   parts.push('+'+dice(w.dice)+' '+ru.types[w.type]+' '+ru.weaponHitRecipients[w.recipient]+aura);
  }
  if(facts.healing){const h=facts.healing;parts.push(ru.healing+dice(h.dice)+(h.addSpellcastingModifier?ru.modifier:'')+ru.base);}
  if(facts.onSuccessfulSave?.damageMultiplier===0.5)parts.push(ru.half);
  if(facts.effect)parts.push(ru.effects[facts.effect]);
  return parts.join(ru.separator);
 }
 function summary(entry,level){return format(calculate(entry,level));}
 return {calculate,format,summary,count:Object.keys(records).length};
})();
if(typeof module!=='undefined')module.exports=SkazSpellFacts;
`;}
export function coverage(){
 const all=bundledCatalog().bundle.entries.filter(e=>e.kind==='spell').map(e=>e.id).sort();
 const reviewed=records();
 const covered=all.filter(id=>Object.hasOwn(reviewed,id));
 const bookCoverage=(source,entries)=>{
  const ids=entries.map(entry=>entry.id).sort();
  return {source,usage:'original-summary',total:ids.length,
   covered:ids.filter(id=>Object.hasOwn(reviewed,id)),uncovered:ids.filter(id=>!Object.hasOwn(reviewed,id))};
 };
 return {
  ruleset:'5e-2014',source:'SRD 5.1',usage:'cc-by-4.0',total:all.length,covered,
  uncovered:all.filter(id=>!Object.hasOwn(reviewed,id)),
  supplemental:bookCoverage(eepcTitle,eepcEntries),
  xanathar:bookCoverage(xgeTitle,xgeEntries),
  playerHandbook:bookCoverage(phbTitle,phbEntries),
  limitations:'Only exact saved source snapshots receive quick facts. Others retain range/concentration/ritual and their full source card. Effects and upcasting are not applied automatically.',
 };
}
if(process.argv[1]===fileURLToPath(import.meta.url)){await writeFile(new URL('../client/spell-facts.js',import.meta.url),render());await writeFile(new URL('../catalog/spell-quick-facts.coverage.json',import.meta.url),JSON.stringify(coverage(),null,2)+'\n');}
