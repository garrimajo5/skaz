import {isReviewedCatalogEntry} from './catalog.mjs';
import {previewClassSpellSourceStats} from './multiclass-spell-origin.mjs';

const sourceKey='legacy-warlock-arcanum';
const grant='mystic-arcanum';

export function currentArcanumChoices(legacy,warlock){
 // A later undocumented Warlock level may have changed the recorded spell.
 if(legacy?.classId!=='warlock'||warlock?.classId!=='warlock'||warlock.confirmed!==1||
   warlock.level!==legacy.level)return [];
 return legacy.spells.filter(({acquiredLevel,choiceId})=>choiceId==='warlock:'+acquiredLevel+':mystic-arcanum');
}

export function projectArcanumGrants(snapshot,classes){
 const legacy=snapshot.advancement;
 if(legacy?.classId!=='warlock')return [];
 const warlock=classes.find(row=>row.classId==='warlock');
 const choices=currentArcanumChoices(legacy,warlock);
 if(!choices.length)return [];
 const cards=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const counters=new Map(snapshot.characterSheet.counters.map(row=>[row.id,row]));
 return choices.flatMap(({catalogId})=>{
  const card=cards.get(catalogId);
  if(!isReviewedCatalogEntry(card))return [];
  const circle=card.spell.level;
  const binding=legacy.resources.find(row=>row.resourceId==='class-warlock-arcanum-'+circle);
  const counter=counters.get(binding?.counterId);
  const remaining=counter?.max===1&&[0,1].includes(counter.current)?counter.current:null;
  return [{catalogId,sourceKey,classKey:warlock.key,grant,circle,counterId:counter?.id??null,remaining}];
 });
}

export function previewArcanumCast(snapshot,classes,selection){
 const evidence=projectArcanumGrants(snapshot,classes).find(row=>
  row.catalogId===selection.catalogId&&row.sourceKey===selection.sourceKey);
 const manual=notice=>({plan:{mode:'manual',notice,options:[]},source:null});
 if(!evidence)return manual('arcanum-source-unconfirmed');
 const source=previewClassSpellSourceStats({...selection,classes,characterLevel:snapshot.characterSheet.level,
  sources:[{...evidence,key:evidence.sourceKey,state:'known',confirmed:1}],abilityScores:snapshot.characterStats?.abilities});
 if(!source)return manual('castable-class-source-unconfirmed');
 const {classKey,circle,counterId,remaining}=evidence;
 const cost=remaining===1?{kind:'counter',counterId,level:circle}:null;
 const option={pool:'arcanum',circle,maximum:1,remaining,rest:'long-rest',counterId,cost,
  availability:remaining===null?'unknown':remaining===0?'spent':'available'};
 return {plan:{mode:'arcanum',notice:null,options:[option],sourceKey,classKey},source};
}
