const SkazCatalog = (() => {
  const names = { mechanic: 'Механики', spell: 'Заклинания', feat: 'Черты', monster: 'Бестиарий', item: 'Предметы', artifact: 'Артефакты' };
  let query = '', searchScope='name', kind = '', offset = 0, result = null, coverage = null, status = 'idle', serial = 0;
  const limit = 20;
  const retainedSearchLabel = 'Поиск…';
  // References belong to the exact response object, never to a reusable catalog ID.
  const materialReferences=new WeakMap();
  const whelmSources=new WeakMap();
  const relatedHints=new WeakSet();
  const resultMarkup=new WeakMap();
  let holdingResults=false, resultOwner='';
  function acceptCatalogReferences(value){
    for(const entry of value.entries||[value.entry].filter(Boolean)){
      const reference=value.materialReferences?.find(row=>row.catalogId===entry.id);
      materialReferences.set(entry,reference||null);
      const clarification=value.whelmClarification;
      if(clarification&&clarification.catalogId===entry.id)whelmSources.set(entry,clarification.url);
      if(value.relatedHints?.includes(entry.id)||value.entry===entry&&value.related?.length)relatedHints.add(entry);
    }
    return value;
  }
  function whelmClarificationLink(entry){
    const url=whelmSources.get(entry);
    if(typeof url!=='string')return '';
    try{
      const source=new URL(url);
      if(source.protocol==='https:'&&!source.username&&!source.password)return `<a class="catalog-clarification-link" href="${escape(source.href)}" target="_blank" rel="noopener noreferrer">«Поглощение»: уточнение проверки Силы при извлечении существа или предмета <span class="ui-inline-icon" data-ui-icon="external"></span></a>`;
    }catch{}
    return '';
  }
  function materialInfo(entry){
    if(entry.kind!=='spell'||!entry.spell?.components?.includes('M'))return null;
    const loaded=materialReferences.has(entry),reference=materialReferences.get(entry),m=reference?.materials;
    return {reference,loaded,description:m?.description||(loaded?'Материальные условия этой версии ещё не проверены.':'Справка материалов для этой записи ещё не загружена.'),
      price:m?.price?.kind==='stated'?m.price.text:m?.price?.kind==='not-stated'?'Цена в правиле не указана.':'Стоимость не уточнена.',
      consumption:m?.consumption?.kind&&m.consumption.kind!=='unknown'?m.consumption.text:'Расход не уточнён.',
      badge:({retained:'Не расходуется',consumed:'Расходуется',partial:'Частичный расход',conditional:'Расход по условию'}[m?.consumption?.kind]||'Нужно уточнить'),
      note:m?.note||'Материалы могут быть указаны в описании заклинания ниже.'};
  }
  function materialDetails(entry){
    const m=materialInfo(entry);if(!m)return '';
    let link='';try{const url=new URL(m.reference?.source?.url);if(['https:','http:'].includes(url.protocol))link=`<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Открыть источник материальных условий <span class="ui-inline-icon" data-ui-icon="external"></span></a>`;}catch{}
    return `<section class="catalog-material-details" id="catalog-material-details" aria-labelledby="catalog-material-title"><h3 id="catalog-material-title" tabindex="-1">Материальные условия</h3><p>${escape(m.description)}</p>${m.loaded?`<dl class="catalog-meta"><dt>Стоимость</dt><dd>${escape(m.price)}</dd><dt>Расход · ${escape(m.badge)}</dt><dd>${escape(m.consumption)}</dd></dl>`:''}<p>${escape(m.note)}</p>${link? `<details class="catalog-source-details"><summary>Источник материальных условий</summary>${link}</details>` : ''}${!m.loaded?`<button id="catalog-material-load">Уточнить материалы</button><p id="catalog-material-status" role="status"></p>`:""}<p class="small">Справка не проверяет наличие компонентов и не списывает предметы.</p></section>`;
  }
  let cardLayout='cards';
  const disclosures={filter:false,about:false};
  let filterDisclosureVersion=0;
  const layoutControl=()=>`<div class="catalog-layout" role="group" aria-label="Вид справочника"><button type="button" form="catalog-search" id="catalog-layout-cards" data-catalog-layout="cards" aria-pressed="${cardLayout==='cards'}">Карточки</button><button type="button" form="catalog-search" id="catalog-layout-list" data-catalog-layout="list" aria-pressed="${cardLayout==='list'}">Список</button></div>`;
  let ownerKey='',homeMode=false,homeGroups=[],homeDirty=false;
  let cardBook=null,cardBookState='idle',bookRequest=null;
  function readCardBook(){
    const projected=SkazStorage.queuedSpellbook?.({includeConflict:true});
    if(projected)return Promise.resolve(projected);
    const key=snapshot();
    if(bookRequest?.key===key)return bookRequest.promise;
    let promise;try{promise=Promise.resolve(SkazStorage.spellbookData());}catch(error){promise=Promise.reject(error);}
    const pending={key,promise};
    bookRequest=pending;
    const clear=()=>{if(bookRequest===pending)bookRequest=null;};
    pending.promise.then(clear,clear);
    return pending.promise;
  }
  function bookMark(entry){
    if(entry.kind!=='spell'||cardBookState!=='ready')return '';
    const owned=cardBook?.get(entry.id);if(!owned)return '';
    if(owned.alwaysPrepared)return 'Постоянно подготовлено';
    if(!['known','prepared'].includes(owned.status))return '';
    const mode=SkazStorage.spellLearningMode?.();
    if(mode==='known')return 'Известно';
    return owned.status==='prepared'?'Подготовлено':mode==='spellbook'?'В книге':'Изучено';
  }
  async function loadCardBook(requestId,key,{refreshAfter=true}={}){
    try{const book=await readCardBook();if(requestId!==serial||key!==snapshot())return;
      cardBook=new Map(book.entries.map(item=>[item.catalogId,item]));cardBookState='ready';
    }catch{if(requestId!==serial||key!==snapshot())return;cardBook=null;cardBookState='error';}
    if(!refreshAfter)return;
    const update=()=>{
      if(requestId!==serial||key!==snapshot())return;
      refresh();
    };
    // Keep the native dialog opener attached until it restores keyboard focus.
    const dialog=document.getElementById('dialog');
    if(dialog?.open)dialog.addEventListener('close',update,{once:true});else update();
  }
  const owner=()=>JSON.stringify([typeof SkazAccount==='undefined'?'local':SkazAccount.userId||'local',SkazStorage.contextKey?.()||'local']);
  const snapshot=()=>owner()+':'+(SkazStorage.snapshotKey?.()||'');
  const recentKey=()=> 'skaz-catalog-recent-v1:'+owner();
  function recentIds(){try{const ids=JSON.parse(localStorage.getItem(recentKey())||'[]');return Array.isArray(ids)?[...new Set(ids.filter(id=>typeof id==='string'&&id.length>0&&id.length<=200))].slice(0,12):[];}catch{return [];}}
  function rememberEntry(entry){if(!entry.id||referenceReturn)return;homeDirty=true;try{localStorage.setItem(recentKey(),JSON.stringify([entry.id,...recentIds().filter(id=>id!==entry.id)].slice(0,12)));}catch{}}
  const isHome=()=>!query&&!kind&&!detailFilter&&!sort&&!Object.values(extraFilters).some(Boolean)&&typeof SkazStorage.spellbookData==='function';

  let detailFilter='', sort='', coverageOwner='';
  const publisherSpellUrl = /^https:\/\/www\.dndbeyond\.com\/spells\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const publisherSources = {
    'phb-2014':{label:'Книга игрока',publisher:'D&D Beyond',url:publisherSpellUrl},
    'xge-2017':{label:'Руководство Занатара обо всём',publisher:'D&D Beyond',url:publisherSpellUrl},
    'eepc-pdf-2016':{label:'Стихийное зло · PDF',publisher:'Wizards of the Coast',url:/^https:\/\/media\.wizards\.com\/2016\/downloads\/DND\/EE-Players-Companion\.pdf#page=(1[5-9]|2[0-4])$/},
  };
  function publisherPresentation(source) {
    if(Object.hasOwn(publisherSources,source?.id))return publisherSources[source.id];
    if(typeof source?.id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(source.id)||
        typeof source.title!=='string'||!source.title.trim())return null;
    return {label:source.title,publisher:'D&D Beyond',url:publisherSpellUrl};
  }
  let publisherRequestKey = null, publisherResponse = null;
  let extraFilters={}, searchDraft=null, searchOwner;
  function checkSearchOwner(){
    const current=owner();
    if(searchOwner && searchOwner!==current){
      clearTimeout(searchTimer);
      searchDraft=null;
      query='';offset=0;
    }
    searchOwner=current;
  }
  const queryPending=()=>searchDraft!==null&&searchDraft.q.trim()!==query;
  const schools=SkazUI.spellSchools;
  const monsterTypes={aberration:'Аберрация',beast:'Зверь',celestial:'Небожитель',construct:'Конструкт',dragon:'Дракон',elemental:'Элементаль',fey:'Фея',fiend:'Исчадие',giant:'Великан',humanoid:'Гуманоид',monstrosity:'Монстр',ooze:'Слизь',plant:'Растение',undead:'Нежить'};
  const monsterSizes={tiny:'Крошечный',small:'Маленький',medium:'Средний',large:'Большой',huge:'Огромный',gargantuan:'Громадный'};
  const itemTypes={armor:'Доспех',tool:'Инструменты и наборы',gear:'Походное снаряжение',vehicle:'Транспорт',potion:'Зелье',ring:'Кольцо',rod:'Жезл',scroll:'Свиток',staff:'Посох',wand:'Волшебная палочка',weapon:'Оружие',wondrous:'Чудесный предмет'};
  const artifactTypes={armor:itemTypes.armor,ring:itemTypes.ring,rod:itemTypes.rod,staff:itemTypes.staff,wand:itemTypes.wand,weapon:itemTypes.weapon,wondrous:itemTypes.wondrous,other:'Другое'};
  const equipmentTypeLabel=type=>itemTypes[type]||artifactTypes[type]||type;
  const mechanicCategories={condition:'Состояния',spellcasting:'Накладывание заклинаний',combat:'Бой',rest:'Отдых',equipment:'Снаряжение',exploration:'Исследование и среда',feat:names.feat};
  const extraKeys={spell:['school','ritual','concentration','spellClass','spellSubclass','component','castingGroup','source','damageType'],monster:['challengeMax','monsterType','size','movement','alignment','language','habitat','source'],item:['itemType','attunement','source'],artifact:['itemType','attunement','source']};
  const filterKeys={spell:'level',monster:'challengeMin',item:'rarity',mechanic:'mechanicCategory'};
  const rarityLabels={common:'Обычный',uncommon:'Необычный',rare:'Редкий','very-rare':'Очень редкий',legendary:'Легендарный',unique:'Уникальный',varies:'Разная редкость'};
  const filterFields = [...Object.values(filterKeys), ...new Set(Object.values(extraKeys).flat())];
  const classLabels = {bard:'Бард',cleric:'Жрец',druid:'Друид',artificer:'Изобретатель',paladin:'Паладин',ranger:'Следопыт',sorcerer:'Чародей',warlock:'Колдун',wizard:'Волшебник'};
  const castingLabels = {action:'Действие',bonus:'Бонусное действие',reaction:'Реакция',long:'Дольше действия'};
  const alignmentLabels = {
    'lawful-good':'Законно-доброе','neutral-good':'Нейтрально-доброе','chaotic-good':'Хаотично-доброе',
    'lawful-neutral':'Законно-нейтральное',neutral:'Нейтральное','chaotic-neutral':'Хаотично-нейтральное',
    'lawful-evil':'Законно-злое','neutral-evil':'Нейтрально-злое','chaotic-evil':'Хаотично-злое',
    any:'Любое',restricted:'Ограниченный выбор',weighted:'Вероятностный выбор',unaligned:'Без мировоззрения',
  };
  const languageNames = {
    common:'Общий', dwarvish:'Дварфский', elvish:'Эльфийский', giant:'Великаний',
    gnomish:'Гномий', goblin:'Гоблинский', orc:'Орочий', abyssal:'Абиссальный',
    celestial:'Небесный', draconic:'Драконий', 'deep-speech':'Глубинная речь',
    infernal:'Инфернальный', primordial:'Первичный', sylvan:'Сильван', undercommon:'Подземный',
    auran:'Ауран', aquan:'Акван', ignan:'Игнан', terran:'Терран', druidic:'Друидический',
    'thieves-cant':'Воровской жаргон', sphinx:'Язык сфинксов', 'blink-dog':'Язык мерцающих псов',
    'giant-eagle':'Язык гигантских орлов', 'giant-elk':'Язык гигантских лосей',
    'giant-owl':'Язык гигантских сов', gnoll:'Гнолльский', otyugh:'Язык отьюгов',
    sahuagin:'Язык сахуагинов', 'winter-wolf':'Язык зимних волков', worg:'Язык варгов',
  };
  const namedLanguageModes = {
    speaks:'Говорит', understands:'Только понимает', form:'Речь зависит от формы',
  };
  const specialLanguageLabels = {
    'speaks-all':'Говорит на всех языках', choice:'Языки на выбор', telepathy:'Телепатия',
    commands:'Понимает команды на любом языке', depends:'Языки прежней жизни или создателя',
    none:'Языков нет',
  };
  function languageChoices() {
    const choices = coverage?.filters?.monsterLanguages ?? [];
    const named = Object.entries(namedLanguageModes).flatMap(([mode, label]) => choices
      .filter(key => key.startsWith(mode + ':') && Object.hasOwn(languageNames, key.split(':')[1]))
      .map(key => [key, languageNames[key.split(':')[1]] + ' · ' + label])
      .sort((a,b) => a[1].localeCompare(b[1], 'ru')));
    return [...named, ...Object.entries(specialLanguageLabels).filter(([key]) => choices.includes(key))];
  }
  const spellDamageLabels = {
    acid:'Кислота', bludgeoning:'Дробящий', cold:'Холод', fire:'Огонь', force:'Силовое поле',
    lightning:'Электричество', necrotic:'Некротический', piercing:'Колющий', poison:'Яд',
    psychic:'Психический', radiant:'Излучение', slashing:'Рубящий', thunder:'Звук',
  };
  function spellDamageChoices() {
    const types = coverage?.filters?.spellDamageTypes ?? [];
    return types.filter(type => Object.hasOwn(spellDamageLabels,type))
      .map(type => [type,spellDamageLabels[type]]).sort((a,b) => a[1].localeCompare(b[1], 'ru'));
  }
  const habitatLabels = {
    arctic:'Арктика', coastal:'Побережье', desert:'Пустыня', forest:'Лес', grassland:'Равнины',
    hill:'Холмы', mountain:'Горы', swamp:'Болота', underdark:'Подземье', underwater:'Подводная местность', urban:'Город',
  };
  function habitatChoices() {
    return (coverage?.filters?.monsterHabitats ?? []).filter(key => Object.hasOwn(habitatLabels, key))
      .map(key => [key,habitatLabels[key]]).sort((a,b) => a[1].localeCompare(b[1], 'ru'));
  }
  const movementLabels = {walk:'Ходьба',fly:'Полёт',swim:'Плавание',climb:'Лазание',burrow:'Рытьё'};
  const componentLabels = {V:'Вербальный',S:'Соматический',M:'Материальный','V,S':'Вербальный + соматический','V,M':'Вербальный + материальный','S,M':'Соматический + материальный','V,S,M':'Все три компонента'};
  const sorts = {
    spell:[['level','Круг ↑'],['level-desc','Круг ↓'],['school','Школа']],
    monster:[['challenge','Опасность ↑'],['challenge-desc','Опасность ↓']],
    item:[['rarity','Редкость ↑'],['rarity-desc','Редкость ↓'],['item-type','Тип предмета']],
    artifact:[['item-type','Тип артефакта']],
  };
  const draftValues = () => searchDraft || {q:query,scope:searchScope,kind,sort,[filterKeys[kind]]:detailFilter,...extraFilters};
  function sourceChoices(category, selected) {
    const choices = new Map((coverage?.filters?.sources?.[category] || []).map(title => [title,title]));
    if(category==='spell'){
      const sources=coverage?.spellSourceLinkSources;
      for(const source of Array.isArray(sources)?sources:[]){
        const display=publisherPresentation(source);
        if(source?.ruleset==='5e-2014'&&display&&typeof source.title==='string'){
          choices.set(source.title,display.label);
        }
      }
    }
    if(selected&&!choices.has(selected))choices.set(selected,selected);
    return [...choices];
  }
  function spellClassChoices() {
    const choices = Object.entries(classLabels);
    for (const {id,classId,source} of coverage?.filters?.spellClassVariants || []) {
      if (source === 'tce' && Object.hasOwn(classLabels,classId)) choices.push([id,classLabels[classId]+' с опциями Tasha']);
    }
    return choices;
  }
  const subclassChoices = classId => (coverage?.filters?.spellSubclasses || [])
    .filter(option => !classId || option.classId === classId).map(option => [option.id,option.name]);
  function optionsMarkup(choices,current,all='Все') {
    return [['',all], ...choices].map(([value,label]) =>
      `<option value="${escape(value)}"${value&&current===value?' selected':''}>${escape(label)}</option>`).join('');
  }
  const challengeRangeError='Опасность «от» должна быть не больше «до». Исправь границы.';
  const challengeRangeHint='catalog-challenge-range-error';
  function reversedChallengeRange(from,to) {
    const rank=value=>{const [n,d=1]=String(value).split('/').map(Number);return n/d;};
    return Boolean(from&&to&&rank(from)>rank(to));
  }
  function syncChallengeRange(from,to) {
    const invalid=reversedChallengeRange(from,to);
    const hint=document.querySelector('#'+challengeRangeHint);
    if(hint)hint.hidden=!invalid;
    for(const field of document.querySelectorAll('#catalog-specific select[name="challengeMin"], #catalog-specific select[name="challengeMax"]')){
      if(invalid){
        field.setAttribute('aria-invalid','true');
        field.setAttribute('aria-describedby',challengeRangeHint);
      }else{
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
      }
    }
    return invalid;
  }
  function selectFilter(name,label,choices,current,invalidRange=false) {
    const validation=invalidRange?` aria-invalid="true" aria-describedby="${challengeRangeHint}"`:'';
    return `<label>${label}<select name="${name}"${validation}>${optionsMarkup(choices,current)}</select></label>`;
  }
  function sortControl(category,current) {
    const choices=[['name','Название А–Я'],['name-desc','Название Я–А'],...(sorts[category]||[])];
    return `<label class="catalog-sort-label" for="catalog-sort">Сортировка
      <select id="catalog-sort" name="sort" form="catalog-search">${optionsMarkup(choices,current,'По умолчанию')}</select></label>`;
  }
  function checkCoverageOwner() {
    const current=owner();
    if(coverageOwner && coverageOwner!==current){
      coverage=null;
      coverageOwner='';
      delete extraFilters.source;
      if(searchDraft)delete searchDraft.source;
      syncFilterOptions();
    }
  }
  function syncFilterOptions() {
    const draft=draftValues();
    const update=(name,choices,selected)=>{
      const field=document.querySelector('#catalog-specific select[name="'+name+'"]');
      if(!field?.options)return;
      const data=[['','Все'],...choices];
      const same=field.options.length===data.length && data.every(([value,label],i)=>field.options[i].value===value && field.options[i].textContent===label);
      if(!same)field.innerHTML=optionsMarkup(choices,selected);
      if(field.value!==(selected||''))field.value=selected||'';
    };
    update('source',sourceChoices(draft.kind,draft.source),draft.source);
    update('spellClass',spellClassChoices(),draft.spellClass);
    update('spellSubclass',subclassChoices(draft.spellClass),draft.spellSubclass);
    update('language',languageChoices(),draft.language);
    update('habitat',habitatChoices(),draft.habitat);
    update('damageType',spellDamageChoices(),draft.damageType);
  }
  function filterControl(category,value='',extra={}) {
    const key=filterKeys[category];if(!key&&!extraKeys[category])return '';
    const label={spell:'Уровень заклинания',monster:'Опасность от',item:'Редкость предмета',mechanic:'Раздел механик'}[category];
    const options=category==='spell'?Array.from({length:10},(_,i)=>[String(i),i===0?'Заговор':i+' уровень']):category==='monster'?['0','1/8','1/4','1/2',...Array.from({length:30},(_,i)=>String(i+1))].map(v=>[v,v]):category==='mechanic'?Object.entries(mechanicCategories):Object.entries(rarityLabels);
    const select=selectFilter;
    const invalidRange=category==='monster'&&reversedChallengeRange(value,extra.challengeMax);
    const spells=category==='spell'?select('school','Школа',Object.entries(schools),extra.school)
      +select('spellClass','Класс · проверенные списки',spellClassChoices(),extra.spellClass)
      +select('spellSubclass','Подкласс · дополнительные списки',subclassChoices(extra.spellClass),extra.spellSubclass)
      +select('castingGroup','Время накладывания',Object.entries(castingLabels),extra.castingGroup)
      +select('component','Содержит компоненты',Object.entries(componentLabels),extra.component)
      +select('ritual','Ритуальное накладывание',[['true','Есть'],['false','Нет']],extra.ritual)
      +select('concentration','Концентрация',[['true','Нужна'],['false','Не нужна']],extra.concentration):'';
    const monsters=category==='monster'?select('challengeMax','Опасность до',options,extra.challengeMax,invalidRange)
      +select('monsterType','Тип существа',Object.entries(monsterTypes),extra.monsterType)
      +select('size','Размер',Object.entries(monsterSizes),extra.size)
      +select('movement','Способ передвижения',Object.entries(movementLabels),extra.movement)
      +select('alignment','Мировоззрение · SRD 5.1',Object.entries(alignmentLabels),extra.alignment)
      +select('language','Языки · SRD 5.1',languageChoices(),extra.language)
      +select('habitat','Местность · часть SRD 5.1',habitatChoices(),extra.habitat):'';
    const typeChoices=category==='item'?itemTypes:category==='artifact'?artifactTypes:null;
    const items=typeChoices?select('itemType',category==='artifact'?'Тип артефакта':'Тип предмета',Object.entries(typeChoices),extra.itemType)
      +select('attunement','Настройка',[['true','Требуется'],['false','Не требуется']],extra.attunement):'';
    const source=['spell','monster','item','artifact'].includes(category)?select('source','Источник',sourceChoices(category,extra.source),extra.source):'';
    const spellDamage=category==='spell'?select('damageType','Прямой урон · проверено',spellDamageChoices(),extra.damageType):'';
    const primary=key?select(key,label,options,value,invalidRange):'';
    return primary+spells+monsters+items+source+spellDamage
      +(category==='monster'?`<p>Для точной опасности выбери одинаковые границы. Пустая граница означает отсутствие ограничения.</p><span id="${challengeRangeHint}" class="visually-hidden"${invalidRange?'':' hidden'}>${challengeRangeError}</span>`:'');
  }

  let detailSerial=0, currentEntry=null, trail=[], returnToInventory=null, referenceReturn=null;
  let relatedCache=new WeakMap();
  const renderedRelated=new WeakMap();
  let bundleSerial=0, installing=false;
  const usageLabel = usage => ({ 'reference-only': 'Справочная ссылка · без текста', personal: 'Личный импорт', 'cc-by-4.0': 'Открытый материал · CC BY 4.0', 'original-summary': 'Сводка правил СКАЗ' }[usage] || 'Неизвестные условия');
  const scopeText=()=>coverage?.scopes?.srd51Spells?` Заклинания SRD 5.1: актуальных версий установлено ${coverage.scopes.srd51Spells.installed}${coverage.scopes.srd51Spells.upgradable?`, доступны обновления для ${Number(coverage.scopes.srd51Spells.upgradable)}`:''}, подготовлено ${coverage.scopes.srd51Spells.prepared} из ${coverage.scopes.srd51Spells.expected} описаний. Это охват SRD, не всех книг D&D.`:'';
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function creatureCoverageRows(){
    const types=coverage?.scopes?.srd51CreatureTypes;if(kind!=='monster'||!types)return null;
    return [['fey','Феи'],['plant','Растения'],['construct','Конструкты'],['undead','Нежить'],['celestial','Небожители'],['giant','Великаны'],['aberration','Аберрации'],['fiend','Исчадия'],['dragon','Драконы']].filter(([key])=>types[key]).map(([key,label])=>`<li>${label}: актуальных версий установлено ${Number(types[key].installed)}, подготовлено ${Number(types[key].prepared)} из ${Number(types[key].expected)}.</li>`).join('');
  }
  function creatureCoverage(rows=creatureCoverageRows()){
    if(rows===null)return '';
    return `<details class="notice"><summary>Охват выбранных типов SRD 5.1</summary><p>Только перечисленные типы существ открытого SRD 2014. Другие типы и книги сюда не входят.</p><ul data-creature-coverage-rows>${rows}</ul><button type="button" id="catalog-creature-inventory">Перечень существ <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button><p>Краткие изложения; действия и эффекты разрешаются вручную. Это не полный бестиарий D&D.</p></details>`;
  }

  /** @param {{showTitle?: boolean}} [options] */
  function view({showTitle=true}={}) {
    if (location.protocol === 'file:') return `<section class="panel"><h2>Каталог доступен с сервером</h2><p>Этот HTML-файл — автономная демонстрация. Открой локальное приложение, чтобы искать импортированные материалы.</p><button data-page="spells">8 демо-заклинаний <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></section>`;
    if(typeof SkazArt!=='undefined')SkazArt.preloadIndex?.();
    checkSearchOwner();
    if(homeDirty&&isHome()){homeDirty=false;status='idle';holdingResults=false;}
    const nextOwner=snapshot();if(ownerKey!==nextOwner){ownerKey=nextOwner;result=null;resultOwner='';homeGroups=[];cardBook=null;cardBookState='idle';bookRequest=null;status='idle';holdingResults=false;++serial;invalidateDetails();}
    if (status === 'idle'){status='loading';const scheduled=serial;queueMicrotask(() => {if(serial===scheduled)load();});}
    checkCoverageOwner();
    const draft=draftValues();
    return `<section class="catalog" aria-label="Каталог D&D 2014">
      <form id="catalog-search" class="catalog-search" role="search" aria-label="Поиск по справочнику">${showTitle?'<h1>Справочник</h1>':''}<label>Название или ключевые слова<input name="q" type="search" maxlength="200" placeholder="Например, Spellcasting" value="${escape(draft.q)}"></label><input type="hidden" name="kind" value="${escape(draft.kind)}"><button type="button" id="catalog-about-toggle" class="text-button catalog-disclosure-toggle" data-catalog-disclosure="about" aria-controls="catalog-about-panel" aria-expanded="${disclosures.about}">О каталоге 2014</button>
      <button type="button" id="catalog-filter-toggle" class="text-button catalog-disclosure-toggle" data-catalog-disclosure="filter" aria-controls="catalog-filter-panel" aria-expanded="${disclosures.filter}">Фильтры</button>
      <div class="catalog-search-actions"><button type="submit" class="primary">Найти</button><button type="button" id="catalog-reset">Сбросить фильтры</button></div>
      <div id="catalog-filter-panel" class="catalog-filter-panel" data-catalog-panel="filter" ${disclosures.filter?'':'hidden'}>
        <label class="catalog-text-toggle"><input type="checkbox" name="scope" value="text" ${draft.scope==='text'?'checked':''}>И в описаниях</label>
        <div id="catalog-specific" class="catalog-specific">${filterControl(draft.kind,draft[filterKeys[draft.kind]]||'',draft)}</div>
        <button id="catalog-filter-apply" class="primary catalog-filter-apply" type="submit">Применить фильтры</button>
      </div>
      <div id="catalog-about-panel" class="catalog-about" data-catalog-panel="about" ${disclosures.about?'':'hidden'}><div class="notice"><b>Каталог пополняется</b><p>${coverage ? `В базе: ${coverage.total}. Справочных ссылок: ${coverage.referenceOnly}, личных записей: ${coverage.personal}, CC BY 4.0: ${coverage.openlyLicensed || 0}.` : 'Полнота базы пока не подтверждена.'} Предметы и артефакты можно добавить в инвентарь из карточки.${scopeText()}</p></div>
      <div id="catalog-creature-coverage">${creatureCoverage()}</div>
      <div class="catalog-tools" aria-label="Наполнение каталога"><button type="button" id="catalog-bundled">Проверенная подборка 2014</button><button type="button" id="catalog-help">Личный импорт</button><button type="button" id="catalog-inventory">Охват заклинаний SRD</button></div>
      </div></form><div class="catalog-kinds" aria-label="Категория">${Object.entries(names).map(([key,label])=>`<button type="button" form="catalog-search" id="catalog-kind-${key}" data-catalog-kind="${key}" aria-pressed="${draft.kind===key}">${label}</button>`).join('')}</div>
      <div class="catalog-display-controls">${layoutControl()}${sortControl(draft.kind,draft.sort)}</div>
      <span id="catalog-search-status" class="visually-hidden" role="status">${holdingResults?retainedSearchLabel:''}</span>
      <div id="catalog-results" role="region" aria-label="Результаты справочника" tabindex="-1" aria-live="polite" aria-busy="${status === 'loading'}">${results()}</div>
      <div id="catalog-publisher-results" aria-live="polite">${publisherMarkup()}</div>
      ${!draft.kind||draft.kind==='spell'?'<div class="catalog-footer"><button data-page="spells">К моей книге <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></div>':''}
    </section>`;
  }

  function openBestiary(returnToSummons){
    clearTimeout(searchTimer);
    disclosures.filter=false;disclosures.about=false;
    query=''; searchScope='name'; kind='monster'; detailFilter=''; sort=''; extraFilters={}; searchDraft=null; offset=0;
    status='idle';holdingResults=false;++serial;
    go('library',null,{returnToSummons});
    document.querySelector('#catalog-search input[name=q]')?.focus({preventScroll:true});
    if(typeof revealCatalogSearch==='function')revealCatalogSearch({layout:true});
  }

  const inventoryPickerGroups=[
    ['all','Все'],['potion','Зелья'],['scroll','Свитки'],['weapon','Оружие'],
    ['armor','Доспехи'],['wondrous','Чудесные'],['ring','Кольца'],['wand','Палочки'],
    ['artifact','Артефакты'],
  ];
  function openInventoryPicker(){
    const snapshot=SkazStorage.snapshotKey(),openedRoute=typeof routeVersion==='number'?routeVersion:null;
    const current=()=>page==='inventory'&&snapshot===SkazStorage.snapshotKey()&&SkazStorage.can('character')&&
      (openedRoute===null||openedRoute===routeVersion);
    if(!current())return;
    const limit=8;
    let group='all',query='',offset=0;

    modal(`<section id="inventory-picker" class="catalog-picker" data-close-on-route-change aria-labelledby="inventory-picker-title">
      <h2 id="inventory-picker-title">Добавить предмет</h2>
      <form class="inventory-picker-search">
        <label for="inventory-picker-query">Поиск RU / EN</label>
        <input id="inventory-picker-query" type="search" maxlength="200" value="${escape(query)}" placeholder="Например, зелье или rope">
      </form>
      <div class="catalog-picker-results" id="inventory-picker-scroll" role="region" aria-label="Результаты выбора предмета" tabindex="-1">
        <div class="inventory-quick-filters inventory-picker-groups" role="group" aria-label="Тип предмета">
          ${inventoryPickerGroups.map(([value,label])=>`<button type="button" data-pick-group="${value}" aria-pressed="${group===value}">${label}</button>`).join('')}
        </div>
        <p id="inventory-picker-status" role="status"></p>
        <div id="inventory-picker-results" aria-busy="true"></div>
        <nav class="inventory-picker-pages" aria-label="Страницы выбора предмета" hidden>
          <button type="button" data-pick-page="-1">Назад</button><button type="button" data-pick-page="1">Далее</button>
        </nav>
      </div>
    </section>`);
    const panel=document.getElementById('inventory-picker');
    const scrollRegion=panel.querySelector('#inventory-picker-scroll');
    const field=panel.querySelector('input');
    const results=panel.querySelector('#inventory-picker-results');
    const status=panel.querySelector('#inventory-picker-status');
    const pages=panel.querySelector('nav');
    const previous=pages.querySelector('[data-pick-page="-1"]');
    const next=pages.querySelector('[data-pick-page="1"]');
    const visible=()=>document.getElementById('dialog')?.open&&document.getElementById('inventory-picker')===panel;
    const pageButtons=[previous,next];
    let serial=0,timer,total=0,loading=false;
    const wait=()=>{
      loading=true;
      status.textContent='Ищем предметы…';
      results.setAttribute('aria-busy','true');
      for(const button of results.querySelectorAll('[data-pick-entry], [data-pick-add]'))button.disabled=true;
      for(const button of pageButtons)button.setAttribute('aria-disabled','true');
      results.querySelector('#inventory-picker-retry')?.setAttribute('aria-disabled','true');
    };

    function showPickerNeedsRefresh(){
      const focused=document.activeElement;
      const restoreFocus=results.contains(focused)||pages.contains(focused);
      loading=false;
      status.textContent='Игра изменилась. Закрой окно, обнови игру и снова открой выбор предмета.';
      results.replaceChildren();
      results.setAttribute('aria-busy','false');
      pages.hidden=true;
      if(restoreFocus)field.focus({preventScroll:true});
    }

    // Explicit search may need to reveal a match below the filters. Leave
    // typing, manual scrolling and keyboard navigation in control otherwise.
    function revealSubmittedResult(){
      if(scrollRegion.scrollTop>0||![field,scrollRegion].includes(document.activeElement))return;
      const first=results.querySelector('[data-pick-entry]')||status;
      const bounds=scrollRegion.getBoundingClientRect();
      const target=first.getBoundingClientRect();
      const end=results.querySelector('#inventory-picker-retry')?.getBoundingClientRect().bottom??target.bottom;
      if(end>bounds.bottom)scrollRegion.scrollTop=Math.max(0,target.top-bounds.top-4);
    }

    async function load({submitted=false}={}){
      clearTimeout(timer);
      if(!visible())return;
      if(!current()){showPickerNeedsRefresh();return;}
      const token=++serial;
      const kind=group==='all'?'inventory':group==='artifact'?'artifact':'item';
      const params=new URLSearchParams({kind,q:query,limit:String(limit),offset:String(offset)});
      if(group!=='all'&&group!=='artifact')params.set('itemType',group);
      wait();
      try{
        const response=await fetch('/api/catalog?'+params,{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(!visible()||token!==serial)return;
        if(!current()){showPickerNeedsRefresh();return;}
        if(!Array.isArray(data.entries)||!Number.isSafeInteger(data.total))throw Error();
        const entries=data.entries.filter(entry=>kind==='inventory'?['item','artifact'].includes(entry.kind):entry.kind===kind);
        const focused=document.activeElement;
        const retry=results.querySelector('#inventory-picker-retry');
        total=data.total;
        results.innerHTML=entries.map((entry,index)=>{
          const name=escape(entry.name.ru),info=entry.item;
          const art=typeof SkazArt==='undefined'?'':SkazArt.markup(entry,'thumbnail');
          const equipment=SkazUI.ordinaryEquipmentFacts(info);
          const facts=equipment?[equipment.category,equipment.primary].join(' · '):info?[equipmentTypeLabel(info.type),rarityLabels[info.rarity]].filter(Boolean).join(' · '):'Артефакт';
          return `<article class="inventory-picker-row">
            <button type="button" class="inventory-item-main" data-pick-entry="${index}" aria-label="Описание: ${name}" aria-describedby="inventory-picker-facts-${index}">
              ${art}<span class="inventory-item-copy"><strong>${name}</strong><small id="inventory-picker-facts-${index}">${escape([entry.name.en,facts].filter(Boolean).join(' · '))}</small></span>
            </button>
            <button type="button" class="primary" data-pick-add="${index}" aria-label="Добавить: ${name}">Добавить</button>
          </article>`;
        }).join('');
        for(const button of results.querySelectorAll('button')){
          button.onclick=()=>{
            if(!visible()||!current()||token!==serial)return;
            const selected=entries[Number(button.dataset.pickEntry??button.dataset.pickAdd)];
            const restore=SkazUI.dialogReturn(panel,button,current,{scrollRegion});
            if(button.hasAttribute('data-pick-add'))SkazStorage.addInventory(selected,{returnToPicker:restore});
            else readSnapshot(selected,restore,current,'К выбору предмета',{returnOnEscape:true});
          };
        }
        status.textContent=entries.length?`${offset+1}–${offset+entries.length} из ${total}`:'Предметы не найдены';
        pages.hidden=total<=limit;
        if(submitted)revealSubmittedResult();
        previous.disabled=offset===0;
        next.disabled=offset+limit>=total;
        if(retry&&focused===retry){
          (results.querySelector('[data-pick-entry]')||field).focus();
        }else if(pageButtons.includes(focused)&&(pages.hidden||focused.disabled)){
          (pages.hidden?field:focused===previous?next:previous).focus();
        }
      }catch{
        if(visible()&&token===serial){
          if(!current()){showPickerNeedsRefresh();return;}
          const pageFocused=pageButtons.includes(document.activeElement);
          let retry=results.querySelector('#inventory-picker-retry');
          if(!retry){
            results.innerHTML='<button type="button" id="inventory-picker-retry" aria-describedby="inventory-picker-status">Повторить поиск</button>';
            retry=results.querySelector('#inventory-picker-retry');
            retry.onclick=()=>{if(!loading)void load();};
          }
          pages.hidden=true;
          status.textContent='Поиск недоступен.';
          if(submitted)revealSubmittedResult();
          if(pageFocused)retry.focus();
        }
      }finally{
        if(visible()&&token===serial){
          loading=false;
          results.setAttribute('aria-busy','false');
          for(const button of pageButtons)button.removeAttribute('aria-disabled');
          results.querySelector('#inventory-picker-retry')?.removeAttribute('aria-disabled');
        }
      }
    }

    function search(){
      query=field.value.trim();
      offset=0;
      scrollRegion.scrollTop=0;
      ++serial;
      wait();
    }
    field.oninput=()=>{clearTimeout(timer);search();timer=setTimeout(load,220);};
    field.onkeydown=event=>{
      if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
      event.preventDefault();
      closeModal();
    };
    field.form.onsubmit=event=>{
      event.preventDefault();
      if(document.activeElement===field&&document.getElementById('dialog')?.getAttribute('data-catalog-picker-viewport')==='compact'){
        scrollRegion.focus({preventScroll:true});
      }
      search();
      void load({submitted:true});
    };
    const categories=panel.querySelectorAll('[data-pick-group]');
    for(const button of categories)button.onfocus=()=>{
      SkazUI.revealInlineControl(button.parentElement,button,{includeOutline:true});
    };
    for(const button of categories)button.onclick=()=>{
      group=button.dataset.pickGroup;
      for(const choice of categories)choice.setAttribute('aria-pressed',String(choice===button));
      search();
      button.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      void load();
    };
    previous.onclick=()=>{if(!loading&&offset>0){offset-=limit;void load();}};
    next.onclick=()=>{if(!loading&&offset+limit<total){offset+=limit;void load();}};
    field.focus({preventScroll:true});
    void load();
  }

  function setupHint(){
    const access=SkazStorage.access?.();
    const instructions=access?.catalog===false
      ? '<p>На сервере подборку устанавливает администратор. После установки материалы появятся здесь.</p>'
      : '<p>Установи проверенную подборку D&amp;D 2014: заклинания, существа и предметы SRD 5.1 (CC BY 4.0). Точный состав и количество записей — в предпросмотре.</p><button id="catalog-install-empty" class="primary">Установить подборку</button>';
    return '<div class="empty"><h2>Справочник ещё не установлен</h2>'+instructions+'</div>';
  }
  async function offerSetup(id){
    if(location.protocol==='file:')return;
    const host=document.getElementById(id),key=snapshot();if(!host)return;
    try{
      const response=await fetch('/api/catalog/coverage',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)return;const value=await response.json();
      if(document.getElementById(id)!==host||key!==snapshot())return;
      host.innerHTML=value.total===0?setupHint():'';
    }catch{/* A missing response must not be presented as an empty catalog. */}
  }
  function visiblePublisherGroup() {
    return kind==='spell'&&query&&!queryPending()&&publisherResponse?.key===publisherRequestKey&&
      publisherResponse?.owner===owner()?publisherResponse.group:null;
  }

  function publisherMarkup() {
    const group=visiblePublisherGroup();
    if(group?.status==='unavailable'){
      return '<div class="empty"><p>Ссылки на правила временно недоступны.</p><button id="catalog-publisher-retry">Повторить поиск</button></div>';
    }
    if(group?.status!=='ready'||!group.items.length)return '';
    const rows=group.items.map(({name,level,source},index)=>{
      const signedOutBook=source.id==='tashas-cauldron'&&typeof source.signedOutBook==='string' ? source.signedOutBook.trim() : '';
      const noteId='catalog-publisher-access-'+index;
      const circle=level===0?'Заговор':level+' круг', display=publisherPresentation(source);
      return `<li class="catalog-publisher-row"><div><strong>${escape(name.ru)}</strong> · ${escape(name.en)}
        <small>${escape(circle)} · ${escape(display.label)} · D&amp;D 2014</small>
        ${signedOutBook ? `<small id="${noteId}">Без входа D&amp;D Beyond открывает витрину книги «${escape(signedOutBook)}».</small>` : ''}</div>
        <a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer"${signedOutBook ? ` aria-describedby="${noteId}"` : ''}
          aria-label="Открыть у издателя: ${escape(name.ru)}, ${escape(display.publisher)}, новая вкладка">Открыть у издателя <span class="ui-inline-icon" data-ui-icon="external"></span></a></li>`;
    }).join('');
    return `<section class="catalog-publisher-group" aria-labelledby="catalog-publisher-title">
      <h2 id="catalog-publisher-title">Ссылки на правила 2014</h2>
      <p>Доступ к правилам зависит от издателя.</p><ul>${rows}</ul></section>`;
  }

  function checkedPublisherGroup(group) {
    if(group?.status==='unavailable')return {status:'unavailable'};
    if(group?.status!=='ready'||!Array.isArray(group.items))return null;
    const sources=coverage?.spellSourceLinkSources;
    const reviewedSources=new Map((Array.isArray(sources)?sources:[])
      .filter(source=>source?.ruleset==='5e-2014'&&publisherPresentation(source))
      .map(source=>[source.id,source.title]));
    return {status:'ready',items:group.items.filter(item=>item?.ruleset==='5e-2014'&&
      typeof item.source?.url==='string'&&publisherPresentation(item.source)?.url.test(item.source.url)&&
      (Object.hasOwn(publisherSources,item.source.id)||reviewedSources.get(item.source.id)===item.source.title)&&
      typeof item.name?.ru==='string'&&typeof item.name.en==='string'&&Number.isInteger(item.level)&&item.level>=0&&item.level<=9)};
  }

  function retainedCaption(text) {
    return `<span class="catalog-ready-caption">${text}</span><span class="catalog-retained-caption" aria-hidden="true">${retainedSearchLabel}</span>`;
  }

  const legacyArtifactFilters=Symbol('legacy artifact filters');
  function results() {
    if(queryPending())return '<p class="empty">Запрос изменён. Результаты обновятся после поиска.</p>';
    if (status === 'loading' || status === 'idle' || status === 'ready' && resultOwner !== owner()) return '<p class="empty">Загружаем каталог…</p>';
    if(status==='artifact-filters-unavailable')return '<div class="empty"><h2>Фильтры артефактов недоступны</h2><p>Запрос и источник сохранятся. Сбросятся тип, настройка и сортировка по типу.</p><button id="catalog-artifact-clear">Снять эти фильтры</button></div>';
    if (status === 'error') return '<div class="empty"><h2>Каталог недоступен</h2><p>Не удалось получить результаты. Запрос и фильтры сохранены. Попробуй повторить поиск.</p><button id="catalog-retry">Повторить</button></div>';
    if(coverage?.total===0)return setupHint();
    if(homeMode)return homeResults();
    if (!result?.entries.length && visiblePublisherGroup()?.items?.length) return '<div class="empty"><h2>В СКАЗ нет карточки по этому запросу</h2></div>';
    if (!result?.entries.length && extraFilters.habitat) return `<div class="empty"><h2>Ничего не найдено</h2><p>Метки местности проверены у части карточек SRD 5.1. Попробуй другую местность или сбрось фильтры.</p></div>`;
    if (!result?.entries.length) return `<div class="empty"><h2>${query || kind ? 'Ничего не найдено' : 'Каталог пока пуст'}</h2><p>${query || kind ? 'Попробуй другие слова, поиск по описаниям или сбрось фильтры.' : 'Добавь справочные ссылки или личные материалы. Демо-заклинания доступны отдельно.'}</p></div>`;
    const bookNotice=cardBookState==='error'?'<p class="catalog-book-note" role="status">Личные отметки не загрузились. Справочник доступен; открой заклинание, чтобы проверить его в книге.</p>':'';
    const pages=bottom=>`<nav class="catalog-pages" aria-label="${bottom?'Страницы каталога внизу':'Страницы каталога'}"><button id="catalog-prev${bottom?'-bottom':''}" ${offset === 0 ? 'disabled' : ''}><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> Назад</button><span>${Math.floor(offset/limit)+1} / ${Math.ceil(result.total/limit)}</span><button id="catalog-next${bottom?'-bottom':''}" ${offset + limit >= result.total ? 'disabled' : ''}>Далее <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></nav>`;
    return `${bookNotice}<p class="catalog-count catalog-result-caption" id="catalog-result-heading" tabindex="-1">${retainedCaption(`Найдено: ${result.total} · ${offset + 1}–${offset + result.entries.length}`)}</p><div class="catalog-grid catalog-view-${cardLayout}">${result.entries.map((entry,index,entries)=>row(entry,index,entries)).join('')}</div>${result.total>limit?pages(true):''}`;
  }
  const bookWaitsForResources=()=>!SkazStorage.can('character')&&
    (SkazStorage.canResource?.()||SkazStorage.resourceConflictInContext?.());
  const bookWriteUnavailable='Сначала дождись сохранения или сверь очередь в меню СКАЗ.';
  function cardSpellAction(entry,index,name){
    if(entry.kind!=='spell'||typeof SkazStorage.spellbookData!=='function')return '';
    const allowed=SkazStorage.can('character');
    const hasResourceAccess=SkazStorage.canResource?.()||
      SkazStorage.resourceConflictInContext?.()&&SkazStorage.access?.()?.character!==false;
    const save=SkazStorage.spellSaveState?.();
    const matching=save?.catalogId===entry.id&&resultOwner===owner();
    if(!allowed&&!hasResourceAccess&&!matching)return '';
    const owned=cardBook?.get(entry.id);
    const label=owned?'Изменить отметку':'В книгу заклинаний';
    const action=(matching||cardBookState==='ready')&&!owned?.alwaysPrepared
      ? `<button data-catalog-book="${index}" data-catalog-book-id="${escape(entry.id)}" aria-label="${label}: ${escape(name)}"><span class="ui-inline-icon" data-ui-icon="${owned?'note':'add'}"></span> ${label}</button>`
      : '';
    return `<div class="catalog-tile-spell-action">${action}</div>`;
  }
  function focusBookAction(button){
    button.focus({preventScroll:true});
    if(typeof revealReadingFocus==='function')revealReadingFocus(button);
  }
  // After native dialog close, follow the opener only if focus still belongs
  // to the same spell. A revision can replace the tile immediately afterwards.
  function followSpellOpener(entry,account){
    const opener=document.activeElement;
    if(opener?.dataset?.catalogEntry===undefined||owner()!==account)return;
    const action=opener.closest?.('.catalog-tile')?.querySelector('[data-catalog-book]');
    if(action?.dataset.catalogBookId===entry.id)focusBookAction(action);
  }
  function editCatalogSpell(entry,owned){
    const account=owner();
    SkazStorage.editSpell(entry,owned?.status??null,()=>{
      followSpellOpener(entry,account);
      if(typeof page!=='undefined'&&page==='library'&&ownerKey!==snapshot())void load({retainResults:true});
    });
  }
  function tileData(entry){
    const equipment=SkazUI.ordinaryEquipmentFacts(entry.item);
    const facts=[],tags=[];let subtitle=names[entry.kind]||'Справочник',effect='',levelLabel=entry.kind==='spell'?'Круг не указан':'',componentNote='';
    const present=value=>value!==undefined&&value!==null&&value!=='';
    const add=(label,value)=>facts.push([label,present(value)?String(value):'Не указано']);
    if(entry.spell){const s=entry.spell;
      levelLabel=SkazUI.spellCircleLabel(s.level);
      subtitle=schools[s.school]||'Школа не указана';
      add('Накладывание',s.castingTime);
      add('Дистанция',SkazUI.spellRange(s.range,{sight:'Видимость'}));
      add('Длительность',s.duration);add('Компоненты',Array.isArray(s.components)?s.components.join(', '):null);
      if(Array.isArray(s.components)&&s.components.length){componentNote=s.components.map(code=>({V:'V — голос',S:'S — жесты',M:'M — материалы'}[code]||code)).join(' · ');}
      const material=materialInfo(entry);if(material?.loaded){add('Материалы · стоимость',material.price);tags.push(material.badge);}
      if(s.concentration)tags.push('Концентрация');if(s.ritual)tags.push('Ритуал');
      effect=typeof SkazSpellFacts!=='undefined'?SkazSpellFacts.summary(entry)||'':'';
    }else if(entry.monster){const m=entry.monster;
      subtitle=[monsterSizes[m.size]||m.size,monsterTypes[m.type]||m.type].filter(present).join(' · ')||'Существо';
      add('Опасность',m.challenge);add('Класс доспеха',m.armorClass);add(monsterHitsLabel(m),monsterHits(m));
      add('Скорость',Object.entries(movementLabels).filter(([key])=>present(m.speed?.[key])).map(([key,label])=>label+' '+m.speed[key]+' фт').join(' · '));
    }else if(equipment){
      subtitle=equipment.category;
      for(const [label,value] of equipment.summaryFacts)add(label,value);
    }else if(entry.item||entry.artifact){const i=entry.item||entry.artifact;
      subtitle=(entry.kind==='artifact'?'Артефакт · ':'')+(equipmentTypeLabel(i.type)||'Предмет');
      if(entry.kind!=='artifact')add('Редкость',rarityLabels[i.rarity]||i.rarity);
      add('Настройка',i.attunement===true?'Требуется':i.attunement===false?'Не требуется':null);
      if(i.attunementRequirement)add('Кем настраивается',i.attunementRequirement);
      if(i.healing){const h=i.healing;add('Восстанавливает',h.diceCount+'к'+h.diceSides+(h.bonus?' + '+h.bonus:'')+' хитов');}
      if(i.charges){add('Максимум зарядов',i.charges.max);add('Восстановление',i.charges.recharge);}
    }
    if(!facts.length)tags.push('Характеристики не импортированы');
    return {subtitle,facts,tags,effect,levelLabel,componentNote};
  }
  function row(entry,index,entries){
    const name=SkazUI.spellControlName(entry,entries);
    const readLabel='Открыть: '+name;
    if(cardLayout==='cards'&&['spell','monster','item','artifact'].includes(entry.kind)){
      const {subtitle,facts,tags,effect,levelLabel,componentNote}=tileData(entry),mark=bookMark(entry);
      return `<article class="catalog-tile"><button class="catalog-tile-open" data-catalog-entry="${index}" aria-label="${escape(readLabel)}" aria-describedby="catalog-tile-type-${index} catalog-tile-tags-${index}${facts.length?` catalog-tile-facts-${index}`:''}${effect?` catalog-tile-effect-${index}`:''}${levelLabel?` catalog-tile-level-${index}`:''}${componentNote?` catalog-tile-components-${index}`:''}${mark?` catalog-tile-owned-${index}`:''}">${levelLabel?`<span class="catalog-tile-top"><span class="catalog-tile-level" id="catalog-tile-level-${index}">${escape(levelLabel)}</span>${mark?`<span class="catalog-tile-owned" id="catalog-tile-owned-${index}">${escape(mark)}</span>`:''}</span>`:''}<span class="catalog-tile-heading">${typeof SkazArt!=='undefined'?SkazArt.markup(entry,'thumbnail'):''}<span><strong>${escape(entry.name.ru)}</strong><small>${escape(entry.name.en||'')}</small><span class="catalog-tile-school" id="catalog-tile-type-${index}">${escape(subtitle)}</span></span></span>${facts.length?`<span class="catalog-tile-facts" id="catalog-tile-facts-${index}">${facts.map(([label,value])=>`<span class="catalog-tile-fact${label==="Материалы · стоимость"?" catalog-tile-fact-material":""}"><small>${escape(label)}</small><span>${escape(value)}</span></span>`).join('')}</span>`:''}${effect?`<span class="catalog-tile-effect" id="catalog-tile-effect-${index}">${escape(effect)}</span>`:''}<span class="catalog-tile-tags" id="catalog-tile-tags-${index}">${tags.map(tag=>`<span>${escape(tag)}</span>`).join('')}</span>${componentNote?`<span class="catalog-tile-components" id="catalog-tile-components-${index}">${escape(componentNote)}</span>`:''}${searchExcerpt(entry)}<span class="catalog-tile-read">Описание и правила <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></span></button>${cardSpellAction(entry,index,name)}</article>`;
    }
    return SkazUI.entryRow({entry,name:entry.name,metadata:cardSummary(entry),description:entry.text,preview:searchExcerpt(entry),className:"catalog-card catalog-row",primary:{attribute:"data-catalog-entry",value:index,label:readLabel}});
  }
  function homeResults(){
    let index=0;
    const entries=homeGroups.flatMap(group=>group.entries);
    const groups=homeGroups.map(group=>{
      const content=group.entries.length
        ? group.entries.map(entry=>row(entry,index++,entries)).join('')
        : '<p class="small">'+group.empty+'</p>'+(group.retry?'<button id="catalog-retry">Повторить загрузку книги</button>':'');
      const heading=group.book?'<h2 id="catalog-book-heading" tabindex="-1">':'<h2>';
      return '<section class="catalog-home-group">'+heading+group.title+'</h2><div class="catalog-grid catalog-view-'+cardLayout+'">'+content+'</div></section>';
    });
    return '<p class="catalog-count catalog-result-caption">'+retainedCaption('Мои материалы и последние открытия этого персонажа. Для полного списка выбери категорию.')+'</p>'+groups.join('');
  }
  function searchExcerpt(entry) {
    if(searchScope!=='text'||!query||!entry.text)return '';
    const body=entry.text,match=body.toLocaleLowerCase('ru').indexOf(query.toLocaleLowerCase('ru'));
    if(match<0)return '';
    const start=Math.max(0,match-60),end=Math.min(body.length,match+query.length+100);
    return `<span class="catalog-excerpt">${start?'…':''}${escape(body.slice(start,match))}<mark>${escape(body.slice(match,match+query.length))}</mark>${escape(body.slice(match+query.length,end))}${end<body.length?'…':''}</span>`;
  }
  function cardSummary(entry) {
    const parts=[];
    if(entry.spell){const s=entry.spell;parts.push(s.level===0?'Заговор':`${s.level} ур`,String(s.castingTime||'').split(',')[0],s.range?.type==='feet'?s.range.feet+' фт':({self:'На себя',touch:'Касание',sight:'Видимость',unlimited:'Не ограничена',special:'Особая'}[s.range?.type]||''));if(s.ritual)parts.push('Ритуал');if(s.concentration)parts.push('Концентрация');}
    if(entry.monster){const m=entry.monster;parts.push(monsterTypes[m.type]||m.type,`Опасность ${m.challenge}`,`КД ${m.armorClass}`,`Хиты ${monsterHits(m)}`);}
    const item=entry.item||entry.artifact;
    const equipment=SkazUI.ordinaryEquipmentFacts(item);
    if(equipment){
      parts.push(equipment.category,equipment.primary,equipment.price);
    }else if(item){parts.push(equipmentTypeLabel(item.type));if(item.rarity)parts.push(rarityLabels[item.rarity]||item.rarity);parts.push(item.attunement?'Требует настройки':'Без настройки');}
    if(entry.mechanic)parts.push(mechanicCategories[entry.mechanic.category]||entry.mechanic.category);
    return parts.length?`<ul class="catalog-card-summary" aria-label="Краткие характеристики">${parts.filter(Boolean).map(value=>`<li>${escape(value)}</li>`).join('')}</ul>`:'';
  }
  function updateResources(root,{resourceQueueChanged=false,resourceSettled=false}={}){
    if(!root)return false;
    if(!SkazStorage.canResource?.()&&!SkazStorage.resourceConflictInContext?.()){ownerKey='';return false;}
    if(SkazStorage.can('catalog')){
      for(const button of root.querySelectorAll('#catalog-bundled,#catalog-help')){
        button.disabled=false;
        button.removeAttribute('aria-disabled');
        button.removeAttribute('title');
      }
    }
    const nextKey=snapshot(),sameOwner=resultOwner===owner();
    const recoverBook=resourceQueueChanged&&resourceSettled&&SkazStorage.can('character')&&
      (cardBookState==='error'||cardBookState==='loading'||homeMode&&cardBookState!=='ready');
    if(recoverBook){
      if(sameOwner){
        refreshQueuedDetailBook(ownerKey,nextKey);
        refreshQueuedItem?.();
      }else invalidateDetails();
      void load({retainResults:true,recoverBook:true});
      return true;
    }
    if(resourceQueueChanged&&sameOwner&&status==='ready'&&cardBookState!=='loading'){
      // Resource commands change actor values and inventory counts, so the open catalog keeps its entries.
      refreshQueuedDetailBook(ownerKey,nextKey);
      refreshQueuedItem?.();
      ownerKey=nextKey;
      syncResultStatus();
      return true;
    }
    if(ownerKey!==nextKey){
      invalidateDetails();
      void load({retainResults:true});
    }
    return true;
  }
  async function load({focusResults=null,retainResults=false,recoverBook=false}={}) {
    checkSearchOwner();
    const requestedFilterVersion=filterDisclosureVersion,displayedEntries=result?.entries;
    checkCoverageOwner();
    const requestId = ++serial, requestedOwner=snapshot();ownerKey=requestedOwner;homeMode=isHome();homeDirty=false;
    const account=owner();
    const params = new URLSearchParams({ q: query, limit: String(limit), offset: String(offset), includeMaterials:'1' });
    if (kind === 'feat') {
      params.set('kind', 'mechanic');
      params.set('mechanicCategory', 'feat');
    } else if (kind) {
      params.set('kind', kind);
    }
    if(searchScope==='text')params.set('scope','text');
    if(sort)params.set('sort',sort);
    if(detailFilter && filterKeys[kind])params.set(filterKeys[kind],detailFilter);
    for(const key of extraKeys[kind]||[])if(extraFilters[key])params.set(key,extraFilters[key]);
    const includePublisher=kind==='spell'&&Boolean(query);
    const usesArtifactFilters=kind==='artifact'&&(params.has('itemType')||params.has('attunement')||/^item-type(?:-desc)?$/.test(sort));
    if(includePublisher)params.set('includeSpellSourceLinks','1');
    const publisherQuery=new URLSearchParams(params);
    publisherQuery.delete('offset');
    publisherRequestKey=includePublisher?publisherQuery.toString():null;
    const requestedPublisherKey=publisherRequestKey;
    const displayed=document.getElementById('catalog-results')?.querySelector('.catalog-result-caption');
    const retain=retainResults&&resultOwner===account&&(holdingResults||
      status==='ready'&&(homeMode||result?.entries.length>0)||status==='error'&&displayed);
    holdingResults=retain;
    cardBook=null;cardBookState='idle';
    status='loading';
    if(retain){
      syncResultStatus();
      refreshPublisher();
    }else refresh();
    try {
      if(homeMode){
        const [book,covered,recent]=await Promise.all([
          readCardBook().catch(()=>null),
          fetch('/api/catalog/coverage',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw new Error('Coverage unavailable');return r.json();}),
          Promise.all(recentIds().map(async id=>{const r=await fetch('/api/catalog/entry?'+new URLSearchParams({id,includeMaterials:'1'}),{cache:'no-store',signal:AbortSignal.timeout(10000)});if(r.status===404)return null;if(!r.ok)throw new Error('Recent unavailable');const value=acceptCatalogReferences(await r.json());return value.entry;}))
        ]);
        if(requestId!==serial||requestedOwner!==snapshot())return;
        const spells=book?.entries||[],queued=bookWaitsForResources();
        cardBook=book?new Map(spells.map(item=>[item.catalogId,item])):null;
        cardBookState=book?'ready':'error';
        homeGroups=[
          {title:'Недавно открытые',entries:recent.filter(Boolean),empty:'Здесь появятся открытые карточки.'},
          {book:true,title:spells.length>20?'Мои заклинания · первые 20':'Мои заклинания',
            entries:spells.map(item=>item.entry).sort((a,b)=>(a.spell?.level??99)-(b.spell?.level??99)||a.name.ru.localeCompare(b.name.ru,'ru')).slice(0,20),
            empty:book?'Книга пока пуста. Найди заклинание и добавь его из карточки.':
              queued?'Книга появится после подтверждения или сверки очереди.':'Книга заклинаний не загрузилась.',
            retry:!book&&!queued}
        ];
        result={entries:homeGroups.flatMap(group=>group.entries),total:homeGroups.reduce((sum,group)=>sum+group.entries.length,0)};
        resultOwner=account;coverage=covered;coverageOwner=account;status='ready';holdingResults=false;
        if(recoverBook)refreshAfterBookRecovery(requestId,requestedOwner,displayedEntries);
        else refresh();
        return;
      }
      const request=url=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
      const read=async response=>{
        if(!response.ok)throw new Error('Catalog unavailable');
        return acceptCatalogReferences(await response.json());
      };
      const catalogRequest=request('/api/catalog?'+params);
      const coverageRequest=request('/api/catalog/coverage').then(read);
      const values=await Promise.all([catalogRequest.then(async response=>{
        if(response.status===400&&usesArtifactFilters&&!Array.isArray((await coverageRequest).filters?.sources?.artifact)){
          throw legacyArtifactFilters;
        }
        if(response.status===400&&includePublisher&&!Object.hasOwn(await coverageRequest,'spellSourceLinkSources')){
          // An already open tab can outlive a rollback to the older API.
          if(requestId!==serial||requestedOwner!==snapshot())return null;
          if(typeof page!=='undefined'&&page!=='library'){
            status='idle';
            holdingResults=false;
            return null;
          }
          const legacy=new URLSearchParams(params);
          legacy.delete('includeSpellSourceLinks');
          return read(await request('/api/catalog?'+legacy));
        }
        return read(response);
      }),coverageRequest]);
      if (!values[0]||requestId!==serial||requestedOwner!==snapshot()) return;
      [result, coverage] = values;resultOwner=account;coverageOwner=account;acceptCatalogReferences(result);
      if(result.entries.some(entry=>entry.kind==='spell')&&typeof SkazStorage.spellbookData==='function'){
        cardBookState='loading';
        const book=loadCardBook(requestId,requestedOwner,{refreshAfter:!retain});
        if(retain)await book;
      }
      if(requestId!==serial||requestedOwner!==snapshot())return;
      publisherResponse=includePublisher?{key:requestedPublisherKey,owner:account,group:checkedPublisherGroup(result.spellSourceLinks)}:null;
      status='ready';
    } catch (error) {
      if(requestId!==serial||requestedOwner!==snapshot())return;
      publisherResponse=null;
      status=error===legacyArtifactFilters?'artifact-filters-unavailable':'error';
    }
    holdingResults=false;
    const shouldFocus=focusResults&&requestedFilterVersion===filterDisclosureVersion&&document.activeElement===focusResults;
    if(recoverBook)refreshAfterBookRecovery(requestId,requestedOwner,displayedEntries);
    else refresh();
    if(shouldFocus)focusResultHeading();
  }
  function focusResultHeading(){
    if(typeof page==='undefined'||page!=='library'||document.getElementById('dialog')?.open)return;
    const heading=document.getElementById('catalog-result-heading')||document.getElementById('catalog-results');
    if(!heading||document.activeElement===heading)return;
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start',behavior:'auto'});
  }
  function refreshAfterBookRecovery(requestId,key,displayedEntries){
    const refreshVisible=()=>{
      if(requestId!==serial||key!==snapshot()||page!=='library')return;
      const focused=document.activeElement,index=focused?.dataset?.catalogEntry;
      const id=index===undefined?null:displayedEntries?.[Number(index)]?.id;
      const retry=focused?.id==='catalog-retry';
      const visible=retry&&typeof workspaceControlVisible==='function'&&workspaceControlVisible(focused,{fully:true});
      refresh();
      if(retry&&!focused.isConnected){
        const target=document.getElementById('catalog-retry')||
          document.getElementById('catalog-book-heading')||document.getElementById('catalog-results');
        if(target){
          if(visible)focusBookAction(target);
          else target.focus({preventScroll:true});
        }
      }
      if(id&&!focused.isConnected){
        const nextIndex=result?.entries.findIndex(entry=>entry.id===id);
        if(nextIndex>=0)document.querySelector('[data-catalog-entry="'+nextIndex+'"]')?.focus({preventScroll:true});
      }
    };
    refreshQueuedDetailBook(key,key);
    const dialog=document.getElementById('dialog');
    if(dialog?.open&&document.getElementById('catalog-detail-title')){
      syncResultStatus();
      dialog.addEventListener('close',refreshVisible,{once:true});
    }else refreshVisible();
  }
  function previousResultsMessage(region) {
    if(resultOwner!==owner()||!region?.querySelector('.catalog-result-caption'))return '';
    if(holdingResults)return retainedSearchLabel;
    return queryPending()&&!homeMode&&(status==='ready'||status==='error')?'Запрос изменён':'';
  }
  const spellSaveMessages={
    saving:'Сохраняем отметку в книге…',
    pending:'Сохранение отметки не подтверждено. Закрой карточку и сверь запись в меню СКАЗ.',
    rejected:'Отметка отклонена. Сверь черновик в меню СКАЗ.',
    denied:'Нет доступа к изменению книги. Проверь права в меню СКАЗ.',
    conflict:'Книга изменилась. Сверь изменения в меню СКАЗ.'
  };
  const bookLabels=new WeakMap();
  function showBookReview(button,review){
    const original=bookLabels.get(button);
    if(Boolean(original)===review)return;
    if(review){
      bookLabels.set(button,{label:button.getAttribute('aria-label'),text:button.lastChild.textContent});
      button.setAttribute('aria-label',button.getAttribute('aria-label').replace(/^[^:]+:/,'Сверить запись в меню СКАЗ:'));
      button.lastChild.textContent=' Сверить запись';
    }else{
      button.setAttribute('aria-label',original.label);
      button.lastChild.textContent=original.text;
      bookLabels.delete(button);
    }
    button.firstElementChild.hidden=review;
  }
  function syncResultStatus(region=document.getElementById('catalog-results'),message=previousResultsMessage(region)) {
    region?.setAttribute('aria-busy',String(status==='loading'));
    const retry=region?.querySelector('#catalog-retry');
    if(retry){
      if(status==='loading')retry.setAttribute('aria-disabled','true');
      else retry.removeAttribute('aria-disabled');
    }
    region?.setAttribute('data-catalog-previous',String(Boolean(message)));
    const caption=region?.querySelector('.catalog-retained-caption');
    if(caption&&message&&caption.textContent!==message)caption.textContent=message;
    const bookLocked=!SkazStorage.can('character');
    const save=SkazStorage.spellSaveState?.();
    for(const action of region?.querySelectorAll('[data-catalog-entry], [data-catalog-book], .catalog-pages button')||[]){
      const book=action.hasAttribute('data-catalog-book');
      const review=Boolean(book&&!message&&save?.status==='pending'&&save.catalogId===action.dataset.catalogBookId&&
        status==='ready'&&!queryPending()&&resultOwner===owner()&&ownerKey===snapshot());
      if(book)showBookReview(action,review);
      const lockedBookAction=bookLocked&&book&&!review;
      if(lockedBookAction)action.setAttribute('title',bookWriteUnavailable);
      else if(action.getAttribute('title')===bookWriteUnavailable)action.removeAttribute('title');
      if(message&&!action.disabled){
        if(action.getAttribute('aria-disabled')!=='true')action.setAttribute('aria-disabled','true');
        if(!action.hasAttribute('tabindex')){
          action.setAttribute('tabindex','-1');
          action.setAttribute('data-catalog-previous-tab','');
        }
      }else{
        if(lockedBookAction)action.setAttribute('aria-disabled','true');
        else if(action.hasAttribute('aria-disabled'))action.removeAttribute('aria-disabled');
        if(action.hasAttribute('data-catalog-previous-tab')){
          action.removeAttribute('data-catalog-previous-tab');
          action.removeAttribute('tabindex');
        }
      }
    }

    const live=document.getElementById('catalog-search-status');
    if(live&&live.textContent!==message)live.textContent=message;
  }
  function refreshResults() {
    const region=document.getElementById('catalog-results');
    if(!region)return;
    const previousMessage=previousResultsMessage(region);
    const html=previousMessage?null:results();
    if(html!==null&&resultMarkup.get(region)!==html){
      const focused=document.activeElement;
      const resumeResult=captureResultFocus(focused);
      const activeSpell=focused?.dataset?.catalogBookId;
      const wasVisible=activeSpell&&typeof workspaceControlVisible==='function'&&workspaceControlVisible(focused,{fully:true});
      region.innerHTML=html;
      resultMarkup.set(region,html);
      if(resumeResult)pendingResultFocus.set(region,resumeResult);
      if(activeSpell&&focused.isConnected===false){
        const actions=[...region.querySelectorAll('[data-catalog-book]')].filter(button=>button.dataset.catalogBookId===activeSpell);
        const replacement=actions.find(button=>button.dataset.catalogBook===focused.dataset.catalogBook)||actions[0]||region;
        // A delayed response must not undo the reader's own scroll.
        if(wasVisible&&replacement!==region&&!workspaceControlVisible(replacement,{fully:true}))focusBookAction(replacement);
        else replacement.focus({preventScroll:true});
      }
      if(typeof revealCatalogSearch==='function')revealCatalogSearch({results:true});
      if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    }
    if(html!==null)rememberResults(region,previousMessage);
    else syncResultStatus(region,previousMessage);
    const resume=pendingResultFocus.get(region);
    pendingResultFocus.delete(region);
    resume?.();
    refreshPublisher();
  }
  function refreshPublisher(){
    const region=document.getElementById('catalog-publisher-results');
    if(!region)return;
    const html=publisherMarkup();
    if(resultMarkup.get(region)!==html){region.innerHTML=html;resultMarkup.set(region,html);}
  }
  function refresh() {
    if (typeof page !== 'undefined' && page === 'library') {
      refreshResults();
      resumeSheetReader();
      syncFilterOptions();
      const notice = document.querySelector('.catalog-about .notice p');
      if (notice && coverage) notice.textContent = `В базе: ${coverage.total}. Справочных ссылок: ${coverage.referenceOnly}, личных записей: ${coverage.personal}, CC BY 4.0: ${coverage.openlyLicensed || 0}. Предметы и артефакты можно добавить в инвентарь из карточки.${scopeText()}`;
      const typeRegion=document.getElementById('catalog-creature-coverage');
      if(typeRegion){
        const rows=creatureCoverageRows(),list=typeRegion.querySelector?.('[data-creature-coverage-rows]');
        if(list&&rows!==null){
          if(list.innerHTML!==rows)list.innerHTML=rows;
        }else{
          const markup=creatureCoverage(rows);
          if(typeRegion.innerHTML!==markup)typeRegion.innerHTML=markup;
        }
      }
      if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    }
  }
  function monsterHits(monster) {
    return monster.initialHitPoints === undefined ? monster.hitPoints : monster.initialHitPoints + ' / ' + monster.hitPoints;
  }
  function monsterHitsLabel(monster) {
    return monster.initialHitPoints === undefined ? 'Хиты (базовые)' : 'Хиты (на старте / максимум)';
  }
  function facts(entry) {
    const rows=[];
    const add=(label,value,appearance)=>rows.push(`<div${appearance?` class="catalog-fact-${appearance}"`:''}><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`);
    const school=schools;
    if(entry.mechanic)add('Раздел',mechanicCategories[entry.mechanic.category]||entry.mechanic.category);
    if(entry.spell){const x=entry.spell;add('Уровень',x.level===0?'Заговор':x.level);add('Школа',school[x.school]||x.school);add('Накладывание',x.castingTime,'primary');add('Дистанция',SkazUI.spellRange(x.range,{unit:'футов'}),'primary');add('Компоненты',x.components.join(', '));add('Длительность',x.duration);add('Концентрация',x.concentration?'Нужна':'Не нужна','primary');add('Ритуал',x.ritual?'Да':'Нет');}
    if(entry.monster){const x=entry.monster;add('Размер',monsterSizes[x.size]||x.size);add('Тип',monsterTypes[x.type]||x.type);add('Класс доспеха',x.armorClass,'primary');add(monsterHitsLabel(x),monsterHits(x),'primary');add('Опасность',x.challenge,'primary');add('Опыт',x.xp);for(const [key,n] of Object.entries(x.speed))add({walk:'Скорость',climb:'Лазание',swim:'Плавание',fly:'Полёт',burrow:'Копание'}[key]||key,n+' футов');for(const [key,n] of Object.entries(x.abilities)){const mod=Math.floor((n-10)/2);add({str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР'}[key]||key,`${n} (${mod>=0?'+':''}${mod})`);}}
    const x=entry.item||entry.artifact;
    const equipment=SkazUI.ordinaryEquipmentFacts(x);
    if(equipment){
      add('Тип предмета',equipment.category);
      for(const [label,value] of equipment.facts)add(label,value);
    }else if(x){add('Тип предмета',({...itemTypes,other:'Другой'})[x.type]||x.type);if(x.rarity)add('Редкость',rarityLabels[x.rarity]||x.rarity);add('Настройка',x.attunement?(x.attunementRequirement||'Требуется'):'Не требуется','primary');if(x.healing)add('Лечение',`${x.healing.diceCount}d${x.healing.diceSides}${x.healing.bonus?' + '+x.healing.bonus:''}`,'primary');if(x.charges){add('Максимум зарядов',x.charges.max,'primary');add('Восстановление',x.charges.recharge,'recovery');}}
    return rows.length?`<section class="catalog-facts"><h3>Характеристики</h3><dl>${rows.join('')}</dl><p>Справочные данные. Эффекты автоматически не применяются.</p></section>`:'';
  }
  function details(index) {
    if(status!=='ready'||queryPending()||ownerKey!==snapshot())return;
    const entry = result?.entries[index];
    if (!entry) return;
    trail=[]; returnToInventory=null; referenceReturn=null; showDetails(entry);
  }
  function returnFromReference(){
    const previous=referenceReturn;
    ++detailSerial;
    referenceReturn=null;
    trail=[];
    return previous?.valid()&&previous.onBack()!==false;
  }
  function focusReaderTarget(target,content){
    const toolbar=document.querySelector('#dialog .catalog-reference-navigation');
    const nav=document.querySelector('#dialog .catalog-reader-nav');
    // Measure the sticky element on each jump because the available space can change.
    const sticky=[toolbar,nav].find(element=>element&&getComputedStyle(element).position==='sticky');
    const padding=sticky?parseFloat(getComputedStyle(content).paddingTop)||0:0;
    const reserved=sticky?sticky.getBoundingClientRect().height+padding:0;
    target.style.scrollMarginTop=(reserved+16)+'px';
    target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'instant'});
  }
  function showDetails(entry, related, returnToLink, spellReturn) {
    if(referenceReturn&&!referenceReturn.valid())return;
    const token=++detailSerial; currentEntry=entry;rememberEntry(entry);
    refreshQueuedItem=null;
    waitingReader=null;
    summonReader=null;
    const knownCaster=SkazStorage.spellLearningMode?.()==='known';
    if(related)relatedCache.set(entry,related);
    const hasRelated=entry.links?.length||relatedHints.has(entry);
    // Restrict links again at the rendering boundary, even for previously imported data.
    let source = '';
    try { const url = new URL(entry.source.url); if (['http:', 'https:'].includes(url.protocol)) source = `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Открыть источник <span class="ui-inline-icon" data-ui-icon="external"></span></a>`; } catch {}
    const readerNav=`<nav class="catalog-reader-nav" data-dialog-sticky="top" aria-label="Разделы карточки"><strong class="catalog-reader-name" title="${escape(entry.name.ru)}">${escape(entry.name.ru)}</strong><div class="catalog-reader-actions"><button data-catalog-section="catalog-detail-title">В начало</button><button data-catalog-section="catalog-body-title">Описание</button>${materialInfo(entry)?'<button data-catalog-section="catalog-material-title">Материалы</button>':''}${hasRelated?'<button data-catalog-section="catalog-links-title">Связи</button>':''}<button data-catalog-section="catalog-source-title">Источник</button></div></nav>`;
    const summonAction=!referenceReturn&&typeof SkazPlay!=='undefined'&&SkazPlay.canSummonEntry?.(entry);
    const summary=entry.kind==='spell'&&typeof SkazSpellFacts!=='undefined'
      ? SkazSpellFacts.summary(entry,referenceReturn?.spellFactsLevel) : null;
    const spellSummaryMarkup=summary?`<p class="catalog-reader-summary">${escape(summary)}</p>`:'';
    const navigation=referenceReturn
     ? `<div class="catalog-reference-navigation" data-dialog-sticky="top">${readerNav}<button id="catalog-reference-back"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> ${escape(referenceReturn.label||'К сохранённому предмету')}</button></div><p class="catalog-reference-note">${referenceReturn.label?'Просмотр материала не меняет лист и имущество.':'Актуальная справка из каталога. Сохранённая карточка и имущество не меняются.'}</p>`
     : readerNav;
    modal(`${navigation}${returnToInventory?`<button id="inventory-return"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> К ${inventoryMode==='creature'?'перечню существ':'охвату заклинаний'}</button>`:''}${trail.length?'<button id="catalog-detail-back"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> К предыдущему материалу</button>':''}<div class="overline catalog-reader-edition">${entry.kind==='mechanic'&&entry.mechanic?.category==='feat'?names.feat:names[entry.kind]} · D&D 2014</div><h2 id="catalog-detail-title" data-close-on-route-change tabindex="-1" autofocus>${escape(entry.name.ru)}</h2>${typeof SkazArt!=='undefined'?SkazArt.markup(entry,'card'):''}<p class="catalog-reader-alias">${escape(entry.name.en)}</p>${summonAction?'<button id="catalog-add-summon" class="primary">Добавить как призыв</button><span id="catalog-summon-status" role="status"></span>':''}${!referenceReturn&&["item", "artifact"].includes(entry.kind) ? '<button id="catalog-add-inventory" class="primary">В инвентарь <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button><span role="status" id="catalog-item-status"></span>' : ''}${!referenceReturn&&entry.kind === "spell" ? '<div class="catalog-spell-actions"><button id="catalog-known" disabled>'+(knownCaster?'Добавить в известные':'Изучить')+'</button>'+(knownCaster?'':'<button id="catalog-prepared" class="primary" disabled>Подготовить</button>')+'<button id="catalog-add-spell" disabled>В книгу заклинаний…</button><p id="catalog-book-status" role="status">Проверяем книгу…</p></div>' : ''}${spellSummaryMarkup}${facts(entry)}${materialDetails(entry)}<h3 id="catalog-body-title" tabindex="-1">Описание</h3>${entry.text ? `<div class="catalog-text">${escape(entry.text)}</div>` : '<p>Здесь сохранена справочная ссылка. Текст материала не импортирован.</p>'}${whelmClarificationLink(entry)}${hasRelated?'<section class="catalog-related"><h3 id="catalog-links-title" tabindex="-1">Связанные материалы</h3><div id="catalog-related" aria-live="polite">Загружаем связи…</div><p id="catalog-related-feedback" class="small" role="status"></p></section>':''}<details class="catalog-source-details"><summary id="catalog-source-title" tabindex="-1">Источник и версия</summary><dl class="catalog-meta"><dt>Источник</dt><dd>${escape(entry.source.title)}</dd><dt>Версия</dt><dd>${escape(entry.source.version)}</dd><dt>Использование</dt><dd>${usageLabel(entry.source.usage)}</dd><dt>Условия, указанные при импорте</dt><dd>${escape(entry.source.terms)}</dd>${entry.source.attribution ? `<dt>Атрибуция</dt><dd>${escape(entry.source.attribution)}</dd><dt>Изменения</dt><dd>${escape(entry.source.changes)}</dd>` : ''}</dl>${source}</details>`,{onCancel:referenceReturn?.returnOnEscape?returnFromReference:null,focusReturn:referenceReturn?.focusReturn,revealFocusOnResize:'when-visible'});
    if(typeof SkazPersonalArtCards!=='undefined')SkazPersonalArtCards.mount(document.getElementById('dialog-content'),entry);
    if(hasRelated)loadRelated(entry,token,returnToLink);
    if(!referenceReturn&&entry.kind==='spell'&&SkazStorage.spellbookData){
      prepareDetailBook(entry,token,knownCaster,spellReturn?.book);
      if(spellReturn){
        const status=document.getElementById('catalog-book-status');
        const editor=document.getElementById('catalog-add-spell');
        status.tabIndex=-1;
        focusReaderTarget(spellReturn.focusEditor&&!editor.disabled?editor:status,document.getElementById('dialog-content'));
      }
    }
    if(summonAction)bindSummonAction(entry,token);
    if(!referenceReturn&&['item','artifact'].includes(entry.kind)){
      const action=document.getElementById('catalog-add-inventory');
      if(waitForSheet(entry,'catalog-item-status')){
        setInventoryAccess(action,false);
        action.removeAttribute('title');
        action.setAttribute('aria-describedby','catalog-item-status');
      }else bindInventoryAction(entry,token);
    }
  }
  let summonReader=null;
  function bindSummonAction(entry,token){
    const account=owner(),action=document.getElementById('catalog-add-summon');
    summonReader={action,account,entry:currentEntry};
    action.onclick=()=>{
      if(detailVisible(token)&&account===owner()&&SkazPlay.canSummonEntry(entry))SkazPlay.addCatalogSummon(entry);
    };
  }
  // Summons belong to this session. Keep them available while a sheet is being sent.
  // Only pause the action when that sheet actually changes the catalog snapshot.
  function pauseSummonReader(){
    const reader=summonReader;
    summonReader=null;
    if(!reader||reader.action!==document.getElementById('catalog-add-summon')||!detailVisible(detailSerial))return;
    const {action,entry,account}=reader;
    action.setAttribute('aria-disabled','true');
    action.onclick=null;
    const fieldId='catalog-summon-status',field=document.getElementById(fieldId);
    action.setAttribute('aria-describedby',fieldId);
    if(account!==owner()||currentEntry!==entry||page!=='library'||trail.length||returnToInventory){
      field.textContent='Данные игры обновились. Открой карточку заново.';
      return;
    }
    action.setAttribute('aria-busy','true');
    waitingReader={entry,account,fieldId,field,action,content:JSON.stringify(entry)};
  }
  function setInventoryAccess(action,allowed){
    action.disabled=!allowed;
    action.setAttribute('aria-disabled',String(action.disabled));
    if(allowed&&action.title==='Недоступно с текущими правами')action.removeAttribute('title');
  }
  function bindInventoryAction(entry,token){
    const account=owner(),action=document.getElementById('catalog-add-inventory');
    const current=()=>detailVisible(token)&&owner()===account;
    action.onclick=()=>{if(current()&&SkazStorage.can('character'))SkazStorage.addInventory(entry);};
    refreshQueuedItem=()=>{
      if(current())setInventoryAccess(action,SkazStorage.can('character'));
    };
  }
  const detailVisible = token => (!referenceReturn||referenceReturn.valid()) && token===detailSerial && document.getElementById('dialog')?.open && document.getElementById('catalog-detail-title');
  let detailBook=null,refreshQueuedItem=null,relatedOpening=null;
  function editRelatedSpell(detail){
    const {entry,owned}=detail,readerOwner=owner(),openedPage=page,editorTrail=trail;
    ++detailSerial;
    const reopen=(book,focusEditor)=>{
      if(editorTrail!==trail||currentEntry!==entry||readerOwner!==owner()||openedPage!==page)return false;
      showDetails(entry,undefined,undefined,{book,focusEditor});
      return true;
    };
    SkazStorage.editSpell(entry,owned?.status??null,null,{returnToCard:{
      cancel:()=>reopen(detail.scope===snapshot()?(owned?[owned]:[]):undefined,true),
      saved:book=>reopen(book,false),
    }});
  }
  function paintDetailBook(detail){
    if(!detail.loaded||detail.scope!==snapshot()||!detailVisible(detail.token))return;
    const {entry,knownCaster,owned}=detail,existing=owned?.status,alwaysPrepared=owned?.alwaysPrepared===true;
    const allowed=SkazStorage.can('character');
    const status=document.getElementById('catalog-book-status');
    const editor=document.getElementById('catalog-add-spell');
    editor.disabled=alwaysPrepared||!allowed;
    editor.setAttribute?.('aria-disabled',String(editor.disabled));
    if(allowed&&editor.title==='Недоступно с текущими правами')editor.removeAttribute('title');
    editor.textContent=owned?'Изменить отметку…':'В книгу заклинаний…';
    editor.onclick=()=>{
      if(!detailVisible(detail.token)||detail.scope!==snapshot()||alwaysPrepared||!SkazStorage.can('character'))return;
      if(trail.length)editRelatedSpell(detail);
      else editCatalogSpell(entry,owned);
    };
    status.textContent=alwaysPrepared?'Постоянно подготовлено умением класса · вне обычного предела подготовки':knownCaster&&existing?'В книге · Известно':existing==='prepared'?'В книге · Подготовлено':existing==='known'?'В книге · Изучено':'Ещё не в книге';
    if(!allowed&&detail.retained)status.textContent+=' · '+bookWriteUnavailable;
    for(const [id,mark] of knownCaster?[['catalog-known','known']]:[['catalog-known','known'],['catalog-prepared','prepared']]){
      const button=document.getElementById(id);
      button.disabled=alwaysPrepared||(knownCaster?!!existing:existing===mark)||!allowed;
      button.setAttribute?.('aria-disabled',String(button.disabled));
      if(allowed&&button.title==='Недоступно с текущими правами')button.removeAttribute('title');
      button.onclick=async()=>{
        if(!detailVisible(detail.token)||detail.scope!==snapshot()||alwaysPrepared||detail.writing||!SkazStorage.can('character'))return;
        const keepReader=trail.length>0;
        const readerOwner=owner(),related=document.getElementById('catalog-related');
        const lockLinks=renderedRelated.get(related)?.entry===entry;
        detail.writing=true;
        relatedOpening=null;
        if(lockLinks){
          setRelatedBusy(related,true);
          relatedFeedback('Сохраняем отметку…');
        }
        if(keepReader){
          status.textContent='Сохраняем отметку…';
          if(document.activeElement===button){
            status.tabIndex=-1;
            status.focus();
          }
          for(const action of button.closest('.catalog-spell-actions').querySelectorAll('button'))action.disabled=true;
          editor.setAttribute('aria-disabled','true');
        }else button.disabled=true;
        try{
          const saving=SkazStorage.setSpell(entry,mark,detail.key,{keepReader});
          // Direct writes close the reader synchronously, before the response.
          if(!keepReader)followSpellOpener(entry,readerOwner);
          const confirmedBook=await saving;
          if(keepReader&&button.isConnected&&detailBook===detail&&owner()===readerOwner&&detailVisible(detailSerial)){
            prepareDetailBook(entry,detailSerial,knownCaster,confirmedBook);
          }
        }catch(error){if(detailVisible(detail.token)&&detail.scope===snapshot()){paintDetailBook(detail);status.textContent=error.message;}}
        finally{
          detail.writing=false;
          if(lockLinks&&detailVisible(detailSerial)&&currentEntry===entry&&document.getElementById('catalog-related')===related){
            setRelatedBusy(related,false);
            relatedFeedback('');
          }
        }
      };
    }
  }
  const readerSheetMessages={
    saving:'Сохраняем лист…',
    pending:'Сохранение листа не подтверждено. Повтори отправку в меню СКАЗ.',
    conflict:'Игра изменилась. Сверь изменения листа в меню СКАЗ.',
    denied:'Нет доступа к изменению листа. Проверь доступ в меню СКАЗ.',
    rejected:'Сервер отклонил изменения листа. Проверь их перед сохранением.'
  };
  let waitingReader=null;
  function waitForSheet(entry,fieldId,knownCaster){
    if(page!=='library'||trail.length||returnToInventory||
       !readerSaveMessage(entry))return false;
    const field=document.getElementById(fieldId);
    waitingReader={field,fieldId,entry,knownCaster,account:owner(),content:JSON.stringify(entry)};
    updateSheetReaderStatus();
    return true;
  }
  function activeWaitingReader(){
    const w=waitingReader;
    if(!w)return null;
    if(currentEntry!==w.entry||!detailVisible(detailSerial)||w.field!==document.getElementById(w.fieldId)){
      waitingReader=null;
      return null;
    }
    if(w.account!==owner()){
      waitingReader=null;
      w.action?.removeAttribute('aria-busy');
      w.field.textContent='Данные игры обновились. Открой карточку заново.';
      return null;
    }
    return w;
  }
  function readerSaveMessage(entry){
    return readerSheetMessages[SkazStorage.sheetSaveStatus?.()]||
      (entry.kind==='spell'&&spellSaveMessages[SkazStorage.spellSaveState?.()?.status]);
  }
  let trackingSpellSave=false;
  function updateSheetReaderStatus(){
    const spellSave=Boolean(SkazStorage.spellSaveState?.());
    if((spellSave||trackingSpellSave)&&page==='library'&&document.getElementById('catalog-results'))syncResultStatus();
    trackingSpellSave=spellSave;
    const waiting=activeWaitingReader();
    if(!waiting)return;
    const message=readerSaveMessage(waiting.entry);
    if(message&&waiting.field.textContent!==message)waiting.field.textContent=message;
  }
  function resumeSheetReader(){
    const waiting=activeWaitingReader();
    if(!waiting||status==='loading'||status==='idle'||ownerKey!==snapshot()||SkazStorage.sheetSaveStatus?.()||readerSaveMessage(waiting.entry))return;
    waitingReader=null;
    const {entry,field,knownCaster}=waiting;
    const fresh=status==='ready'&&resultOwner===waiting.account&&result.entries.find(e=>
      e.id===entry.id&&e.kind===entry.kind&&JSON.stringify(e)===waiting.content);
    if(entry.kind==='monster'){
      waiting.action.removeAttribute('aria-busy');
      if(!fresh||!SkazPlay.canSummonEntry(fresh)){
        field.textContent='Данные игры обновились. Открой карточку заново.';
        return;
      }
      bindSummonAction(fresh,detailSerial);
      summonReader.action.removeAttribute('aria-disabled');
      summonReader.action.removeAttribute('aria-describedby');
      field.textContent='';
      return;
    }
    if(!fresh||!SkazStorage.can('character')||
       (entry.kind==='spell'&&knownCaster!==(SkazStorage.spellLearningMode?.()==='known'))){
      field.textContent='Данные игры обновились. Открой карточку заново.';
      return;
    }
    if(entry.kind!=='spell'){
      bindInventoryAction(fresh,detailSerial);
      refreshQueuedItem();
      field.textContent='Лист сохранён.';
      return;
    }
    field.textContent='Проверяем книгу…';
    prepareDetailBook(fresh,detailSerial,knownCaster,cardBookState==='ready'?[...cardBook.values()]:null);
  }
  function prepareDetailBook(entry,token,knownCaster,confirmedBook){
    const scope=snapshot();
    const detail={entry,token,knownCaster,scope,key:SkazStorage.snapshotKey(),loaded:false,owned:null,retained:false};
    detailBook=detail;
    if(waitForSheet(entry,'catalog-book-status',knownCaster))return;
    const accept=owned=>{
      if(!detailVisible(token)||scope!==snapshot())return;
      detail.owned=owned;detail.loaded=true;paintDetailBook(detail);
    };
    if(Array.isArray(confirmedBook)){
      accept(confirmedBook.find(item=>item.catalogId===entry.id));
    }else if(bookWaitsForResources()&&page==='library'&&status==='ready'&&cardBookState==='ready'&&resultOwner===owner()&&ownerKey===scope){
      detail.retained=true;
      accept(cardBook?.get(entry.id));
    }else{
      readCardBook().then(book=>accept(book.entries.find(item=>item.catalogId===entry.id))).catch(()=>{
        if(detailVisible(token)&&scope===snapshot())document.getElementById('catalog-book-status').textContent='Книга недоступна. Повторно открой карточку после подключения.';
      });
    }
  }
  function refreshQueuedDetailBook(previous,next){
    const detail=detailBook;
    if(!detail||detail.scope!==previous||!detailVisible(detail.token))return;
    detail.scope=next;detail.key=SkazStorage.snapshotKey();detail.retained=true;
    if(cardBookState==='ready'){
      detail.owned=cardBook?.get(detail.entry.id);detail.loaded=true;
    }
    const focused=document.activeElement;
    paintDetailBook(detail);
    if(focused?.disabled&&focused.closest('.catalog-spell-actions')){
      const status=document.getElementById('catalog-book-status');
      status.tabIndex=-1;status.focus({preventScroll:true});
    }
  }
  async function loadMaterialDetails(){
    const entry=currentEntry,token=detailSerial,key=snapshot();
    if(!entry||!detailVisible(token)||materialReferences.has(entry))return;
    const button=document.getElementById('catalog-material-load');if(button)button.disabled=true;
    const notice=document.getElementById('catalog-material-status');if(notice)notice.textContent='Загружаем справку…';
    try{
      const value=await getEntry(entry.id);
      if(!detailVisible(token)||key!==snapshot()||entry!==currentEntry)return;
      materialReferences.set(entry,JSON.stringify(entry)===JSON.stringify(value.entry)?materialReferences.get(value.entry)||null:null);
      const searchToken=serial;document.getElementById('dialog')?.addEventListener('close',()=>{
        if(key!==snapshot()||searchToken!==serial)return;
        const focused=document.activeElement?.dataset?.catalogEntry;refresh();
        if(focused!==undefined&&/^\d+$/.test(focused))document.querySelector('[data-catalog-entry="'+focused+'"]')?.focus({preventScroll:true});
      },{once:true});
      const region=document.getElementById('catalog-material-details');
      if(region){region.outerHTML=materialDetails(entry);document.getElementById('catalog-material-title')?.focus({preventScroll:true});}
    }catch{
      if(!detailVisible(token)||key!==snapshot()||entry!==currentEntry)return;
      if(button)button.disabled=false;if(notice)notice.textContent='Справка недоступна. Можно повторить; запись и действия остаются доступны.';
    }
  }
  async function getEntry(id,{reviewed=false}={}) {
    const params=new URLSearchParams({id,includeMaterials:'1'});
    if(reviewed)params.set('reviewed','1');
    const response=await fetch('/api/catalog/entry?'+params,{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('Материал недоступен');
    return acceptCatalogReferences(await response.json());
  }
  async function reviewedFeatText(id) {
    const {entry}=await getEntry(id,{reviewed:true});
    if(entry.id!==id||entry.kind!=='mechanic'||entry.ruleset!=='5e-2014'||
       entry.mechanic?.category!=='feat'||typeof entry.text!=='string'||!entry.text.trim()){
      throw new Error('Нет проверенного описания черты');
    }
    return entry.text;
  }
  const relatedListRetry='<button id="catalog-related-retry">Повторить загрузку связей</button>';
  function invalidateDetails(){
    // Drop a pending action immediately on owner change, even if the user switches back.
    if(waitingReader)activeWaitingReader();
    pauseSummonReader();
    ++detailSerial;
    relatedCache=new WeakMap();
    if(!detailVisible(detailSerial))return;
    const region=document.getElementById('catalog-related');
    if(region?.getAttribute('aria-busy')!=='true')return;
    if(!region.querySelector('button'))region.innerHTML=relatedListRetry;
    setRelatedBusy(region,false);
    relatedFeedback('Данные игры обновились. Повтори действие.');
  }
  function relatedFeedback(text){
    const status=document.getElementById('catalog-related-feedback');
    if(status)status.textContent=text;
  }
  function setRelatedBusy(region,busy){
    region.setAttribute('aria-busy',String(busy));
    for(const action of region.querySelectorAll('button'))action.setAttribute('aria-disabled',String(busy));
  }
  async function loadRelated(entry,token,returnToLink) {
    const region=document.getElementById('catalog-related');
    if(!region||region.getAttribute('aria-busy')==='true')return;
    const retry=region.querySelector('#catalog-related-retry');
    if(returnToLink)region.dataset.returnToLink=returnToLink;
    const linkToRestore=region.dataset.returnToLink;
    const originalFocus=document.activeElement;
    setRelatedBusy(region,true);
    if(retry)relatedFeedback('Повторяем загрузку связей…');
    try {
      let related=relatedCache.get(entry);
      if(!related){
        const value=await getEntry(entry.id);
        related=JSON.stringify(value.entry)===JSON.stringify(entry)?value.related:
          value.related.filter(item=>entry.links?.includes(item.id));
      }
      if(!detailVisible(token))return;
      const restoreRetry=retry&&document.activeElement===retry;
      region.innerHTML=related.map(item=>'<button data-catalog-related="'+escape(item.id)+'">'+escape(item.name.ru)+' · '+
        escape(item.name.en)+' <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button>').join('')||'Связанные материалы сейчас недоступны.';
      relatedCache.set(entry,related);
      // A revision clears request caches, while visible links still open through the current API.
      renderedRelated.set(region,{entry,related});
      setRelatedBusy(region,false);
      relatedFeedback('');
      delete region.dataset.returnToLink;
      if((returnToLink&&document.activeElement===originalFocus)||restoreRetry){
        const links=[...region.querySelectorAll('[data-catalog-related]')];
        const restored=links.find(button=>button.dataset.catalogRelated===linkToRestore);
        (restored||links[0]||document.getElementById('catalog-links-title'))?.focus();
      }
    }catch{
      if(!detailVisible(token))return;
      if(!retry)region.innerHTML=relatedListRetry;
      setRelatedBusy(region,false);
      relatedFeedback('Не удалось загрузить список связей.');
    }
  }
  async function openRelated(id) {
    if(!detailVisible(detailSerial)||detailBook?.writing&&detailBook.entry===currentEntry)return;
    const region=document.getElementById('catalog-related');
    if(!region||region.getAttribute('aria-busy')==='true')return;
    const rendered=renderedRelated.get(region);
    if(!(currentEntry?.links?.includes(id)||rendered?.entry===currentEntry&&rendered.related.some(item=>item.id===id)))return;
    // Loading a link belongs to this reader but can be superseded by a book write.
    const previous=currentEntry,token=detailSerial,opening={};
    relatedOpening=opening;
    const visible=()=>relatedOpening===opening&&detailVisible(token);
    setRelatedBusy(region,true);
    relatedFeedback('Открываем материал…');
    try{
      const value=await getEntry(id);if(!visible())return;
      trail.push({entry:previous,relatedId:id});if(trail.length>20)trail.shift();
      showDetails(value.entry,value.related);
    }catch{
      if(!visible())return;
      setRelatedBusy(region,false);
      relatedFeedback('Материал недоступен. Выбери эту связь ещё раз.');
    }finally{
      if(relatedOpening===opening)relatedOpening=null;
    }
  }
  async function openReference(id,onBack,valid,{feat=false,spellReference=null,focusReturn=null}={}) {
    if(typeof onBack!=='function'||typeof valid!=='function'||!valid())return;
    const token=++detailSerial;trail=[];returnToInventory=null;
    const label=feat?'К листу персонажа':spellReference?.backLabel;
    const reviewed=feat||Boolean(spellReference);
    referenceReturn={onBack,valid,label,focusReturn};
    const visible=()=>token===detailSerial&&valid()&&document.getElementById('dialog')?.open&&document.getElementById('catalog-reference-loading');
    const back='<button id="catalog-reference-back"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> '+(label||'К сохранённому предмету')+'</button>';
    const showStatus=(title,message)=>modal('<div id="catalog-reference-loading" data-close-on-route-change><h2>'+title+'</h2><p>'+message+'</p>'+back+'</div>',{focusReturn});
    showStatus(feat?'Правила черты':spellReference?'Справка о заклинании':'Справка о предмете','Открываем актуальный материал…');
    try{
      const value=await getEntry(id,{reviewed});
      if(!visible())return;
      if(spellReference&&value.entry.kind!=='spell')throw new Error('Нужна карточка заклинания');
      const backFocused=document.activeElement?.id==='catalog-reference-back';
      showDetails(value.entry,value.related);
      if(reviewed)document.getElementById(backFocused?'catalog-reference-back':'catalog-detail-title')?.focus({preventScroll:true});
    }
    catch{
      if(!visible())return;
      const backFocused=document.activeElement?.id==='catalog-reference-back';
      showStatus('Материал недоступен',feat?'Черта остаётся в листе. Вернись к ней и попробуй открыть правила позже.':spellReference?.error??'Сохранённая карточка остаётся в инвентаре. Вернись к ней и попробуй открыть справку позже.');
      if(reviewed&&backFocused)document.getElementById('catalog-reference-back')?.focus({preventScroll:true});
    }
  }
  const bundleVisible = token => token===bundleSerial && document.getElementById('dialog')?.open && document.getElementById('bundled-catalog');
  async function previewBundled() {
    if(installing)return;
    if(SkazStorage.can && !SkazStorage.can('catalog'))return modal('<h2>Подборкой управляет администратор</h2><p>Материалы доступны для чтения и добавления в личный лист. Установка общей базы выполняется владельцем сервера.</p>');
    const token=++bundleSerial;
    modal('<div id="bundled-catalog"><h2>Проверенная подборка</h2><p role="status">Сверяем состав с твоим справочником…</p></div>');
    try{
      const response=await fetch('/api/catalog/bundled',{cache:'no-store',signal:AbortSignal.timeout(10000)}),value=await response.json();
      if(!response.ok)throw new Error(value.error||'Не удалось проверить подборку');
      if(!bundleVisible(token))return;
      modal(`<div id="bundled-catalog" class="catalog-review"><div class="catalog-review-body"><div class="overline">ПРОВЕРЕННЫЕ ИСТОЧНИКИ · D&D 2014</div><h2>Добавить в справочник</h2><p>Это ограниченная подборка, а не полная база D&D. Русские краткие изложения SRD 5.1 с атрибуцией CC BY 4.0 и справочные ссылки без копирования текста.</p><ul class="catalog-review-counts">${Object.entries(value.categories).map(([kind,count])=>`<li>${names[kind]||escape(kind)}: ${Number(count)}</li>`).join('')}</ul><p>Всего в подборке: ${Number(value.total)}. Добавится: ${Number(value.added)}. Обновится: ${Number(value.updated||0)}. Уже совпадает: ${Number(value.unchanged)}.</p>${value.updates?.length?`<section class="catalog-updates"><h3>Будут обновлены</h3><ul>${value.updates.map(item=>`<li><strong>${escape(item.name.ru)}</strong><p>${escape(item.reason)}</p><details><summary>Версии источника <span class="ui-inline-icon entry-disclosure-icon" data-ui-icon="chevron-down"></span></summary><small>${escape(item.fromVersion)} → ${escape(item.toVersion)}</small></details></li>`).join('')}</ul></section>`:''}<p>Игра и ресурсы персонажей не меняются. Обновляются только известные прежние версии подборки. Личные правки защищены: конфликт остановит всю установку. Сохранённые карточки в личной книге и инвентаре остаются прежними.</p></div><div class="catalog-review-actions"><p>${Number(value.added)} новых · ${Number(value.updated||0)} обновления</p><button id="install-bundled" class="primary" ${value.added===0&&!value.updated?'disabled':''}>${value.added===0&&!value.updated?'Подборка уже установлена':value.updated?'Применить изменения':'Добавить подборку'}</button><p id="bundled-message" role="status"></p></div></div>`);
      document.getElementById('install-bundled').onclick=()=>installBundled(value.version,token);
    }catch(error){if(bundleVisible(token))modal(`<div id="bundled-catalog"><h2>Подборка недоступна</h2><p>${escape(error.message)}</p><button id="catalog-bundled">Проверить снова</button></div>`);}
  }
  async function installBundled(version,token) {
    if(installing||!bundleVisible(token))return;
    installing=true;const button=document.getElementById('install-bundled');button.disabled=true;
    document.getElementById('bundled-message').textContent='Добавляем материалы…';
    try{
      const response=await fetch('/api/catalog/bundled',{method:'POST',headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1'},body:JSON.stringify({version}),signal:AbortSignal.timeout(10000)}),value=await response.json();
      if(!response.ok)throw new Error(value.error||'Не удалось установить подборку');
      relatedCache=new WeakMap();
      for(const id of ['spell-catalog-setup','inventory-catalog-setup']){const host=document.getElementById(id);if(host)host.innerHTML='';}
      if(bundleVisible(token))modal(`<div id="bundled-catalog"><h2>Подборка установлена</h2><p>Добавлено: ${Number(value.added)}. Обновлено: ${Number(value.updated||0)}. Уже совпадало: ${Number(value.unchanged)}. Прогресс игры не изменён.</p><button id="bundled-done" class="primary">Готово</button></div>`);
      await load();
    }catch(error){if(bundleVisible(token)){button.disabled=false;document.getElementById('bundled-message').textContent=error.message+'. Повтор безопасен: совпавшие записи не дублируются.';}}
    finally{installing=false;}
  }
  let inventoryMode='spell',inventorySerial=0,inventoryData=null,inventoryQuery='',inventoryStatus='all',inventoryLevel='',inventoryOffset=0;
  const inventoryLabels={missing:'Не подготовлено',prepared:'Готово к установке',installed:'Установлено','update-available':'Доступно обновление',conflict:'ID занят личной версией'};
  const inventoryVisible=token=>token===inventorySerial && document.getElementById('dialog')?.open && document.getElementById('spell-inventory');
  async function openInventory(mode='spell'){
    const token=++inventorySerial;inventoryMode=mode;returnToInventory=null;referenceReturn=null;inventoryData=null;inventoryQuery='';inventoryStatus='all';inventoryLevel='';inventoryOffset=0;
    modal(`<div id="spell-inventory" data-close-on-route-change><h2>${mode==='creature'?'Перечень существ SRD':'Охват заклинаний SRD 5.1'}</h2><p>Загружаем перечень…</p></div>`);
    try{const response=await fetch(mode==='creature'?'/api/catalog/creature-inventory':'/api/catalog/spell-inventory',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error();const value=await response.json();if(!inventoryVisible(token))return;inventoryData=value;paintInventory();}
    catch{if(inventoryVisible(token))modal(`<div id="spell-inventory" data-close-on-route-change><h2>Перечень недоступен</h2><button id="${mode==='creature'?'catalog-creature-inventory':'catalog-inventory'}">Повторить</button></div>`);}
  }
  function paintInventory(focusResults=false){
    const creature=inventoryMode==='creature',expected=creature?inventoryData.entries.length:319;
    const levelEntries=inventoryData.entries.filter(e=>inventoryLevel===''||(creature?e.monsterType===inventoryLevel:e.level===Number(inventoryLevel)));
    const ready=levelEntries.filter(e=>e.status!=='missing').length,installed=levelEntries.filter(e=>e.status==='installed').length;
    const matches=levelEntries.filter(e=>(inventoryStatus==='all'||e.status===inventoryStatus)&&`${e.nameEn} ${e.nameRu||''}`.toLocaleLowerCase('ru').includes(inventoryQuery.toLocaleLowerCase('ru')));
    inventoryOffset=Math.min(inventoryOffset,Math.floor(Math.max(0,matches.length-1)/20)*20);
    modal(`<div id="spell-inventory" data-close-on-route-change><h2>${creature?'Перечень существ SRD':'Охват заклинаний SRD 5.1'}</h2><p>${creature?`Выбранные типы существ SRD 2014 — это не весь бестиарий. Подготовлено ${inventoryData.entries.filter(e=>e.status!=='missing').length} из ${expected}. Установленные версии учитываются отдельно.`:`319 названий из открытого SRD 2014. Подготовлено кратких изложений: ${inventoryData.entries.filter(e=>e.status!=='missing').length} из 319. Это охват открытого SRD, не всех книг D&D. Установка в твою базу учитывается отдельно.`}</p><form id="spell-inventory-search" class="personal-spell-search"><label>Название RU / EN<input name="q" type="search" maxlength="200" value="${escape(inventoryQuery)}"></label><label>${creature?'Тип существа':'Уровень'}<select name="level"><option value="">${creature?'Все выбранные типы':'Все уровни'}</option>${creature?['fey','plant','construct','undead','celestial','giant','aberration','fiend','dragon'].map(key=>`<option value="${key}" ${inventoryLevel===key?'selected':''}>${monsterTypes[key]}</option>`).join(''):Array.from({length:10},(_,n)=>`<option value="${n}" ${inventoryLevel===String(n)?'selected':''}>${n===0?'Заговор':n+' уровень'}</option>`).join('')}</select></label><label>Готовность<select name="status"><option value="all">Все</option>${Object.entries(inventoryLabels).map(([k,v])=>`<option value="${k}" ${inventoryStatus===k?'selected':''}>${v}</option>`).join('')}</select></label><button type="submit">Показать</button></form><p>${creature?'В выбранных типах':'В выбранном уровне'}: подготовлено ${ready} из ${levelEntries.length}, актуальных версий установлено ${installed}.</p><p id="inventory-result-count" tabindex="-1">Найдено: ${matches.length}</p><div class="map-pagination"><button id="inventory-prev" ${inventoryOffset===0?'disabled':''}>Назад</button><span>${matches.length?inventoryOffset+1:0}–${Math.min(inventoryOffset+20,matches.length)} из ${matches.length}</span><button id="inventory-next" ${inventoryOffset+20>=matches.length?'disabled':''}>Дальше</button></div><p id="inventory-open-message" role="status"></p><div class="inventory-index">${matches.slice(inventoryOffset,inventoryOffset+20).map(e=>`<article><h3>${escape(e.nameRu||e.nameEn)}</h3>${e.nameRu?`<p>${escape(e.nameEn)}</p>`:''}<p>${creature?escape(monsterTypes[e.monsterType]||e.monsterType):e.level===0?'Заговор':Number(e.level)+' уровень'} · ${inventoryLabels[e.status]}</p><a href="https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=${Number(e.page)}" target="_blank" rel="noopener noreferrer">Источник · стр. ${Number(e.page)}</a>${['installed','update-available'].includes(e.status)?`<button data-inventory-read="${escape(e.id)}">Открыть карточку <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button>`:''}</article>`).join('')||'<p>Совпадений нет.</p>'}</div></div>`);
    // A rendered search or page supersedes an unfinished card request.
    ++inventorySerial;
    if(focusResults){const result=document.getElementById('inventory-result-count');result?.focus({preventScroll:true});result?.scrollIntoView({block:'start',behavior:'instant'});}
  }
  async function readInventoryEntry(id){
    if(!inventoryVisible(inventorySerial)||!inventoryData.entries.some(e=>e.id===id&&['installed','update-available'].includes(e.status)))return;
    const token=++inventorySerial,region=document.getElementById('inventory-open-message');if(region)region.textContent='Открываем карточку…';
    const scrollTop=document.getElementById('dialog-content')?.scrollTop??0;
    try{const value=await getEntry(id);if(!inventoryVisible(token))return;trail=[];returnToInventory={id,scrollTop};showDetails(value.entry,value.related);}
    catch{if(inventoryVisible(token)&&region)region.textContent='Не удалось открыть карточку. Нажми её кнопку, чтобы повторить.';}
  }
  document.addEventListener('submit', event => {
    if(event.target.id==='spell-inventory-search'){event.preventDefault();const fields=new FormData(event.target);inventoryQuery=String(fields.get('q')).trim();inventoryStatus=String(fields.get('status'));inventoryLevel=String(fields.get('level')||'');inventoryOffset=0;if(inventoryData)paintInventory(true);return;}
    if (event.target.id !== 'catalog-search') return;
    event.preventDefault();
    clearTimeout(searchTimer);
    const data = new FormData(event.target);
    if(data.get('kind')==='monster'&&syncChallengeRange(data.get('challengeMin'),data.get('challengeMax'))){
      toast(challengeRangeError,undefined,{error:true});
      if(event.submitter?.type==='submit'){
        showDisclosure('filter',true);
        document.querySelector('#catalog-specific select[name="challengeMax"]')?.focus();
      }
      return;
    }
    const nextQuery = String(data.get('q')).trim();
    const nextKind = String(data.get('kind'));
    const retainResults = nextKind === kind && ownerKey === snapshot() && !homeMode;
    searchDraft = null;
    query = nextQuery;
    kind = nextKind;
    searchScope = data.get('scope') === 'text' ? 'text' : 'name';
    sort = String(data.get('sort') || '');
    detailFilter = filterKeys[kind] ? String(data.get(filterKeys[kind]) || '') : '';
    extraFilters = Object.fromEntries((extraKeys[kind] || []).map(key => [key, String(data.get(key) || '')]));
    offset = 0;
    let focusResults=null;
    if(event.submitter?.id==='catalog-filter-apply'){
      showDisclosure('filter',false);
      focusResults=document.getElementById('catalog-filter-toggle');
      focusResults?.focus({preventScroll:true});
    }
    load({retainResults,focusResults});
  });
  let searchTimer;
  function scheduleSearch(field){
    clearTimeout(searchTimer);
    if(!queryPending())return;
    const form=field.form, account=owner();
    searchTimer=setTimeout(()=>{
      if(form&&account===owner()&&document.getElementById('catalog-search')===form)form.requestSubmit();
    },200);
  }
  // A replay can remove the reader's opener before its replacement results arrive.
  const pendingResultFocus=new WeakMap(), displayedCatalog=new WeakMap();
  function rememberResults(region,message){
    if(!region)return;
    displayedCatalog.set(region,{owner:resultOwner,entries:result?.entries,offset,kind,query});
    syncResultStatus(region,message);
  }
  const pageRequests=new WeakMap();
  const pageControls=new Set(['catalog-result-heading','catalog-prev','catalog-next','catalog-prev-bottom','catalog-next-bottom']);
  function captureResultFocus(button,{fromDialog=false}={}){
    const index=button?.dataset?.catalogEntry;
    const pager=pageControls.has(button?.id)?button.id:null;
    const request=pager&&pageRequests.get(button);
    if(!pager&&index===undefined)return null;
    const displayed=displayedCatalog.get(document.getElementById('catalog-results'));
    if(!displayed||displayed.owner!==owner())return null;
    const entry=displayed.entries?.[Number(index)];
    if(!pager&&!entry?.id)return null;
    const account=owner(), id=entry?.id, category=entry?.kind;
    // Closing a reader returns to the title even if only the illustration was tapped.
    // A background refresh must respect the reader's own scroll position.
    const title=button.querySelector?.('strong')||button;
    const top=!fromDialog&&typeof visibleSectionTop==='function'&&workspaceControlVisible(title,{fully:true})
      ? visibleSectionTop(title) : null;
    return function resume(){
      const region=document.getElementById('catalog-results');
      const dialog=document.getElementById('dialog');
      if(!region||button.isConnected||account!==owner()||dialog?.open||queryPending())return;
      if(document.activeElement!==document.body&&!dialog?.contains?.(document.activeElement))return;
      if(status==='loading'){
        pendingResultFocus.set(region,resume);
        return;
      }
      if(status!=='ready'||resultOwner!==account)return;
      if(pager){
        // A deliberate page change has its own destination (the result count).
        if(displayed.kind!==kind||displayed.query!==query)return;
        if(displayed.offset!==offset){
          if(request?.offset===offset&&request.version===filterDisclosureVersion)focusResultHeading();
          return;
        }
        const control=document.getElementById(pager);
        if(!control||control.disabled||control.getAttribute?.('aria-disabled')==='true')return;
        control.focus({preventScroll:true});
        if(top!==null){
          restoreSectionTop(control,top);
          if(!workspaceControlVisible(control,{fully:true}))revealReadingFocus(control);
        }
        return;
      }
      const next=result.entries.findIndex(item=>item.id===id&&item.kind===category);
      if(next<0)return;
      const target=region.querySelector('[data-catalog-entry="'+next+'"]');
      if(!target||target.disabled||target.getAttribute('aria-disabled')==='true')return;
      target.focus({preventScroll:true});
      if(top!==null)restoreSectionTop(catalogTitle(target),top);
      if(fromDialog||top!==null)revealCatalogTitle(target);
    };
  }
  function captureSearchFocus(){
    return captureResultFocus(document.activeElement) ||
      SkazUI.captureSearchForm('catalog-search',{onQuery:scheduleSearch});
  }
  function rememberSearch(event){
    const field=event.target;
    if(field.form?.id!=='catalog-search'||!['q','scope','kind','sort',...filterFields].includes(field.name))return;
    checkSearchOwner();
    const wasPending=queryPending();
    searchDraft={...draftValues(),[field.name]:field.name==='scope'?(field.checked?'text':'name'):field.value};
    if(field.name==='q'){
      const pending=queryPending();
      if(pending!==wasPending)refreshResults();
      scheduleSearch(field);
    }
    if(['scope','sort'].includes(field.name)&&event.type==='change')field.form.requestSubmit?.();
    if(event.type==='change'&&['challengeMin','challengeMax'].includes(field.name)){
      syncChallengeRange(searchDraft.challengeMin,searchDraft.challengeMax);
    }
    if(field.name==='spellClass'&&event.type==='change'){
      if(!subclassChoices(field.value).some(([id])=>id===searchDraft.spellSubclass))searchDraft.spellSubclass='';
      syncFilterOptions();
    }
    if(field.name==='kind'){
      for(const key of filterFields)delete searchDraft[key];
      const region=document.getElementById('catalog-specific');if(region)region.innerHTML=filterControl(field.value);
    }
  }
  document.addEventListener('input',rememberSearch);
  document.addEventListener('change',rememberSearch);
  function showDisclosure(name,expanded){
    const toggle=document.getElementById('catalog-'+name+'-toggle');
    const panel=document.getElementById('catalog-'+name+'-panel');
    if(!toggle||!panel)return;
    const restoreFocus=!expanded&&panel.contains(document.activeElement);
    if(name==='filter'&&disclosures.filter!==expanded)filterDisclosureVersion++;
    disclosures[name]=expanded;
    toggle.setAttribute('aria-expanded',String(expanded));
    panel.hidden=!expanded;
    if(restoreFocus)toggle.focus();
    if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
  }
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.key!=='Escape')return;
    const control=event.target.closest?.('[data-catalog-disclosure], [data-catalog-panel]');
    const name=control?.dataset.catalogDisclosure||control?.dataset.catalogPanel;
    if(!Object.hasOwn(disclosures,name)||!disclosures[name])return;
    event.preventDefault();
    showDisclosure(name,false);
  });
  document.addEventListener('pointerdown',event=>{
    if(event.target.closest?.('#catalog-results[data-catalog-previous="true"] button[aria-disabled="true"]'))event.preventDefault();
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    if(button.id==='inventory-add-item'){openInventoryPicker();return;}
    const disclosure=button.dataset.catalogDisclosure;
    if(Object.hasOwn(disclosures,disclosure)){showDisclosure(disclosure,!disclosures[disclosure]);return;}
    if(['cards','list'].includes(button.dataset.catalogLayout)){cardLayout=button.dataset.catalogLayout;refreshResults();document.querySelectorAll('[data-catalog-layout]').forEach(control=>control.setAttribute('aria-pressed',String(control.dataset.catalogLayout===cardLayout)));return;}
    if(Object.hasOwn(button.dataset,'catalogKind')){
      const next=button.dataset.catalogKind;
      if(next&&!Object.hasOwn(names,next))return;
      const restoreFocus=document.activeElement===button;
      clearTimeout(searchTimer);
      kind=next;
      query=(searchDraft?.q??query).trim();
      searchScope=searchDraft?.scope??searchScope;
      sort=['name','name-desc'].includes(sort)?sort:'';
      detailFilter='';extraFilters={};searchDraft=null;offset=0;
      render();
      if(restoreFocus)document.querySelector('[data-catalog-kind="'+next+'"]')?.focus({preventScroll:true});
      load();
      return;
    }
    if (button.dataset.catalogBook!==undefined){
      if(status!=='ready'||queryPending()||ownerKey!==snapshot())return;
      const entry=result?.entries[Number(button.dataset.catalogBook)];
      if(bookLabels.has(button)){
        if(resultOwner===owner()&&entry?.kind==='spell'&&entry.id===button.dataset.catalogBookId)SkazStorage.reviewSpellSave?.(entry.id);
        return;
      }
      if(cardBookState!=='ready'||!SkazStorage.can('character'))return;
      const owned=cardBook?.get(entry?.id);
      if(entry?.kind==='spell'&&entry.id===button.dataset.catalogBookId&&!owned?.alwaysPrepared)editCatalogSpell(entry,owned);
      return;
    }
    if (button.hasAttribute('data-catalog-entry')) details(Number(button.dataset.catalogEntry));
    if(button.dataset.catalogRelated)openRelated(button.dataset.catalogRelated);
    if(button.dataset.catalogSection && detailVisible(detailSerial)){
      const id=button.dataset.catalogSection;
      if(['catalog-detail-title','catalog-body-title','catalog-material-title','catalog-links-title','catalog-source-title'].includes(id)){
        const target=document.getElementById(id);
        if(target){
          const content=document.getElementById('dialog-content');
          if(id==='catalog-detail-title'&&referenceReturn?.label){
            content.scrollTop=0;
            target.focus({preventScroll:true});
            return;
          }
          if(id==='catalog-source-title')target.parentElement.open=true;
          focusReaderTarget(target,content);
        }
      }
    }
    if(button.id==='catalog-material-load'){void loadMaterialDetails();return;}
    if(button.id==='catalog-related-retry'&&currentEntry)loadRelated(currentEntry,detailSerial);
    if(button.id==='catalog-detail-back'&&trail.length&&detailVisible(detailSerial)){
      const previous=trail.pop();showDetails(previous.entry,undefined,previous.relatedId);
    }
    if(button.id==='catalog-reference-back'&&referenceReturn){
      if(!returnFromReference())closeModal();
      return;
    }
    if(button.id==='catalog-artifact-clear'){
      if(kind!=='artifact'||status!=='artifact-filters-unavailable'||ownerKey!==snapshot()||queryPending())return;
      delete extraFilters.itemType;
      delete extraFilters.attunement;
      if(/^item-type(?:-desc)?$/.test(sort))sort='';
      if(searchDraft){
        delete searchDraft.itemType;
        delete searchDraft.attunement;
        if(/^item-type(?:-desc)?$/.test(searchDraft.sort))searchDraft.sort='';
      }
      offset=0;
      render();
      document.getElementById('catalog-results')?.focus({preventScroll:true});
      void load();
      return;
    }
    if (button.id === 'catalog-retry'||button.id==='catalog-publisher-retry') {
      if(button.id==='catalog-retry'&&status==='loading')return;
      if(button.id==='catalog-retry'&&homeMode&&status==='ready'){
        void load({retainResults:true,recoverBook:true});
        return;
      }
      document.getElementById('catalog-results')?.focus({preventScroll:true});
      if(button.id==='catalog-publisher-retry')publisherResponse=null;
      load({retainResults:button.id==='catalog-publisher-retry'||homeMode});
    }
    if (['catalog-prev','catalog-next','catalog-prev-bottom','catalog-next-bottom'].includes(button.id)) {
      if(status!=='ready'||queryPending()||!result)return;
      const next=button.id.startsWith('catalog-next');
      if((next&&offset+limit>=result.total)||(!next&&offset===0))return;
      offset=Math.max(0,offset+(next?limit:-limit));
      pageRequests.set(button,{offset,version:filterDisclosureVersion});
      button.focus({preventScroll:true});
      load({retainResults:true,focusResults:button});
    }
    if(button.id==='catalog-reset'){
      const restoreFocus=document.activeElement===button;
      clearTimeout(searchTimer);
      query='';searchScope='name';kind='';detailFilter='';sort='';extraFilters={};searchDraft=null;offset=0;
      render();
      if(restoreFocus)document.getElementById('catalog-reset')?.focus({preventScroll:true});
      load();
      return;
    }
    if(button.id==='catalog-inventory')openInventory();
    if(button.id==='catalog-creature-inventory')openInventory('creature');
    if(button.dataset.inventoryRead)readInventoryEntry(button.dataset.inventoryRead);
    if(button.id==='inventory-return'&&returnToInventory&&inventoryData){
      const {id,scrollTop}=returnToInventory;
      ++detailSerial;
      returnToInventory=null;
      paintInventory();
      const content=document.getElementById('dialog-content');
      const target=[...content.querySelectorAll('[data-inventory-read]')].find(link=>link.dataset.inventoryRead===id)
        ||document.getElementById('inventory-result-count');
      content.scrollTop=scrollTop;
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    }
    if(inventoryData && inventoryVisible(inventorySerial) && ['inventory-prev','inventory-next'].includes(button.id)){inventoryOffset=Math.max(0,inventoryOffset+(button.id==='inventory-next'?20:-20));paintInventory(true);}
    if(button.id==='catalog-bundled'||button.id==='catalog-install-empty')previewBundled();
    if(button.id==='bundled-done')closeModal();
    if (button.id === 'catalog-help') SkazCatalogImport.open();
  });
  function readSnapshot(entry,onBack,valid,label,{returnOnEscape=false,focusReturn=null,spellFactsLevel}={}){
    if(!entry||typeof onBack!=='function'||typeof valid!=='function'||!valid())return;
    trail=[];
    returnToInventory=null;
    referenceReturn={onBack,valid,label,returnOnEscape,focusReturn,spellFactsLevel};
    showDetails(entry);
  }
  return { spellClassName:id=>classLabels[id]||({fighter:'Воин',rogue:'Плут',monk:'Монах',barbarian:'Варвар'})[id]||'Класс', view, updateResources, updateSheetReaderStatus, rememberResults, captureResultFocus, captureSearchFocus, resumeQuery:scheduleSearch, reload: load, reviewedFeatText,openReference,readSnapshot,offerSetup,openBestiary };
})();
