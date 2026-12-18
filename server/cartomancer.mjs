import {AppError} from './state.mjs';
import {classSpellcastingFacts,isThirdCastingSubclass,previewSpellcastingLevels} from './multiclass-spellcasting.mjs';
import {classList,recognizedSheetClass} from './class-progression.mjs';

export const cartomancerFeatId='legacy:2014:mechanic:feat-cartomancer';
const statuses=['ready','used','expired'];
const actions=['prepare','use','expire','undo'];
const token=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(value);
const originId=value=>typeof value==='string'&&/^[a-zA-Z0-9:._-]{8,160}$/.test(value);
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
const classId=value=>typeof value==='string'&&recognizedSheetClass(value)?.slug===value;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function validateCartomancer(value) {
  const keys=['origin','restId','card'];
  if(!exact(value,keys)||!originId(value.origin)||!token(value.restId))
    throw new AppError(422,'Неверное происхождение карты Картоманта');
  const {origin,restId,card}=value;
  if(card===null)return {origin,restId,card};
  if(!exact(card,['restId','classId','spellId','agreedWithGm','status'])||
     !token(card.restId)||!classId(card.classId)||!spellId(card.spellId)||
     typeof card.agreedWithGm!=='boolean'||!statuses.includes(card.status))
    throw new AppError(422,'Неверная карта Картоманта');
  return {origin,restId,card:{restId:card.restId,classId:card.classId,spellId:card.spellId,
    agreedWithGm:card.agreedWithGm,status:card.status}};
}

export function verifyCartomancer(sheet,origin,status) {
  if(sheet?.cartomancer&&sheet.cartomancer.origin!==origin)
    throw new AppError(status,'Карта должна принадлежать приобретённой черте Картоманта этого героя');
}

export function validateCartomancerCommand(value) {
  const prepare=value?.action==='prepare';
  const keys=['mutationId','expectedRevision','characterId','action','restId',
    ...(prepare?['classId','spellId','agreedWithGm','replaceActive']:[])];
  if(!exact(value,keys)||!token(value.characterId)||!token(value.restId)||!actions.includes(value.action)||
    prepare&&(!classId(value.classId)||!spellId(value.spellId)||
      typeof value.agreedWithGm!=='boolean'||typeof value.replaceActive!=='boolean'))
    throw new AppError(422,'Неверная команда карты Картоманта');
  const {mutationId,expectedRevision,characterId,action,restId}=value;
  return {mutationId,expectedRevision,characterId,action,restId,...(prepare?{
    classId:value.classId,spellId:value.spellId,agreedWithGm:value.agreedWithGm,replaceActive:value.replaceActive
  }:{})};
}

export function cartomancerAfterRest(sheet,origin,restId) {
  return {...sheet,cartomancer:{origin,restId,card:sheet.cartomancer?.card??null}};
}

export function changeCartomancer(sheet,request) {
  const state=sheet.cartomancer;
  if(!state)throw new AppError(409,'Сначала подтверди длительный отдых');
  const {action,restId}=request;
  const card=state.card;
  if(action==='prepare'){
    if(restId!==state.restId)throw new AppError(409,'Выбор уже относится к предыдущему отдыху');
    if(card?.restId===restId&&card.status!=='ready')
      throw new AppError(409,'Карта этого отдыха уже использована или её срок истёк');
    if(card?.status==='ready'&&card.restId!==restId&&!request.replaceActive)
      throw new AppError(409,'Подтверди замену ещё действующей карты');
    return {...sheet,cartomancer:{...state,card:{restId,classId:request.classId,spellId:request.spellId,
      agreedWithGm:request.agreedWithGm,status:'ready'}}};
  }
  if(card?.restId!==restId||(action==='undo'?card.status==='ready':card.status!=='ready'))
    throw new AppError(409,'Карта изменилась. Открой актуальное состояние');
  const status={use:'used',expire:'expired',undo:'ready'}[action];
  return {...sheet,cartomancer:{...state,card:{...card,status}}};
}

export function cartomancerClasses(advancement,classes) {
  if(classes.length)return classes;
  return advancement?[{classId:advancement.classId,level:advancement.level,confirmed:1,
    subclassId:advancement.subclass?.id??null}]:[];
}

export function parseCartomancerPreview(params) {
  const fields=['classId','spellId'];
  if([...params.keys()].length!==fields.length||!fields.every(key=>params.getAll(key).length===1)||
    !classId(params.get('classId'))||!spellId(params.get('spellId')))
    throw new AppError(422,'Неверный класс или заклинание карты');
  return {classId:params.get('classId'),spellId:params.get('spellId')};
}

export function cartomancerSpellListClass(classes,selectedClass){
  const row=classes.find(item=>item.confirmed===1&&item.classId===selectedClass);
  return row&&isThirdCastingSubclass(selectedClass,row.subclassId)?'wizard':selectedClass;
}

export function cartomancerSpellWarnings(classes,selectedClass,readSpell,heroLevel) {
  const currentClass=classes.find(row=>row.confirmed===1&&row.classId===selectedClass);
  const classCasting=classes.map(row=>row.confirmed===1?classSpellcastingFacts(row):null);
  const spellcasting=previewSpellcastingLevels(classes);
  const warnings=[];
  if(Number.isSafeInteger(heroLevel)&&heroLevel<4)warnings.push('feat-level');
  if(!currentClass)warnings.push('class');
  if(!classCasting.some(rules=>rules?.ability&&!rules.pact)){
    warnings.push(classCasting.length&&classCasting.every(Boolean)?'spellcasting':'unknown-spellcasting');
  }
  if(!readSpell)return [...warnings,'unavailable'];
  if(!readSpell.inClass)warnings.push('spell-list');
  if(!readSpell.action)warnings.push('casting-time');
  const {circle}=readSpell;
  if(circle===0)warnings.push('cantrip');
  else if(!spellcasting)warnings.push('unknown-slots');
  else if(!spellcasting.shared.slots[circle-1]&&spellcasting.pact?.circle!==circle)warnings.push('slots');
  else{
    const ownCircle=selectedClass==='warlock'?spellcasting.pact?.circle:spellcasting.classCircles[selectedClass];
    if(ownCircle!=null&&circle>ownCircle)warnings.push('own-circle');
  }
  return warnings;
}

export function cartomancerView(sheet,classes,writable,lookup,spellFacts) {
  const state=sheet?.cartomancer;
  const known=new Set(classes.filter(row=>row.confirmed===1).map(row=>row.classId));
  const options=classList().map(({slug,name})=>({classId:slug,name:name.ru,owned:known.has(slug)}))
    .sort((a,b)=>Number(b.owned)-Number(a.owned));
  const card=state?.card;
  const entry=card?lookup(card.spellId):null;
  const warnings=card?cartomancerSpellWarnings(classes,card.classId,
    entry?spellFacts(entry,cartomancerSpellListClass(classes,card.classId)):null,sheet?.level):[];
  return {writable,options,restId:state?.restId??null,
    canPrepare:Boolean(state&&(card?.restId!==state.restId||card.status==='ready')),
    card:card?{...card,name:entry?.name.ru??null,warnings}:null};
}
