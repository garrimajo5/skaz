// Authenticated dialog transport. No command is persisted outside RAM.
const SkazClassAdvancementTransport=(()=>{
 const incompletePlanMessage='Не удалось получить полный план повышения. Повтори загрузку.';
 const hasText=value=>typeof value==='string'&&value.trim().length>0;
 const usableChoice=choice=>hasText(choice?.id)&&hasText(choice.kind)&&
  Number.isSafeInteger(choice.count)&&choice.count>0&&typeof choice.required==='boolean';
 function create({scope,isCurrent,request=(...args)=>fetch(...args)}){
  const abort=new AbortController();let closed=false;
  function check(receivingWrite=false){
   if(abort.signal.aborted||(!receivingWrite&&closed)||!isCurrent()){
    throw Error('Герой, сеанс или права изменились. Открой повышение заново.');
   }
  }
  async function call(path,body,{write=false}={}){
   check();const response=await request('/api/class-advancement/'+path,{method:body?'POST':'GET',...(body?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]),headers:{'X-Skaz-View':scope.viewId,'X-Skaz-Client':'local-v1',...(scope.identity?{'X-Skaz-Identity':scope.identity}:{}),...(body?{'Content-Type':'application/json'}:{})}});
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
    const {classes,classId,sheetClass,level,missingProfileParts,automaticRestriction}=value;
    if(!Array.isArray(classes)||!classes.length||!classes.every(entry=>hasText(entry?.slug)&&hasText(entry.name?.ru))||
       (classId!==null&&!classes.some(entry=>entry.slug===classId))||
       (sheetClass!==null&&(!hasText(sheetClass?.slug)||!hasText(sheetClass.name)))||
       !Array.isArray(missingProfileParts)||!missingProfileParts.every(part=>part==='sheet'||part==='stats')||
       value.ready!==(missingProfileParts.length===0)||
       (missingProfileParts.includes('sheet')?level!==null:!Number.isSafeInteger(level)||level<1)||
       (automaticRestriction!==null&&!hasText(automaticRestriction))){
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
