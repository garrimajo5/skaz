import {isReviewedCatalogEntry} from './catalog.mjs';

export const artilleristSubclassId='artificer-artillerist';
export const artilleristSourceKey='class-specialty-v12-artillerist';
const stepSourcePrefix='class-specialty-v13-artillerist-';
export const artilleristStepSourceKey=eventKey=>stepSourcePrefix+eventKey;
export const isArtilleristSourceKey=key=>key===artilleristSourceKey||typeof key==='string'&&key.startsWith(stepSourcePrefix);

const spellId=name=>'srd51:2014:spell:'+name;
// Tasha's Cauldron of Everything, p. 17. Thresholds are Artificer class levels.
const table=[
 {threshold:3,level:1,spells:['shield','thunderwave']},
 {threshold:5,level:2,spells:['scorching-ray','shatter']},
 {threshold:9,level:3,spells:['fireball','wind-wall']},
 {threshold:13,level:4,spells:['ice-storm','wall-of-fire']},
 {threshold:17,level:5,spells:['cone-of-cold','wall-of-force']},
];
const available=level=>table.filter(row=>row.threshold<=level)
 .flatMap(({threshold,level,spells})=>spells.map(name=>({threshold,level,catalogId:spellId(name)})));

export function artilleristSpellThreshold(catalogId){
 return table.find(({spells})=>spells.some(name=>spellId(name)===catalogId))?.threshold??null;
}

function artilleristClass(graph){
 const choice=graph?.subclasses?.find(row=>row.subclassId===artilleristSubclassId&&row.origin==='confirmed');
 return graph?.classes.find(row=>row.key===choice?.classKey&&row.classId==='artificer'&&row.confirmed===1);
}

export function isArtilleristSpellOrigin(row,graph){
 const artillerist=artilleristClass(graph);
 return !!artillerist&&isArtilleristSourceKey(row?.sourceKey)&&row.state==='always-prepared'&&artillerist.key===row.classKey&&
  available(artillerist.level).some(rule=>rule.catalogId===row.catalogId);
}

export function planArtilleristPreparation(snapshot,previous,next,characterLevel,lookup,eventKey=null){
 // An initial confirmation needs only the independently confirmed Artificer level.
 if(characterLevel!==null&&(!Number.isSafeInteger(characterLevel)||characterLevel<1||characterLevel>20||
   next.classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level))||
   next.classes.reduce((sum,row)=>sum+row.level,0)!==characterLevel))return null;
 const artillerist=artilleristClass(next);
 if(!artillerist)return null;
 const old=artilleristClass(previous);
 const before=old?.key===artillerist.key?old.level:0;
 const gained=available(artillerist.level).filter(rule=>rule.threshold>before);
 if(!gained.length)return null;

 const sourceKey=eventKey===null?artilleristSourceKey:artilleristStepSourceKey(eventKey);
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const addCards=[],addSources=[],grants=[],unavailable=[];
 for(const rule of gained){
  const key=rule.catalogId;
  const entry=owned.get(key)??lookup?.(key);
  const existing=next.spells.find(row=>row.catalogId===key&&row.sourceKey===sourceKey);
  const reason=existing?'spell-origin-conflict':
   entry?.spell?.level!==rule.level||!isReviewedCatalogEntry(entry)?'spell-card-unconfirmed':
   !owned.has(key)&&owned.size+addCards.length>=1000?'spellbook-capacity':
   next.spells.length+addSources.length>=3000?'spell-source-capacity':null;
  if(reason){
   unavailable.push({...rule,reason});
   continue;
  }
  if(!owned.has(key))addCards.push(entry);
  addSources.push({catalogId:key,sourceKey,classKey:artillerist.key,state:'always-prepared'});
  grants.push({...rule,sourceKey});
 }
 return {addCards,addSources,review:{subclassId:artilleristSubclassId,grants,unavailable}};
}

const unavailableReasons=new Set(['spell-origin-conflict','spell-card-unconfirmed','spellbook-capacity','spell-source-capacity']);
const fields=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function validateArtilleristSpellReview(review,{event,newClass,subclasses,specialtyChoice}={}){
 if(!event||event.heroAfter>20||newClass?.classId!=='artificer'||newClass.key!==event.classKey||
   !subclasses?.some(row=>row.classKey===event.classKey&&row.subclassId===artilleristSubclassId&&row.origin==='confirmed')||
   !fields(review,['subclassId','grants','unavailable'])||review.subclassId!==artilleristSubclassId||
   !Array.isArray(review.grants)||!Array.isArray(review.unavailable))throw new Error('Invalid Artillerist spell review');
 const before=specialtyChoice?.newlyConfirmed?0:event.classBefore;
 const sourceKey=specialtyChoice?.newlyConfirmed?artilleristStepSourceKey(event.key):artilleristSourceKey;
 const eligible=available(event.classAfter).filter(rule=>rule.threshold>before);
 const rules=new Map(eligible.map(rule=>[rule.catalogId,rule]));
 const validate=(row,isGrant)=>{
  const rule=rules.get(row?.catalogId);
  if(!rule||!fields(row,['catalogId','threshold','level',isGrant?'sourceKey':'reason'])||
    row.threshold!==rule.threshold||row.level!==rule.level||
    (isGrant?row.sourceKey!==sourceKey:!unavailableReasons.has(row.reason))){
   throw new Error('Invalid Artillerist spell eligibility');
  }
  rules.delete(row.catalogId);
 };
 for(const row of review.grants)validate(row,true);
 for(const row of review.unavailable)validate(row,false);
 if(!eligible.length||rules.size)throw new Error('Missing Artillerist spell eligibility');
}
