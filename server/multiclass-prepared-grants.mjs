const unavailableReasons=new Set(['spell-origin-conflict','spell-card-unconfirmed','spellbook-capacity','spell-source-capacity']);
const fields=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

/** Resolve each spell once and retain the reason for an incomplete automatic grant. */
export function planPreparedSubclassGrants({subclassId,classKey,sourceKey,rules,spellbook,spells,reviewCard,state='always-prepared'}) {
 if(!rules.length)return null;
 const owned=new Map(spellbook.map(row=>[row.catalogId,row.entry]));
 const addCards=[],addSources=[],grants=[],unavailable=[];
 for(const rule of rules){
  const {catalogId}=rule;
  const entry=reviewCard(rule,owned);
  const existing=spells.some(row=>row.catalogId===catalogId&&row.sourceKey===sourceKey);
  const reason=existing?'spell-origin-conflict':
   !entry?'spell-card-unconfirmed':
   !owned.has(catalogId)&&owned.size+addCards.length>=1000?'spellbook-capacity':
   spells.length+addSources.length>=3000?'spell-source-capacity':null;
  if(reason){
   unavailable.push({...rule,reason});
   continue;
  }
  if(!owned.has(catalogId))addCards.push(entry);
  addSources.push({catalogId,sourceKey,classKey,state});
  grants.push({...rule,sourceKey});
 }
 return {addCards,addSources,review:{subclassId,grants,unavailable}};
}

export function validatePreparedSubclassGrants(review,{subclassId,sourceKey,rules},label='subclass') {
 if(!fields(review,['subclassId','grants','unavailable'])||review.subclassId!==subclassId||
   !rules.length||!Array.isArray(review.grants)||!Array.isArray(review.unavailable)){
  throw new Error('Invalid '+label+' spell review');
 }
 const eligible=new Map(rules.map(rule=>[rule.catalogId,rule]));
 const validate=(row,isGrant)=>{
  const rule=eligible.get(row?.catalogId);
  if(!rule||!fields(row,['catalogId','threshold','level',isGrant?'sourceKey':'reason'])||
    row.threshold!==rule.threshold||row.level!==rule.level||
    (isGrant?row.sourceKey!==sourceKey:!unavailableReasons.has(row.reason))){
   throw new Error('Invalid '+label+' spell eligibility');
  }
  eligible.delete(row.catalogId);
 };
 for(const row of review.grants)validate(row,true);
 for(const row of review.unavailable)validate(row,false);
 if(eligible.size)throw new Error('Missing '+label+' spell eligibility');
}
