// Authenticated dialog transport. No command is persisted outside RAM.
const SkazClassAdvancementTransport=(()=>{
 const incompletePlanMessage='Не удалось получить полный план повышения. Повтори загрузку.';
 const hasText=value=>typeof value==='string'&&value.trim().length>0;
 const usableChoice=choice=>hasText(choice?.id)&&hasText(choice.kind)&&
  Number.isSafeInteger(choice.count)&&choice.count>0&&typeof choice.required==='boolean';
 const boundedInteger=(value,minimum,maximum)=>Number.isSafeInteger(value)&&value>=minimum&&value<=maximum;
 const progressionStep=(step,minimum)=>boundedInteger(step?.before,minimum,19)&&step.after===step.before+1;
 const objectRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
 const nativeSubclasses={'cleric-life':'cleric','druid-land':'druid','paladin-devotion':'paladin',
  'fighter-eldritch-knight':'fighter','fighter-champion':'fighter','fighter-battle-master':'fighter',
  'rogue-arcane-trickster':'rogue','rogue-thief':'rogue','rogue-assassin':'rogue'};
 const landFields=['landCantripId','landTerrainId'];
 const learningKinds=['cantrips','known-spells','unrestricted-spells'];
 const baseClassCatalogs=['bard','cleric','druid','ranger','sorcerer','warlock','wizard'];
 const validSchoolScope=scope=>['restricted','unrestricted','unconfirmed'].includes(scope);
 const isNativeSubclass=id=>typeof id==='string'&&Object.hasOwn(nativeSubclasses,id);
 function usableSpellPools(value) {
  return value===null||(
   Array.isArray(value?.shared?.slots)&&value.shared.slots.length===9&&
   value.shared.slots.every(count=>boundedInteger(count,0,4))&&
   (value.shared.effectiveCasterLevel===null||boundedInteger(value.shared.effectiveCasterLevel,1,20))&&
   objectRecord(value.classCircles)&&Object.values(value.classCircles).every(circle=>boundedInteger(circle,0,9))&&
   (value.pact===null||boundedInteger(value.pact?.circle,1,5)&&boundedInteger(value.pact.count,1,4))
  );
 }
 function usableBookOptions(group,choice,plan) {
  if(choice===null)return group===undefined;
  const circle=plan.spellcasting?.after?.classCircles?.wizard;
  return plan.classId==='wizard'&&choice.kind==='spellbook-spells'&&
   choice.id==='wizard:'+plan.classLevel.after+':spellbook-spells'&&
   choice.count===(plan.classLevel.after===1?6:2)&&choice.required===true&&
   ['srd51','wizard-2014'].includes(group?.scope)&&boundedInteger(choice.maximumCircle,1,9)&&
   (circle===undefined||circle===choice.maximumCircle)&&
   boundedInteger(group.missing,0,1000)&&Array.isArray(group.options)&&
   group.options.every(row=>hasText(row?.catalogId)&&hasText(row.name?.ru)&&hasText(row.name?.en)&&
    boundedInteger(row.level,1,choice.maximumCircle)&&typeof row.alreadyInCabinet==='boolean')&&
   new Set(group.options.map(row=>row.catalogId)).size===group.options.length;
 }

 function usableClassSpellOptions(group,plan){
  const scope=plan.classId==='artificer'?'artificer-2014':'srd51';
  const reviewedArchetype=group?.scope==='wizard-2014'&&['fighter','rogue'].includes(plan.classId);
  const reviewedBaseClass=group?.scope==='class-2014'&&baseClassCatalogs.includes(plan.classId);
  if(!usableChoice(group)||group.scope!==scope&&!reviewedArchetype&&!reviewedBaseClass||
    group.id!==plan.classId+':'+plan.classLevel.after+':'+group.kind||!boundedInteger(group.missing,0,1000))return false;
  const cantrip=['cantrips','replace-cantrip'].includes(group.kind),minimum=cantrip?0:1;
  if(group.requiredSpellId!==undefined&&(group.kind!=='cantrips'||!hasText(group.requiredSpellId)))return false;
  if(group.allowedSchools!==undefined&&(cantrip||!Array.isArray(group.allowedSchools)||
    !group.allowedSchools.length||!group.allowedSchools.every(hasText)))return false;
  const ownCircle=plan.classId==='warlock'?plan.spellcasting?.after?.pact?.circle:
   plan.spellcasting?.after?.classCircles?.[plan.classId];
  return boundedInteger(group.maximumCircle,minimum,cantrip?0:9)&&
   (cantrip||ownCircle===undefined||group.maximumCircle===ownCircle)&&
   Array.isArray(group.options)&&group.options.every(row=>hasText(row?.catalogId)&&hasText(row.name?.ru)&&
    hasText(row.name?.en)&&boundedInteger(row.level,minimum,group.maximumCircle)&&typeof row.alreadyInCabinet==='boolean'&&
    (reviewedArchetype&&!cantrip?hasText(row.school):row.school===undefined||!cantrip&&hasText(row.school))&&
    (!reviewedArchetype||group.kind!=='known-spells'||group.allowedSchools?.includes(row.school)))&&
   new Set(group.options.map(row=>row.catalogId)).size===group.options.length;
 }

 function usableLearningOptions(groups,plan){
  if(groups===undefined)return true;
  return Array.isArray(groups)&&groups.length>=1&&groups.length<=learningKinds.length&&
   new Set(groups.map(group=>group?.kind)).size===groups.length&&groups.every(group=>
    learningKinds.includes(group?.kind)&&group.required&&usableClassSpellOptions(group,plan));
 }

 function usableReplacementOptions(group,plan){
  if(group===undefined)return true;
  const cantrip=plan.classId==='artificer';
  return group?.kind===(cantrip?'replace-cantrip':'replace-known-spell')&&group.count===1&&group.required===false&&
   usableClassSpellOptions(group,plan)&&Array.isArray(group.fromOptions)&&
   group.fromOptions.every(row=>hasText(row?.catalogId)&&hasText(row.sourceKey)&&
    hasText(row.name?.ru)&&hasText(row.name?.en)&&boundedInteger(row.level,cantrip?0:1,cantrip?0:9)&&
    (row.schoolScope===undefined||!cantrip&&validSchoolScope(row.schoolScope)))&&
   new Set(group.fromOptions.map(row=>row.catalogId)).size===group.fromOptions.length;
 }

 function usableArtificerPlan(value,classId,kind,requested){
  if(value===undefined)return requested===undefined;
  return classId==='artificer'&&kind==='raise'&&boundedInteger(value?.minimumLevel,1,20)&&
   Array.isArray(value.options)&&value.options.length>0&&value.options.every(hasText)&&
   new Set(value.options).size===value.options.length&&Array.isArray(value.warnings)&&
   (value.currentId===null||value.options.includes(value.currentId))&&
   value.selectedId===(requested??value.currentId)&&(value.selectedId===null||value.options.includes(value.selectedId));
 }

 function usablePreparedSubclassRows(review,eligible,confirmed){
  if(!Array.isArray(review.grants)||!Array.isArray(review.unavailable))return false;
  const rows=[...review.grants,...review.unavailable];
  const eligibility=row=>hasText(row?.catalogId)&&eligible(row);
  return boundedInteger(rows.length,1,10)&&new Set(rows.map(row=>row?.catalogId)).size===rows.length&&
   review.grants.every(row=>eligibility(row)&&(hasText(row.sourceKey)||!confirmed&&row.sourceKey===undefined))&&
   review.unavailable.every(row=>eligibility(row)&&hasText(row.reason));
 }

 function usableSpecialtySpells(review,classId,level,confirmed=false){
  if(review===undefined)return true;
  return classId==='artificer'&&hasText(review?.subclassId)&&review.subclassId.startsWith('artificer-')&&
   usablePreparedSubclassRows(review,row=>boundedInteger(row.threshold,3,level)&&boundedInteger(row.level,1,5),confirmed);
 }

 function usableLegacySubclassSpells(review,classId,classLevel,kind){
  if(review===undefined)return true;
  const subclasses={druid:'druid-land',cleric:'cleric-life',paladin:'paladin-devotion'};
  return kind==='raise'&&Object.hasOwn(subclasses,classId)&&review?.subclassId===subclasses[classId]&&
   usablePreparedSubclassRows(review,row=>row.threshold===classLevel&&boundedInteger(row.level,1,9),true);
 }

 function usableNativeSubclassPlan(value,classId,requested,landChoice){
  const explicitLand=landFields.some(field=>landChoice[field]!==undefined);
  if(value===undefined)return requested===undefined&&!explicitLand;
  const compatible=id=>isNativeSubclass(id)&&nativeSubclasses[id]===classId;
  return boundedInteger(value?.minimumLevel,1,20)&&Array.isArray(value.options)&&value.options.length>0&&
   new Set(value.options).size===value.options.length&&value.options.every(compatible)&&
   (value.currentId===null||value.options.includes(value.currentId))&&
   value.selectedId===(requested??value.currentId)&&(value.selectedId===null||value.options.includes(value.selectedId))&&
   Array.isArray(value.warnings)&&value.warnings.every(hasText)&&
   Array.isArray(value.proficiencies)&&value.proficiencies.every(hasText)&&
   (value.learningSubclassId===undefined||requested===undefined&&value.learningSubclassId===value.currentId&&
    ['fighter-eldritch-knight','rogue-arcane-trickster'].includes(value.currentId))&&
   (value.land===undefined?!explicitLand:value.selectedId==='druid-land'&&usableLandPlan(value.land,landChoice));
 }

 function usableLandPlan(value,choice){
  if(!objectRecord(value)||!Array.isArray(value.warnings)||!value.warnings.every(hasText))return false;
  return [['landCantripId','cantrips'],['landTerrainId','terrains']].every(([field,list])=>
   Array.isArray(value[list])&&value[list].length>0&&value[list].every(item=>hasText(item?.id))&&
   (value[field]===null||value[list].some(item=>item.id===value[field]))&&
   (choice[field]===undefined||value[field]===choice[field]));
 }

 function usableNativeLandCantrip(review,classId,level){
  return review===undefined||classId==='druid'&&level>=2&&review?.subclassId==='druid-land'&&
   usablePreparedSubclassRows(review,row=>row.threshold===2&&row.level===0,true)&&review.grants.length+review.unavailable.length===1;
 }

 function matchesLandChoice(receipt,request){
  const fields=landFields.filter(field=>request[field]!==undefined);
  return fields.length===0?receipt===undefined:objectRecord(receipt)&&Object.keys(receipt).length===fields.length&&
   fields.every(field=>hasText(request[field])&&receipt[field]===request[field]);
 }

 function usableNativeSubclassSpells(review,classId,level){
  if(review===undefined)return true;
  return isNativeSubclass(review?.subclassId)&&nativeSubclasses[review.subclassId]===classId&&
   usablePreparedSubclassRows(review,row=>boundedInteger(row.threshold,1,level)&&boundedInteger(row.level,1,9),true);
 }

 function matchesSubclassStep(value,requested){
  return requested===undefined?value===undefined:value?.subclassId===requested&&
   typeof value.newlyConfirmed==='boolean'&&Array.isArray(value.warnings)&&value.warnings.every(hasText);
 }

 function usableEntryRequirements(requirements,classes){
  if(requirements===undefined)return true;
  if(!objectRecord(requirements))return false;
  const ids=new Set(classes.map(row=>row.slug));
  return Object.entries(requirements).every(([target,rows])=>ids.has(target)&&Array.isArray(rows)&&
   rows.some(row=>row?.classId===target)&&rows.every(row=>ids.has(row?.classId)&&
    ['met','unknown','below-minimum'].includes(row.state)&&
    Array.isArray(row.alternatives)&&row.alternatives.length>0&&row.alternatives.every(group=>
     Array.isArray(group)&&group.length>0&&group.every(item=>
      ['str','dex','con','int','wis','cha'].includes(item?.ability)&&boundedInteger(item.minimum,1,30)&&
      (item.score===null||boundedInteger(item.score,1,30))))));
 }
 function usableEntry(entry,classId) {
  return entry?.targetClassId===classId&&Array.isArray(entry.prerequisites)&&Array.isArray(entry.warnings)&&
   Array.isArray(entry.training?.fixed)&&Array.isArray(entry.training?.choices)&&Array.isArray(entry.training?.notices)&&
   (entry.choiceOptions===undefined||Array.isArray(entry.choiceOptions)&&entry.choiceOptions.every(option=>
    ['skill','instrument'].includes(option?.kind)&&['class','any','musical'].includes(option.scope)&&
    Array.isArray(option.ids)&&option.ids.every(hasText)));
 }

 const multiclassWrites=new Map([
  ['link','multiclassLink'],['confirm','multiclassConfirmation'],['enter','multiclassEntry'],['raise','multiclassRaise'],
 ]);
 function matchesMulticlassReceipt(value,request,kind) {
  const classes=value.multiclassProfile?.classes;
  if(!Array.isArray(classes)||!classes.length||
    !boundedInteger(value.characterSheet?.level,1,Number.MAX_SAFE_INTEGER)||
    !boundedInteger(value.state?.maxHp,1,999))return false;
  const receipt=value[multiclassWrites.get(kind)];
  if(kind==='link')return receipt?.version===1&&receipt.mutationId===request.mutationId&&
   receipt.classId===request.classId&&receipt.classKey==='legacy-'+request.classId;
  if(kind==='confirm')return receipt?.version===1&&receipt.mutationId===request.mutationId&&
   receipt.firstClassId===request.firstClassId&&
   receipt.firstClassKey===(request.firstClassId===null?null:'profile-'+request.firstClassId)&&
   matchesSubclassChoices(receipt.specialtyChoices,request.classes);
  if(receipt?.eventKey!==request.mutationId||!hasText(receipt.classKey)||
    !boundedInteger(receipt.classLevel,1,Number.MAX_SAFE_INTEGER)||
    !boundedInteger(receipt.characterLevel,receipt.classLevel,value.characterSheet.level))return false;
  const review=receipt.review;
  if(!['fixed','roll','manual'].includes(review?.hitPointMethod)||
    !['manual','feat','abilities'].includes(review.choice)||typeof review.agreedWithGm!=='boolean'||
    !boundedInteger(review.maximumBefore,1,999)||!boundedInteger(review.maximumAfter,1,999)||
    !Array.isArray(review.abilityChanges)||!Array.isArray(review.warnings))return false;
  const row=classes.find(candidate=>candidate?.key===receipt.classKey);
  if(!row||!Number.isSafeInteger(row.level)||row.level<receipt.classLevel||
    !matchesClassLearningReceipt(review.classLearning,request.spellSelections,request.spellReplacement,row.classId,
      kind==='enter'&&receipt.characterLevel<=20&&request.bookSelections!==undefined)||
    !matchesBookReceipt(row,review.book,request.bookSelections)||
    !usableSpecialtySpells(review.specialtySpells,row.classId,receipt.classLevel,true)||
    !usableLegacySubclassSpells(review.legacySubclassSpells,row.classId,receipt.classLevel,kind)||
    !usableNativeSubclassSpells(review.nativeSubclassSpells,row.classId,receipt.classLevel)||
    !usableNativeLandCantrip(review.nativeLandCantrip,row.classId,receipt.classLevel)||
    !matchesLandChoice(review.nativeLandChoice,request)||review.nativeLandChoice!==undefined&&(kind!=='raise'||row.classId!=='druid'))return false;
  const native=isNativeSubclass(request.subclassId)?request.subclassId:undefined;
  const specialty=native===undefined?request.subclassId:undefined;
  if(!matchesSubclassStep(review.nativeSubclassChoice,native)||
    native!==undefined&&nativeSubclasses[native]!==row.classId||
    !matchesSubclassStep(review.specialtyChoice,specialty)||
    specialty!==undefined&&(kind!=='raise'||row.classId!=='artificer'))return false;
  return kind==='raise'?receipt.classKey===request.classKey:
   receipt.classLevel===1&&objectRecord(review.entry)&&row.classId===request.classId;
 }

 function matchesSubclassChoices(receipt,classes){
  const submitted=(classes??[]).filter(row=>Object.hasOwn(row,'subclassId'));
  if(!submitted.length)return receipt===undefined;
  return Array.isArray(receipt)&&receipt.length===submitted.length&&submitted.every(({classId,subclassId})=>
   receipt.some(row=>row?.classId===classId&&row.classKey==='profile-'+classId&&row.subclassId===subclassId));
 }

 function matchesClassLearningReceipt(groups,selections,replacement,classId,initialBook){
  if(selections===undefined&&replacement===undefined&&!initialBook)return groups===undefined;
  const replacementKind=classId==='artificer'?'replace-cantrip':'replace-known-spell';
  const requested={...(selections??{}),...(replacement?{[replacementKind]:[replacement.newCatalogId]}:{})};
  const kinds=Object.keys(requested);
  return Array.isArray(groups)&&
   (!initialBook||groups.some(group=>group?.kind==='cantrips'))&&
   kinds.every(kind=>groups.some(group=>group?.kind===kind))&&
   new Set(groups.map(group=>group?.kind)).size===groups.length&&groups.every(group=>{
    if(!Array.isArray(group?.warnings)||!Array.isArray(group.choices))return false;
    if(!Object.hasOwn(requested,group.kind))return learningKinds.includes(group.kind)&&
     group.choices.length===0&&group.warnings.includes('choice-count')&&group.replaces===undefined;
    const expected=requested[group.kind];
    if(!Array.isArray(expected)||group.choices.length!==expected.length)return false;
    if(group.kind===replacementKind
      ? group.replaces?.catalogId!==replacement?.catalogId||group.replaces?.sourceKey!==replacement?.sourceKey
      : group.replaces!==undefined)return false;
    if(group.schoolScope!==undefined&&(group.kind!==replacementKind||!validSchoolScope(group.schoolScope)))return false;
    const ids=new Set(group.choices.map(choice=>choice?.catalogId));
    return ids.size===group.choices.length&&expected.every(id=>ids.has(id))&&
     group.choices.every(choice=>hasText(choice.catalogId)&&hasText(choice.sourceKey)&&
      boundedInteger(choice.level,0,9)&&typeof choice.reviewed==='boolean'&&Array.isArray(choice.warnings));
   });
 }

 function matchesBookReceipt(row,book,selections) {
  if(selections===undefined)return book===undefined;
  if(row.classId!=='wizard'||!Array.isArray(selections)||!objectRecord(book)||
    !(book.maximumCircle===null||boundedInteger(book.maximumCircle,1,9))||
    !Array.isArray(book.warnings)||!Array.isArray(book.choices)||book.choices.length!==selections.length)return false;
  const ids=new Set(book.choices.map(choice=>choice?.catalogId));
  return ids.size===selections.length&&selections.every(id=>ids.has(id))&&book.choices.every(choice=>
   hasText(choice.catalogId)&&hasText(choice.sourceKey)&&Array.isArray(choice.warnings));
 }

 function usableFeatWarning(warning){
  if(!hasText(warning?.code))return false;
  if(warning.code!=='feat-ability-prerequisite')return true;
  const {abilities,minimum}=warning;
  return Array.isArray(abilities)&&abilities.length>=1&&abilities.length<=6&&
   new Set(abilities).size===abilities.length&&abilities.every(id=>['str','dex','con','int','wis','cha'].includes(id))&&
   boundedInteger(minimum,1,30);
 }

 function usableMulticlassFeatOptions(options,choice){
  return options===undefined||choice!==null&&Array.isArray(options)&&
   new Set(options.map(row=>row?.id)).size===options.length&&options.every(row=>
    hasText(row?.id)&&hasText(row.name?.ru)&&(row.requirement===undefined||hasText(row.requirement))&&
    Array.isArray(row.warnings)&&row.warnings.every(usableFeatWarning));
 }

 function usableSpellKnowledge(value){
  if(value===undefined)return true;
  const usableTotals=totals=>boundedInteger(totals?.count,0,3000)&&boundedInteger(totals.limit,0,3000)&&
   (totals.overLimit===null||boundedInteger(totals.overLimit,0,3000));
  return ['before','after'].every(phase=>{
   const rows=value?.[phase];
   return Array.isArray(rows)&&new Set(rows.map(row=>row?.classKey)).size===rows.length&&
    rows.every(row=>hasText(row?.classKey)&&usableTotals(row.spells)&&
     (row.cantrips===null||usableTotals(row.cantrips))&&boundedInteger(row.unconfirmed,0,3000));
  });
 }

 function usableMulticlassReview(plan,kind) {
  const {classLevel,characterLevel,proficiency,hitDie,hitPoints,featChoice,entry,spellcasting,spellChoices}=plan;
  if (!progressionStep(classLevel,kind==='enter'?0:1)||!progressionStep(characterLevel,1)||
      classLevel.before>characterLevel.before||kind==='enter'&&classLevel.before!==0||
      !boundedInteger(proficiency?.before,2,6)||!boundedInteger(proficiency?.after,2,6)||
      (hitDie!==undefined&&![6,8,10,12].includes(hitDie))||
      !['fixed','roll'].includes(hitPoints?.method)||!boundedInteger(hitPoints?.base,1,hitDie??12)||
      !boundedInteger(hitPoints?.fromLevel,1,22)||
      !['constitutionModifier','retroactive','maximumDelta'].every(field=>Number.isSafeInteger(hitPoints[field]))||
      !(featChoice===null||usableChoice(featChoice))||!usableMulticlassFeatOptions(plan.featOptions,featChoice)||
      !objectRecord(spellcasting)||!usableSpellPools(spellcasting.before)||!usableSpellPools(spellcasting.after)||
      !(spellChoices===null||
        (spellChoices?.preparation===null||objectRecord(spellChoices?.preparation)&&
          objectRecord(spellChoices.preparation.before)&&objectRecord(spellChoices.preparation.after))&&
        (spellChoices.bookChoice===null||usableChoice(spellChoices.bookChoice))&&usableSpellKnowledge(spellChoices.knowledge)&&
        usableBookOptions(spellChoices.bookOptions,spellChoices.bookChoice,plan)&&
        usableLearningOptions(spellChoices.learning,plan)&&usableReplacementOptions(spellChoices.replacement,plan)&&
        usableSpecialtySpells(spellChoices.specialtySpells,plan.classId,classLevel.after)&&
        usableLegacySubclassSpells(spellChoices.legacySubclassSpells,plan.classId,classLevel.after,kind)&&
        usableNativeSubclassSpells(spellChoices.nativeSubclassSpells,plan.classId,classLevel.after)&&
        usableNativeLandCantrip(spellChoices.nativeLandCantrip,plan.classId,classLevel.after))){
   return false;
  }
  return kind==='raise'?entry===null:usableEntry(entry,plan.classId);
 }
 function create({scope,isCurrent,request=(...args)=>fetch(...args)}){
  const abort=new AbortController();let closed=false,latestMulticlassRequest=0;
  function check(receivingWrite=false){
   if(abort.signal.aborted||(!receivingWrite&&closed)||!isCurrent()){
    throw Error('Герой, сеанс или права изменились. Открой повышение заново.');
   }
  }
  async function call(path,body,{write=false,expandedSpellCatalogs=false}={}){
   check();
   const options={method:body?'POST':'GET',...(body?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]),headers:{'X-Skaz-View':scope.viewId,'X-Skaz-Client':'local-v1',...(expandedSpellCatalogs?{'X-Skaz-Class-Spell-Catalog':'wizard-2014','X-Skaz-Wizard-Book-Catalog':'wizard-2014','X-Skaz-Base-Class-Catalog':'class-2014'}:{}),...(scope.identity?{'X-Skaz-Identity':scope.identity}:{}),...(body?{'Content-Type':'application/json'}:{})}};
   let response;
   try{
    response=await request('/api/class-advancement/'+path,options);
   }catch(error){
    check(write);
    if(error?.name!=='TypeError'&&error?.name!=='TimeoutError')throw error;
    const message=error.name==='TimeoutError'?'Сервер не ответил вовремя.':'Не удалось связаться с сервером.';
    // A lost response is not a rejection. Keep the pending command for an idempotent retry.
    throw Error(message+(write?' Изменение могло сохраниться.':''),{cause:error});
   }
   check(write);
   const value=await response.json().catch(()=>null);
   check(write);
   if(!value||typeof value!=='object'||Array.isArray(value)){
    throw Error(write?'Ответ не удалось прочитать. Сохранение могло завершиться.':'Не удалось прочитать ответ сервера. Повтори запрос.');
   }
   if(!response.ok)throw Object.assign(Error(value.error||'Не удалось выполнить повышение.'),{
    status:response.status,notApplied:response.status>=400&&response.status<500,
    choiceId:typeof value.choiceId==='string'?value.choiceId:undefined,
    field:value.field==='hpRoll'?value.field:undefined
   });
   return value;
  }
  return {
   async classes(){
    const value=await call('classes');
    const {classes,classId,sheetClass,level,missingProfileParts,automaticRestriction,multiclass}=value;
    if(!Array.isArray(classes)||!classes.length||!classes.every(entry=>hasText(entry?.slug)&&hasText(entry.name?.ru))||
       (classId!==null&&!classes.some(entry=>entry.slug===classId))||
       (sheetClass!==null&&(!hasText(sheetClass?.slug)||!hasText(sheetClass.name)))||
       !Array.isArray(missingProfileParts)||!missingProfileParts.every(part=>part==='sheet'||part==='stats')||
       value.ready!==(missingProfileParts.length===0)||
       (missingProfileParts.includes('sheet')?level!==null:!Number.isSafeInteger(level)||level<1)||
       (automaticRestriction!==null&&!hasText(automaticRestriction))||
       (multiclass!==undefined&&(!Number.isSafeInteger(multiclass.revision)||multiclass.revision<0||
        multiclass.characterId!==scope.characterId||!Array.isArray(multiclass.rows)||
        !Array.isArray(multiclass.classes)||!multiclass.classes.every(row=>hasText(row?.slug)&&hasText(row.name?.ru))||
        typeof multiclass.classLabel!=='string'||typeof multiclass.canRaise!=='boolean'||
        !Number.isSafeInteger(multiclass.hp)||!Number.isSafeInteger(multiclass.maxHp)||
        !usableEntryRequirements(multiclass.entryRequirements,multiclass.classes)))){
     throw Error('Не удалось получить список классов. Повтори загрузку.');
    }
    return value;
   },
   async plan(classId){
    const value=await call('plan?classId='+encodeURIComponent(classId));
    const {plan,fromLevel}=value;
    if(value.characterId!==scope.characterId||value.classId!==classId||!hasText(value.className)||
       !Number.isSafeInteger(fromLevel)||fromLevel<1||!Number.isSafeInteger(value.revision)||value.revision<0||
       value.atMaximum!==(fromLevel>=20)||
       !Array.isArray(plan?.choices)||!plan.choices.every(usableChoice)||
       !Array.isArray(plan.requiresFeatureReview)||!plan.requiresFeatureReview.every(hasText)){
     throw Error(incompletePlanMessage);
    }
    return value;
   },
   async multiclassPlan(expectedRevision, selection, abilityIncreases=null, hpRoll=null) {
    const {kind,classKey,classId,subclassId} = selection ?? {};
    const landChoice=Object.fromEntries(landFields.filter(field=>selection?.[field]!==undefined).map(field=>[field,selection[field]]));
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        !['raise','enter','manual'].includes(kind) ||
        Object.values(landChoice).some(value=>kind!=='raise'||!hasText(value)) ||
        (subclassId!==undefined&&(!hasText(subclassId)||kind==='manual'||
          kind==='enter'&&(!isNativeSubclass(subclassId)||nativeSubclasses[subclassId]!==classId))) ||
        (kind === 'raise' && (!hasText(classKey) || classId !== undefined)) ||
        (kind === 'enter' && (!hasText(classId) || classKey !== undefined)) ||
        (kind === 'manual' && (classKey !== undefined || classId !== undefined)) ||
        (abilityIncreases!==null&&(kind!=='raise'||!objectRecord(abilityIncreases)))||
        (hpRoll!==null&&(kind==='manual'||!boundedInteger(hpRoll,1,12)))) {
     throw Error('Выбери один вариант повышения для текущей версии героя.');
    }

    const order = ++latestMulticlassRequest;
    const serialized=abilityIncreases===null?undefined:JSON.stringify(abilityIncreases);
    const params = new URLSearchParams({version:'1', characterId:scope.characterId,
     expectedRevision:String(expectedRevision), kind,
     ...(kind === 'raise' ? {classKey} : kind === 'enter' ? {classId} : {}),
     ...(serialized!==undefined?{abilityIncreases:serialized}:{}),...(subclassId!==undefined?{subclassId}:{}),
     ...(hpRoll!==null?{hpRoll:String(hpRoll)}:{}),...landChoice});
    const stillLatest = () => {
     if (order !== latestMulticlassRequest) {
      throw Object.assign(Error('Вариант повышения изменился.'), {superseded:true});
     }
    };

    let value;
    try {
     value = await call('multiclass-plan?' + params,undefined,{expandedSpellCatalogs:true});
    } catch (error) {
     stillLatest();
     throw error;
    }
    stillLatest();
    const {plan,selection:echo} = value;
    if (value.version !== 1 || value.characterId !== scope.characterId || value.revision !== expectedRevision ||
        echo?.kind !== kind || echo.classKey !== classKey || echo.classId !== classId||echo.subclassId!==subclassId||
        landFields.some(field=>echo[field]!==landChoice[field])||JSON.stringify(value.abilityIncreases)!==serialized||
        (value.hpRoll??null)!==hpRoll) {
     throw Error(incompletePlanMessage);
    }
    const native=isNativeSubclass(subclassId)?subclassId:undefined;
    if(!usableArtificerPlan(plan?.artificerSpecialty,plan?.classId,kind,native===undefined?subclassId:undefined)||
      !usableNativeSubclassPlan(plan?.nativeSubclass,plan?.classId,native,landChoice)){
     throw Error(incompletePlanMessage);
    }
    if (plan?.mode === 'manual' && hasText(plan.reason)) {
     if(plan.featChoice!=null||plan.featOptions!==undefined){
      if(kind!=='raise'||plan.reason!=='constitution-unconfirmed'||plan.classKey!==classKey||!hasText(plan.classId)||
        !progressionStep(plan.classLevel,1)||!usableChoice(plan.featChoice)||
        plan.featChoice.kind!=='ability-score-improvement-or-feat'||
        !usableMulticlassFeatOptions(plan.featOptions,plan.featChoice))throw Error(incompletePlanMessage);
     }
     if(plan.entry!==undefined&&(kind!=='enter'||!usableEntry(plan.entry,classId)))throw Error(incompletePlanMessage);
     if(plan.spellChoices!==undefined){
      if(!objectRecord(plan.spellChoices))throw Error(incompletePlanMessage);
      const {preparation,bookChoice,bookOptions,learning,replacement,specialtySpells,legacySubclassSpells,
       nativeSubclassSpells,nativeLandCantrip}=plan.spellChoices;
      const matchesClass=kind==='raise'?plan.classKey===classKey&&hasText(plan.classId):
       kind==='enter'&&plan.classKey===null&&plan.classId===classId;
      if(!matchesClass||plan.reason!=='constitution-unconfirmed'||
        !progressionStep(plan.classLevel,kind==='enter'?0:1)||kind==='enter'&&plan.classLevel.before!==0||
        preparation!==null||!(bookChoice===null||usableChoice(bookChoice))||!usableSpellKnowledge(plan.spellChoices.knowledge)||
        !usableBookOptions(bookOptions,bookChoice,plan)||!usableLearningOptions(learning,plan)||
        !usableReplacementOptions(replacement,plan)||!usableSpecialtySpells(specialtySpells,plan.classId,plan.classLevel.after)||
        !usableLegacySubclassSpells(legacySubclassSpells,plan.classId,plan.classLevel.after,kind)||
        !usableNativeSubclassSpells(nativeSubclassSpells,plan.classId,plan.classLevel.after)||
        !usableNativeLandCantrip(nativeLandCantrip,plan.classId,plan.classLevel.after)||
        !(bookChoice||learning?.length||replacement||specialtySpells||legacySubclassSpells||nativeSubclassSpells||nativeLandCantrip)){
        throw Error(incompletePlanMessage);
      }
     }
     return value;
    }

    if (plan?.mode !== 'review' || !hasText(plan.classId) || kind === 'manual' ||
        (kind === 'raise' && plan.classKey !== classKey) ||
        (kind === 'enter' && (plan.classId !== classId || plan.classKey !== null)) || !usableMulticlassReview(plan,kind)) {
     throw Error(incompletePlanMessage);
    }
    return value;
   },
   async sendMulticlass(body,kind){
    if(!multiclassWrites.has(kind))throw Error('Неизвестная операция мультикласса.');
    const request=JSON.parse(body);
    if(request?.version!==1||request.characterId!==scope.characterId||
      !Number.isSafeInteger(request.expectedRevision)||request.expectedRevision<0||!hasText(request.mutationId)) {
     throw Error('Нужны герой и сохранённая команда повышения.');
    }
    const value=await call('multiclass-'+kind,body,{write:true});
    if(value.context?.characterId!==request.characterId||value.affectedContext?.characterId!==request.characterId||
      !Number.isSafeInteger(value.revision)||value.revision<=request.expectedRevision||
      !matchesMulticlassReceipt(value,request,kind)) {
     throw Error('Сервер не подтвердил происхождение изменения. Повтори ту же команду.');
    }
    return value;
   },
   preview:q=>call('preview',q),
   async send(body,kind){
    if(!['advance','bind'].includes(kind))throw Error('Неизвестная операция повышения.');
    const q=JSON.parse(body),value=await call(kind==='bind'?'bind':'apply',body,{write:true}),ledger=value?.advancement;
    const recorded=kind==='bind'?ledger?.binding?.mutationId===q.mutationId:ledger?.events?.some(e=>e.mutationId===q.mutationId&&e.level===q.fromLevel+1);
    if(value?.context?.characterId!==q.characterId||value?.affectedContext?.characterId!==q.characterId||!Number.isSafeInteger(value.revision)||value.revision<=q.expectedRevision||ledger?.classId!==q.classId||!recorded||!Number.isSafeInteger(value?.characterSheet?.level)||!Number.isSafeInteger(value?.state?.maxHp))throw Error('Сервер не подтвердил происхождение изменения. Повтори ту же команду.');
    return value;
   },
   destroy({keepReceipt=false}={}){
    closed=true;
    if(!keepReceipt)abort.abort();
   }
  };
 }
 return {create,incompletePlanMessage};
})();
