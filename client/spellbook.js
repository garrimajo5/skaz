const SkazSpellbook = (() => {
  let key='', contextKey='', serial=0, status='idle', data=[], error='', query='', scope='prepared', level='', ritual='', concentration='', offset=0;
  let learningMode=null, filtersOpen=false;
  const knownCaster=()=>learningMode==='known';
  const validLearning=mode=>['known','prepared','spellbook'].includes(mode)?mode:null;
  const scopes=()=>knownCaster()?[['known','Известно'],['all','Все']]:[['prepared','Подготовлено'],['all','Все'],['known','Изучено']];
  const limit=12;
  let draft={q:'',scope:'prepared',level:'',ritual:'',concentration:''};
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const flagControl=(name,label)=>`<label>${label}<select name="${name}"><option value="">Все</option><option value="true" ${draft[name]==='true'?'selected':''}>${name==='ritual'?'Есть':'Нужна'}</option><option value="false" ${draft[name]==='false'?'selected':''}>${name==='ritual'?'Нет':'Не нужна'}</option></select></label>`;
  const rangeText=r=>!r?'':r.type==='feet'?r.feet+' фт':({self:'На себя',touch:'Касание',sight:'В пределах видимости',unlimited:'Не ограничена',special:'Особая'}[r.type]||r.type);
  function view(){
    const current=SkazStorage.snapshotKey();
    if(current!==key){
      const next=SkazStorage.contextKey(),workspaceMode=SkazStorage.spellLearningMode?.();
      if(next!==contextKey){
        learningMode=validLearning(workspaceMode);
        offset=0;query='';scope=knownCaster()?'known':'prepared';level='';ritual='';concentration='';
        draft={q:'',scope,level:'',ritual:'',concentration:''};
        filtersOpen=false;
      }
      contextKey=next;key=current;data=[];status='idle';++serial;
    }
    if(status==='idle'){
      status='loading';
      if(!SkazStorage.resourceWriteInFlight?.()||SkazStorage.queuedSpellbook())queueMicrotask(load);
    }
    return `<section class="personal-book" aria-label="Личные заклинания"><div class="book-toolbar"><div class="book-scopes" aria-label="Отметки заклинаний">${scopes().map(([value,label])=>`<button data-book-scope="${value}" aria-pressed="${scope===value}">${label}</button>`).join('')}</div><details class="book-filters"${filtersOpen?' open':''}><summary>Поиск и фильтры</summary><p class="quest-help">${knownCaster()?'Известные заклинания добавляются вручную.':'Обычные отметки «Изучено» и «Подготовлено» задаются вручную; постоянную подготовку задаёт умение класса.'} Класс, доступные уровни, ячейки и эффекты проверяет игрок.</p><form id="personal-spell-search" class="personal-spell-search"><label>Название RU / EN<input name="q" type="search" maxlength="200" value="${escape(draft.q)}" placeholder="Например, Свет"></label><label>Отметка<select name="scope">${scopes().map(([value,label])=>`<option value="${value}" ${draft.scope===value?'selected':''}>${label}</option>`).join('')}</select></label><label>Уровень<select name="level"><option value="">Все уровни</option>${Array.from({length:10},(_,i)=>`<option value="${i}" ${draft.level===String(i)?'selected':''}>${i===0?'Заговор':i+' уровень'}</option>`).join('')}<option value="unknown" ${draft.level==='unknown'?'selected':''}>Не указан</option></select></label>${flagControl('ritual','Ритуал')}${flagControl('concentration','Концентрация')}<div class="personal-spell-actions"><button type="submit">Найти</button><button type="button" id="personal-spell-reset">Сбросить</button></div></form></details><a class="book-cast-link" href="#play">Перейти к сотворению</a></div><div id="spell-catalog-setup"></div><div id="personal-spell-results" role="region" aria-label="Результаты книги заклинаний" tabindex="-1" aria-live="polite" aria-busy="${status==='loading'}">${results()}</div></section>`;
  }
  function updateResources(settled=false){
    if(contextKey!==SkazStorage.contextKey())return false;
    if(status==='loading'){
      key=SkazStorage.snapshotKey();
      if(settled)void load();
      return true;
    }
    if(status!=='ready')return false;
    const next=SkazStorage.queuedSpellbook();
    if(!next||next.spellLearning!==learningMode||JSON.stringify(next.entries)!==JSON.stringify(data))return false;
    key=SkazStorage.snapshotKey();
    return true;
  }
  function filtered(){const q=query.toLocaleLowerCase('ru');return data.filter(item=>(scope==='all'||(knownCaster()?'known':item.status)===scope)&&(!level||(level==='unknown'?item.entry.spell?.level===undefined:item.entry.spell?.level===Number(level)))&&(!ritual||item.entry.spell?.ritual===(ritual==='true'))&&(!concentration||item.entry.spell?.concentration===(concentration==='true'))&&(item.entry.name.ru+' '+item.entry.name.en).toLocaleLowerCase('ru').includes(q)).sort((a,b)=>(a.entry.spell?.level??99)-(b.entry.spell?.level??99)||a.entry.name.ru.localeCompare(b.entry.name.ru,'ru'));}
  function results(){
    if(status==='loading')return '<p class="empty">Открываем книгу заклинаний…</p>';
    if(status==='error')return `<div class="panel"><h2>Книга пока недоступна</h2><p>${escape(error)}</p><button id="personal-spell-retry">Повторить</button></div>`;
    const matches=filtered();offset=Math.min(offset,Math.floor(Math.max(0,matches.length-1)/limit)*limit);
    if(!matches.length)return `<div class="panel"><h2>${data.length?'Заклинания не найдены':'Твоя книга пока пуста'}</h2><p>${data.length?'Измени название или выбранные фильтры.':'Открой справочник, выбери заклинание и добавь его в свой список.'}</p></div>`;
    return `<p class="catalog-count">Найдено: ${matches.length}</p><div class="catalog-grid">${matches.slice(offset,offset+limit).map((item,index,items)=>{const x=item.entry.spell;return `${index===0||x?.level!==items[index-1].entry.spell?.level?`<div class="book-circle"><h2>${x?(x.level===0?'Заговоры':x.level+' круг'):'Без уровня'}</h2></div>`:''}${SkazUI.entryRow({entry:item.entry,name:item.entry.name,metadata:x?`${x.concentration?"Конц. · ":""}${x.ritual?"Ритуал · ":""}${escape(x.castingTime)}${x.range?" · "+escape(rangeText(x.range)):""}`:"Характеристики не указаны",badge:item.alwaysPrepared?"Постоянно подготовлено":knownCaster()?"Известно":item.status==="prepared"?"Подготовлено":"Изучено",description:item.entry.text,extra:x?`<p>${escape(x.duration)}</p>`:"",className:"book-row",primary:{attribute:"data-personal-spell",value:item.catalogId},detailsClass:"book-description",actions:`<button data-personal-spell="${escape(item.catalogId)}">${!item.alwaysPrepared&&(SkazStorage.can?.("character")??true)?"Читать и изменить":"Читать"}</button>`})}`;}).join('')}</div><div class="map-pagination"><button id="personal-spell-prev" ${offset===0?'disabled':''}>Назад</button><span>${offset+1}–${Math.min(offset+limit,matches.length)} из ${matches.length}</span><button id="personal-spell-next" ${offset+limit>=matches.length?'disabled':''}>Дальше</button></div>`;
  }
  function refresh(){
    if(key!==SkazStorage.snapshotKey())return;
    for(const button of document.querySelectorAll?.('[data-book-scope]')||[]){
      button.setAttribute('aria-pressed',String(button.dataset.bookScope===scope));
    }
    const region=document.getElementById('personal-spell-results');
    if(!region)return;
    region.innerHTML=results();
    SkazStorage.decorate?.(region);
    region.setAttribute('aria-busy',String(status==='loading'));
    if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    if(status==='ready'&&typeof SkazCatalog!=='undefined')void SkazCatalog.offerSetup?.('spell-catalog-setup');
  }
  function refreshFilters(){
    const fields=document.getElementById('personal-spell-search')?.elements;
    if(fields)for(const [name,value] of Object.entries(draft)){
      const field=fields[name];
      if(field && field.value!==value)field.value=value;
    }
    refresh();
  }
  function focusResults() {
    document.getElementById('personal-spell-results')?.focus({preventScroll:true});
  }
  async function load(focusOnStart = false){
    const token = ++serial;
    const requestedKey = SkazStorage.snapshotKey();
    status = 'loading';
    refresh();
    if(focusOnStart) focusResults();
    try{
      const value = await SkazStorage.spellbookData();
      if(token !== serial || requestedKey !== SkazStorage.snapshotKey()) return;
      data = value.entries;
      const nextMode = validLearning(value.spellLearning);
      const changed = nextMode !== learningMode;
      learningMode = nextMode;
      if(knownCaster() && scope === 'prepared'){
        scope = 'known';
        draft.scope = 'known';
      }
      status = 'ready';
      if(changed){
        const resultsFocused = document.activeElement?.id === 'personal-spell-results';
        render();
        if(resultsFocused) focusResults();
      }
    }catch(e){
      if(token !== serial || requestedKey !== SkazStorage.snapshotKey()) return;
      status = 'error';
      error = e.message || 'Проверь соединение';
    }
    refresh();
  }
  function rememberSearch(event){const form=event.target.form;if(form?.id!=='personal-spell-search'||key!==SkazStorage.snapshotKey())return;draft={q:form.elements.q.value,scope:form.elements.scope.value,level:form.elements.level.value,ritual:form.elements.ritual?.value||'',concentration:form.elements.concentration?.value||''};}
  function captureFilters(root){
    if(contextKey!==SkazStorage.contextKey())return;
    const details=root.querySelector('.book-filters');
    if(details)filtersOpen=details.open;
  }
  document.addEventListener('input',rememberSearch);
  document.addEventListener('change',rememberSearch);
  document.addEventListener('submit',event=>{if(event.target.id!=='personal-spell-search')return;event.preventDefault();if(key!==SkazStorage.snapshotKey())return;query=event.target.elements.q.value.trim();scope=event.target.elements.scope.value;level=event.target.elements.level.value;ritual=event.target.elements.ritual?.value||'';concentration=event.target.elements.concentration?.value||'';draft={q:query,scope,level,ritual,concentration};offset=0;refresh();});
  document.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;if(b.id==='personal-spell-retry')return load(true);if(key!==SkazStorage.snapshotKey())return;
    if(b.id==='book-add-spell'){
      const owner=SkazStorage.contextKey();
      if(!(SkazStorage.can?.('character')??true))return;
      SkazPlay.findSpell(entry=>{
        const item=data.find(value=>value.catalogId===entry.id);
        SkazStorage.editSpell(entry,item?.status??null,()=>{
          if(SkazStorage.contextKey()===owner&&document.activeElement===document.body){
            document.getElementById('book-add-spell')?.focus({preventScroll:true});
          }
        });
      });
      return;
    }
    if(['prepared','known','all'].includes(b.dataset.bookScope)){scope=b.dataset.bookScope;draft.scope=scope;offset=0;refreshFilters();return;}
    if(b.id==='personal-spell-reset'){query='';scope=knownCaster()?'known':'prepared';level='';ritual='';concentration='';draft={q:'',scope,level:'',ritual:'',concentration:''};offset=0;refreshFilters();}
    if(b.id==='personal-spell-prev'){offset=Math.max(0,offset-limit);refresh();}
    if(b.id==='personal-spell-next'){if(offset+limit<filtered().length)offset+=limit;refresh();}
    if(b.dataset.personalSpell){
      const item = data.find(x => x.catalogId === b.dataset.personalSpell);
      if(!item) return;
      const openedContext = SkazStorage.contextKey();
      SkazStorage.editSpell(item.entry, item.status, () => {
        const results = document.getElementById('personal-spell-results');
        const active = document.activeElement;
        const returnToBook = results && (active === document.body || results.contains(active));
        render();
        if(returnToBook && openedContext === SkazStorage.contextKey()) focusResults();
      });
    }
  });
  return {view,updateResources,captureFilters};
})();
