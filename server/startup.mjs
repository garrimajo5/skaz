import {accessReadiness} from './access-readiness.mjs';

// Trusted process configuration only; no HTTP route can select a mode.
// The individual preflight opens an EXISTING database read-only before openStore.
export function startupOptions({database,port='4173',origin,mode='shared',classAdvancement='0',personalArt='0',profileEditors='1',profileWriteFormat='15',campaignPeople='0',featWrites='0',featCounterWrites='0',fadeAwayCounterWrites='0',woodElfCounterWrites='0',telepathicCounterWrites='0',chromaticDragonCounterWrites='0',secondChanceCounterWrites='0',dragonGiftCounterWrites='0',ancestryMagicCounterWrites='0',planarFeatCounterWrites='0',solamniaCounterWrites='0',bigbyCounterWrites='0',planarUtilityCounterWrites='0',dragonlanceMagicCounterWrites='0',spellFeatCounterWrites='0',abilityFeatCounterWrites='0',runeShaperCounterWrites='0',runeLoadoutWrites='0',highSorceryWrites='0',adeptSpellWrites='0',cartomancerWrites='0',touchedSpellWrites='0',initiateSpellWrites='0',dragonmarkSpellWrites='0',strixhavenSpellWrites='0',divinelyFavoredSpellWrites='0',multiclassAdvancement='0'}){
 if(!['0','1'].includes(profileEditors))throw new Error('SKAZ_PROFILE_EDITORS: 0 или 1');
 if (!['14', '15'].includes(profileWriteFormat)) throw new Error('SKAZ_PROFILE_WRITE_FORMAT: 14 или 15');
 if (profileWriteFormat === '14' && profileEditors !== '0') {
  throw new Error('SKAZ_PROFILE_WRITE_FORMAT=14 требует SKAZ_PROFILE_EDITORS=0');
 }
 if(!['0','1'].includes(campaignPeople))throw new Error('SKAZ_CAMPAIGN_PEOPLE: 0 или 1');
 if(campaignPeople==='1'&&(mode!=='individual'||profileWriteFormat!=='15')){
  throw new Error('Картотека кампании требует индивидуального HTTPS-входа и формата v15');
 }
 if(!['0','1'].includes(personalArt))throw new Error('SKAZ_PERSONAL_ART: 0 или 1');
 if(personalArt==='1'&&mode!=='individual')throw new Error('Личные изображения требуют индивидуального HTTPS-входа');
 if(!['0','1'].includes(featWrites)||featWrites==='1'&&classAdvancement!=='1')throw new Error('SKAZ_ADVANCEMENT_FEATS: 0 или 1; нужен SKAZ_CLASS_ADVANCEMENT=1');
 if(!['0','1'].includes(featCounterWrites)||featCounterWrites==='1'&&featWrites!=='1')
  throw new Error('SKAZ_FEAT_COUNTER_WRITES: 0 или 1; нужен SKAZ_ADVANCEMENT_FEATS=1');
 if(!['0','1'].includes(fadeAwayCounterWrites)||fadeAwayCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_FADE_AWAY_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(woodElfCounterWrites)||woodElfCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_WOOD_ELF_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(telepathicCounterWrites)||telepathicCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_TELEPATHIC_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(chromaticDragonCounterWrites)||chromaticDragonCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_CHROMATIC_DRAGON_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(secondChanceCounterWrites)||secondChanceCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_SECOND_CHANCE_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(dragonGiftCounterWrites)||dragonGiftCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_DRAGON_GIFT_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(ancestryMagicCounterWrites)||ancestryMagicCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_ANCESTRY_MAGIC_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(planarFeatCounterWrites)||planarFeatCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_PLANAR_FEAT_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(solamniaCounterWrites)||solamniaCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_SOLAMNIA_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(bigbyCounterWrites)||bigbyCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_BIGBY_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(planarUtilityCounterWrites)||planarUtilityCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_PLANAR_UTILITY_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(dragonlanceMagicCounterWrites)||dragonlanceMagicCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_DRAGONLANCE_MAGIC_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(spellFeatCounterWrites)||spellFeatCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_SPELL_FEAT_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(abilityFeatCounterWrites)||abilityFeatCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_ABILITY_FEAT_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(divinelyFavoredSpellWrites)||divinelyFavoredSpellWrites==='1'&&(dragonlanceMagicCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_DIVINELY_FAVORED_SPELL_WRITES: 0 или 1; нужны запасы магии Саги о Копье и формат записи 15');
 if(!['0','1'].includes(strixhavenSpellWrites)||strixhavenSpellWrites==='1'&&(spellFeatCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_STRIXHAVEN_SPELL_WRITES: 0 или 1; нужны запасы заклинательных черт и формат записи 15');
 if(!['0','1'].includes(dragonmarkSpellWrites)||dragonmarkSpellWrites==='1'&&(spellFeatCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_DRAGONMARK_SPELL_WRITES: 0 или 1; нужны запасы заклинательных черт и формат записи 15');
 if(!['0','1'].includes(initiateSpellWrites)||initiateSpellWrites==='1'&&(spellFeatCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_INITIATE_SPELL_WRITES: 0 или 1; нужны запасы заклинательных черт и формат записи 15');
 if(!['0','1'].includes(touchedSpellWrites)||touchedSpellWrites==='1'&&(spellFeatCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_TOUCHED_SPELL_WRITES: 0 или 1; нужны запасы заклинательных черт и формат записи 15');
 if(!['0','1'].includes(cartomancerWrites)||cartomancerWrites==='1'&&(featWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_CARTOMANCER_WRITES: 0 или 1; нужны выбор черт и формат записи 15');
 if(!['0','1'].includes(adeptSpellWrites)||adeptSpellWrites==='1'&&(dragonlanceMagicCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_ADEPT_SPELL_WRITES: 0 или 1; нужны счётчики Dragonlance и формат записи 15');
 if(!['0','1'].includes(highSorceryWrites)||highSorceryWrites==='1'&&(featCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_HIGH_SORCERY_WRITES: 0 или 1; нужны счётчики черт и формат записи 15');
 if(!['0','1'].includes(runeLoadoutWrites)||runeLoadoutWrites==='1'&&(runeShaperCounterWrites!=='1'||profileWriteFormat!=='15'))
  throw new Error('SKAZ_RUNE_LOADOUT_WRITES: 0 или 1; нужны счётчики Ваятеля рун и формат записи 15');
 if(!['0','1'].includes(runeShaperCounterWrites)||runeShaperCounterWrites==='1'&&featCounterWrites!=='1')
  throw new Error('SKAZ_RUNE_SHAPER_COUNTER_WRITES: 0 или 1; нужен SKAZ_FEAT_COUNTER_WRITES=1');
 if(!['0','1'].includes(classAdvancement))throw new Error('SKAZ_CLASS_ADVANCEMENT: 0 или 1');
 if(!['0','read','1'].includes(multiclassAdvancement)||multiclassAdvancement!=='0'&&
  (classAdvancement!=='1'||mode!=='individual'||profileWriteFormat!=='15')){
  throw new Error('SKAZ_MULTICLASS_ADVANCEMENT требует повышения, индивидуального входа и формата записи v15');
 }
 if(!['shared','individual'].includes(mode))throw new Error('SKAZ_AUTH_MODE: shared или individual');
 const number=Number(port);
 if(!Number.isInteger(number)||number<1||number>65535)throw new Error('PORT должен быть от 1 до 65535');
 if(origin!==undefined){
  let url;try{url=new URL(origin);}catch{throw new Error('Нужен HTTPS origin');}
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)throw new Error('Нужен HTTPS origin без пути');
 }
 if(mode==='individual'){
  if(!origin)throw new Error('Индивидуальный вход требует SKAZ_PUBLIC_ORIGIN с HTTPS');
  let report;
  try{report=accessReadiness(database);}catch{throw new Error('Индивидуальный вход требует существующую подготовленную базу; изменений нет');}
  if(!report.dataReady)throw new Error('Индивидуальный вход: назначения или данные входа не готовы; изменений нет');
 }
 return {database,...(multiclassAdvancement!=='0'?{multiclassRead:true,multiclassWrites:multiclassAdvancement==='1'}:{}),...(featWrites==='1'?{featWrites:true}:{}),...(featCounterWrites==='1'?{featCounterWrites:true}:{}),...(fadeAwayCounterWrites==='1'?{fadeAwayCounterWrites:true}:{}),...(woodElfCounterWrites==='1'?{woodElfCounterWrites:true}:{}),...(telepathicCounterWrites==='1'?{telepathicCounterWrites:true}:{}),...(chromaticDragonCounterWrites==='1'?{chromaticDragonCounterWrites:true}:{}),...(secondChanceCounterWrites==='1'?{secondChanceCounterWrites:true}:{}),...(dragonGiftCounterWrites==='1'?{dragonGiftCounterWrites:true}:{}),...(ancestryMagicCounterWrites==='1'?{ancestryMagicCounterWrites:true}:{}),...(planarFeatCounterWrites==='1'?{planarFeatCounterWrites:true}:{}),...(solamniaCounterWrites==='1'?{solamniaCounterWrites:true}:{}),...(bigbyCounterWrites==='1'?{bigbyCounterWrites:true}:{}),...(planarUtilityCounterWrites==='1'?{planarUtilityCounterWrites:true}:{}),...(dragonlanceMagicCounterWrites==='1'?{dragonlanceMagicCounterWrites:true}:{}),...(spellFeatCounterWrites==='1'?{spellFeatCounterWrites:true}:{}),...(abilityFeatCounterWrites==='1'?{abilityFeatCounterWrites:true}:{}),...(runeShaperCounterWrites==='1'?{runeShaperCounterWrites:true}:{}),...(runeLoadoutWrites==='1'?{runeLoadoutWrites:true}:{}),...(highSorceryWrites==='1'?{highSorceryWrites:true}:{}),...(adeptSpellWrites==='1'?{adeptSpellWrites:true}:{}),...(cartomancerWrites==='1'?{cartomancerWrites:true}:{}),...(touchedSpellWrites==='1'?{touchedSpellWrites:true}:{}),...(initiateSpellWrites==='1'?{initiateSpellWrites:true}:{}),...(dragonmarkSpellWrites==='1'?{dragonmarkSpellWrites:true}:{}),...(strixhavenSpellWrites==='1'?{strixhavenSpellWrites:true}:{}),...(divinelyFavoredSpellWrites==='1'?{divinelyFavoredSpellWrites:true}:{}),...(profileEditors==='0'?{profileEditors:false}:{}),...(profileWriteFormat==='14'?{profileWriteFormat:14}:{}),port:number,publicOrigin:origin,mode,...(personalArt==='1'?{personalArt:true}:{}),...(campaignPeople==='1'?{campaignPeople:true}:{}),...(classAdvancement==='1'?{classAdvancement:true}:{})};
}
