const SkazSpellbook = (() => {
  let key='', contextKey='', serial=0, status='idle', data=[], error='', query='', scope='prepared', level='', ritual='', concentration='', offset=0;
  let learningMode=null, filtersOpen=false;
  const knownCaster=()=>learningMode==='known';
  const validLearning=mode=>['known','prepared','spellbook'].includes(mode)?mode:null;
  const scopes=()=>knownCaster()?[['known','Известно'],['all','Все']]:[['prepared','Подготовлено'],['all','Все'],['known','Изучено']];
  const limit=12;
  const loading=()=>status==='loading'||status==='retrying';
  const busy=()=>loading()||Boolean(status==='waiting-resource'&&SkazStorage.resourceWriteInFlight?.());
  const waitsForResources=()=>SkazStorage.resourceReadPending?.()&&!SkazStorage.queuedSpellbook();
  const retryLabel=()=>status==='retrying'?'Повторяем…':'Повторить';
  let draft={q:'',scope:'prepared',level:'',ritual:'',concentration:''};
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const flagControl=(name,label)=>`<label>${label}<select name="${name}"><option value="">Все</option><option value="true" ${draft[name]==='true'?'selected':''}>${name==='ritual'?'Есть':'Нужна'}</option><option value="false" ${draft[name]==='false'?'selected':''}>${name==='ritual'?'Нет':'Не нужна'}</option></select></label>`;
  const scopeButtons=()=>scopes().map(([value,label])=>`<button data-book-scope="${value}" aria-pressed="${scope===value}">${label}</button>`).join('');
  const scopeOptions=()=>scopes().map(([value,label])=>`<option value="${value}" ${draft.scope===value?'selected':''}>${label}</option>`).join('');
  const bookHelp=()=>(
    knownCaster()?'Известные заклинания добавляются вручную.':
      'Обычные отметки «Изучено» и «Подготовлено» задаются вручную; постоянную подготовку задаёт умение класса.'
  )+' Класс, доступные уровни, ячейки и эффекты проверяет игрок.';
  function view(){
    const current=SkazStorage.snapshotKey();
    if(current!==key){
      const next=SkazStorage.contextKey(),workspaceMode=SkazStorage.spellLearningMode?.();
      if(next!==contextKey){
        learningMode=validLearning(workspaceMode);
        offset=0;query='';scope=knownCaster()?'known':'prepared';level='';ritual='';concentration='';
        draft={q:'',scope,level:'',ritual:'',concentration:''};
        filtersOpen=false;queryCursor=null;
      }
      contextKey=next;key=current;data=[];status='idle';++serial;
    }
    if(status==='idle'){
      status=waitsForResources()?'waiting-resource':'loading';
      if(status==='loading')queueMicrotask(load);
    }
    return `<section class="personal-book" aria-label="Личные заклинания"><div class="book-toolbar"><div class="book-scopes" id="personal-spell-scopes" aria-label="Отметки заклинаний">${scopeButtons()}</div><details class="book-filters"${filtersOpen?' open':''}><summary>Поиск и фильтры</summary><p class="quest-help" id="personal-spell-mode-help">${bookHelp()}</p><form id="personal-spell-search" class="personal-spell-search"><label>Название RU / EN<input name="q" type="search" maxlength="200" value="${escape(draft.q)}" placeholder="Например, Свет"></label><label>Отметка<select name="scope">${scopeOptions()}</select></label><label>Уровень<select name="level"><option value="">Все уровни</option>${Array.from({length:10},(_,i)=>`<option value="${i}" ${draft.level===String(i)?'selected':''}>${i===0?'Заговор':i+' уровень'}</option>`).join('')}<option value="unknown" ${draft.level==='unknown'?'selected':''}>Не указан</option></select></label>${flagControl('ritual','Ритуал')}${flagControl('concentration','Концентрация')}<div class="personal-spell-actions"><button type="submit">Найти</button><button type="button" id="personal-spell-reset">Сбросить</button></div></form></details><a class="book-cast-link" href="#play">Перейти к сотворению</a></div><div id="spell-catalog-setup"></div><div id="personal-spell-results" role="region" aria-label="Результаты книги заклинаний" tabindex="-1" aria-live="polite" aria-busy="${busy()}">${results()}</div></section>`;
  }
  function updateResources(settled=false){
    if(contextKey!==SkazStorage.contextKey())return false;
    if(loading()||status==='waiting-resource'||(settled&&status==='error'&&SkazStorage.can('character'))){
      key=SkazStorage.snapshotKey();
      if(settled)void load(status==='error');
      return true;
    }
    if(status!=='ready')return false;
    const next=SkazStorage.queuedSpellbook({includeConflict:true});
    if(!next)return false;
    const changed=validLearning(next.spellLearning)!==learningMode||JSON.stringify(next.entries)!==JSON.stringify(data);
    if(changed&&!settled)return false;
    key=SkazStorage.snapshotKey();
    if(changed){
      const active=document.activeElement;
      const focusedCard=active?.closest?.('[data-personal-spell]');
      const focusedPage=['personal-spell-prev','personal-spell-next'].includes(active?.id)?active:null;
      const focused=focusedCard||focusedPage;
      const previous=data;
      acceptBook(next);
      refresh(previous);
      if(focused&&document.activeElement===document.body){
        const region=document.getElementById('personal-spell-results');
        const replacement=focusedPage?document.getElementById(focusedPage.id):
          [...region?.querySelectorAll?.('[data-personal-spell]')||[]]
            .find(button=>button.dataset.personalSpell===focusedCard.dataset.personalSpell);
        (replacement&&!replacement.disabled?replacement:region)?.focus({preventScroll:true});
      }
      return true;
    }
    const region=document.getElementById('personal-spell-results');
    for(const button of region?.querySelectorAll?.('[data-personal-spell]')||[]){
      const item=data.find(entry=>entry.catalogId===button.dataset.personalSpell);
      if(!item)continue;
      const name=spellCardName(item);
      if(button.getAttribute('aria-label')!==name)button.setAttribute('aria-label',name);
    }
    return true;
  }
  function filtered(){
    const q=query.toLocaleLowerCase('ru');
    const eligible=data.filter(({entry})=>{
      const spell=entry.spell;
      return (!level||(level==='unknown'?spell?.level===undefined:spell?.level===Number(level)))&&
        (!ritual||spell?.ritual===(ritual==='true'))&&
        (!concentration||spell?.concentration===(concentration==='true'))&&
        (entry.name.ru+' '+entry.name.en).toLocaleLowerCase('ru').includes(q);
    });
    const matches=eligible.filter(item=>scope==='all'||(knownCaster()?'known':item.status)===scope);
    matches.sort((a,b)=>(a.entry.spell?.level??99)-(b.entry.spell?.level??99)||a.entry.name.ru.localeCompare(b.entry.name.ru,'ru'));
    return {matches,eligibleCount:eligible.length};
  }
  function emptyBookResults(eligibleCount){
    let title='Заклинания не найдены',hint='Измени название или выбранные фильтры.';
    if(!data.length){
      title='Твоя книга пока пуста';
      hint='Открой справочник, выбери заклинание и добавь его в свой список.';
    }else if(eligibleCount&&!knownCaster()&&scope!=='all'){
      const [destination,other]=scopes().find(([value])=>value!=='all'&&value!==scope);
      title=query||level||ritual||concentration?'В этом разделе совпадений нет':
        scope==='prepared'?'Нет подготовленных заклинаний':'Все заклинания подготовлены';
      hint=`<button type="button" data-book-show="${destination}">Открыть «${other}» (${eligibleCount})</button>`;
    }
    return `<div class="panel"><h2 data-book-empty tabindex="-1">${title}</h2><p>${hint}</p></div>`;
  }
  function spellCardName(item){
    const editable=!item.alwaysPrepared&&SkazStorage.can('character');
    const name=SkazUI.spellControlName(item.entry,data.map(({entry})=>entry));
    return (editable?'Описание и отметка':'Описание')+': '+name;
  }
  function spellCard(item){
    const {entry}=item;
    const cardId=escape(item.catalogId);
    const spell=entry.spell;
    const mark=item.alwaysPrepared?'Постоянно подготовлено':knownCaster()?'Известно':item.status==='prepared'?'Подготовлено':'Изучено';
    const school=spell?SkazUI.spellSchools[spell.school]||'Школа не указана':'';
    const subtitle=[entry.name.en,school].filter(Boolean).join(' · ');
    // Three narrow columns fit roughly twelve characters each. Give longer conditions a full line.
    const longCastingTime=(spell?.castingTime?.length??0)>36;
    const facts=spell?[
      ['Время',spell.castingTime],['Дистанция',SkazUI.spellRange(spell.range)],['Длительность',spell.duration]
    ]:[];
    const tags=[spell?.components?.join(', '),spell?.concentration?'Концентрация':'',spell?.ritual?'Ритуал':''].filter(Boolean);
    const art=typeof SkazArt==='undefined'?'':SkazArt.markup(entry,'thumbnail');
    return `<article class="book-spell-card${spell?.level===0?' is-cantrip':''}">
      <button type="button" class="book-spell-open" data-personal-spell="${escape(item.catalogId)}"
        aria-label="${escape(spellCardName(item))}"
        aria-describedby="${subtitle?'book-card-subtitle-'+cardId+' ':''}book-card-mark-${cardId} book-card-facts-${cardId}${tags.length?' book-card-tags-'+cardId:''}">
        <span class="book-spell-main">
          ${art}
          <span class="book-spell-name"><strong>${escape(entry.name.ru)}</strong>
            ${subtitle?`<small id="book-card-subtitle-${cardId}">${escape(subtitle)}</small>`:''}
            <span class="book-spell-mark" id="book-card-mark-${cardId}">${mark}</span>
          </span>
        </span>
        ${facts.length?`<span class="book-spell-facts" ${longCastingTime?'data-long-casting ':''}id="book-card-facts-${cardId}">${facts.map(([label,value])=>`<span><small>${label}</small><span>${escape(value||'Не указано')}</span></span>`).join('')}</span>`:
          `<span class="book-spell-missing" id="book-card-facts-${cardId}">Характеристики не указаны</span>`}
        ${tags.length?`<span class="book-spell-tags" id="book-card-tags-${cardId}">${tags.map(tag=>`<span>${escape(tag)}</span>`).join('')}</span>`:''}
      </button>
    </article>`;
  }
  function spellGroups(items){
    const visible=new Map();
    items.forEach(item=>{
      const level=item.entry.spell?.level;
      const circle=Number.isInteger(level)?level:null;
      if(!visible.has(circle))visible.set(circle,[]);
      visible.get(circle).push(spellCard(item));
    });
    return [...visible].map(([circle,cards])=>{
      const title=circle===null?'Без уровня':circle===0?'Заговоры':circle+' круг';
      const key='book-circle-'+(circle??'unknown');
      return `<section class="book-circle" aria-labelledby="${key}">
        <h2 id="${key}">${circle===null?'':`<span aria-hidden="true" class="book-circle-badge">${circle}</span>`}${title}<small>${cards.length}</small></h2>
        <div class="book-spell-grid">${cards.join('')}</div>
      </section>`;
    }).join('');
  }
  function results(){
    if(status==='loading')return '<p class="empty">Открываем книгу заклинаний…</p>';
    if(status==='waiting-resource')return '<p class="empty" role="status">Книга появится после подтверждения или сверки очереди.</p>';
    if(status==='error'||status==='retrying')return `<div class="panel"><h2>Книга пока недоступна</h2><p id="personal-spell-load-error">${escape(error)}</p><button type="button" id="personal-spell-retry" aria-disabled="${loading()}">${retryLabel()}</button></div>`;
    const {matches,eligibleCount}=filtered();
    offset=Math.min(offset,Math.floor(Math.max(0,matches.length-1)/limit)*limit);
    if(!matches.length)return emptyBookResults(eligibleCount);
    const content=`<p class="catalog-count">Найдено: ${matches.length}</p>
      ${spellGroups(matches.slice(offset,offset+limit))}`;
    if(matches.length<=limit)return content;
    return content+`
      <div class="map-pagination"><button id="personal-spell-prev" ${offset===0?'disabled':''}>Назад</button>
       <span>${offset+1}–${Math.min(offset+limit,matches.length)} из ${matches.length}</span>
       <button id="personal-spell-next" ${offset+limit>=matches.length?'disabled':''}>Дальше</button></div>`;
  }
  function replaceBookResults(region,markup,previous){
    const current=previous&&region.querySelectorAll?.('[data-personal-spell]');
    if(!current?.length){region.innerHTML=markup;return;}
    const mounted=new Map([...current].map(button=>[button.dataset.personalSpell,button]));
    const before=new Map(previous.map(item=>[item.catalogId,item.entry]));
    const after=new Map(data.map(item=>[item.catalogId,item.entry]));
    const template=document.createElement('template');
    template.innerHTML=markup;
    for(const next of template.content.querySelectorAll('[data-personal-spell]')){
      const id=next.dataset.personalSpell;
      const button=mounted.get(id);
      if(!button||JSON.stringify(before.get(id))!==JSON.stringify(after.get(id)))continue;
      button.setAttribute('aria-label',next.getAttribute('aria-label'));
      const mark=button.querySelector('.book-spell-mark'),label=next.querySelector('.book-spell-mark').textContent;
      if(mark.textContent!==label)mark.textContent=label;
      next.closest('.book-spell-card').replaceWith(button.closest('.book-spell-card'));
    }
    region.replaceChildren(template.content);
  }
  function refresh(previous){
    if(key!==SkazStorage.snapshotKey())return;
    for(const button of document.querySelectorAll?.('[data-book-scope]')||[]){
      button.setAttribute('aria-pressed',String(button.dataset.bookScope===scope));
    }
    const region=document.getElementById('personal-spell-results');
    if(!region)return;
    const retry=region.querySelector?.('#personal-spell-retry');
    if(retry&&(status==='error'||status==='retrying')){
      retry.setAttribute('aria-disabled',String(loading()));
      retry.textContent=retryLabel();
      region.querySelector('#personal-spell-load-error').textContent=error;
    }else{
      replaceBookResults(region,results(),previous);
      SkazStorage.decorate?.(region);
    }
    region.setAttribute('aria-busy',String(busy()));
    if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    if(status==='ready'&&typeof SkazCatalog!=='undefined')void SkazCatalog.offerSetup?.('spell-catalog-setup');
  }
  function refreshLearningFields(){
    const buttons=document.getElementById('personal-spell-scopes');
    if(!buttons)return;
    const activeScope=document.activeElement?.dataset?.bookScope;
    buttons.innerHTML=scopeButtons();
    document.getElementById('personal-spell-mode-help').textContent=bookHelp();
    document.getElementById('personal-spell-search').elements.scope.innerHTML=scopeOptions();
    if(activeScope){
      const target=buttons.querySelector('[data-book-scope="'+activeScope+'"]')||buttons.querySelector('[aria-pressed="true"]');
      target?.focus({preventScroll:true});
    }
  }
  function refreshFilters(){
    const fields=document.getElementById('personal-spell-search')?.elements;
    if(fields)for(const [name,value] of Object.entries(draft)){
      const field=fields[name];
      if(field && field.value!==value)field.value=value;
    }
    refresh(data);
  }
  const resultCards=region=>Array.from(region?.querySelectorAll?.('[data-personal-spell]')||[]);
  function focusResults(catalogId,position=offset) {
    const region=document.getElementById('personal-spell-results');
    const cards=resultCards(region);
    // The filter may drop this spell and even its whole page after saving.
    const index=Math.max(0,Math.min(position-offset,cards.length-1));
    const target=cards.find(button=>button.dataset.personalSpell===catalogId)||cards[index];
    if(target){
      target.focus({preventScroll:true});
      revealCatalogTitle(target,{showCard:true});
      return;
    }
    const heading=region?.querySelector?.('[data-book-empty]');
    (heading||region)?.focus({preventScroll:true});
    if(heading)revealReadingFocus(heading);
  }
  function focusSearch(){
    if(status==='ready')return focusResults();
    const region=document.getElementById('personal-spell-results');
    if(!region)return;
    const target=region.querySelector?.('#personal-spell-retry')||region;
    target.focus({preventScroll:true});
    revealReadingFocus(target);
  }
  function acceptBook(value){
    const wasKnown=knownCaster();
    data=value.entries;
    learningMode=validLearning(value.spellLearning);
    if(knownCaster()){
      if(scope==='prepared')scope='known';
      if(draft.scope==='prepared')draft.scope='known';
    }
    if(wasKnown!==knownCaster())refreshLearningFields();
  }
  async function load(retry = false){
    const token = ++serial;
    const requestedKey = SkazStorage.snapshotKey();
    if(waitsForResources()){
      status='waiting-resource';
      refresh();
      return;
    }
    status = retry || status==='retrying' ? 'retrying' : 'loading';
    refresh();
    try{
      const value = await SkazStorage.spellbookData();
      if(token !== serial || requestedKey !== SkazStorage.snapshotKey()) return;
      status='ready';
      // A submitted search can be waiting on the first read. Leave newer typing alone.
      const readingResults=['personal-spell-retry','personal-spell-results'].includes(document.activeElement?.id);
      acceptBook(value);
      refresh();
      if(readingResults)focusResults();
    }catch(e){
      if(token !== serial || requestedKey !== SkazStorage.snapshotKey()) return;
      status = 'error';
      error = e.message || 'Проверь соединение';
      refresh();
      if(document.activeElement?.id==='personal-spell-results')focusSearch();
    }
  }
  function rememberSearch(event){const form=event.target.form;if(form?.id!=='personal-spell-search'||key!==SkazStorage.snapshotKey())return;draft={q:form.elements.q.value,scope:form.elements.scope.value,level:form.elements.level.value,ritual:form.elements.ritual?.value||'',concentration:form.elements.concentration?.value||''};}
  let queryCursor=null;
  function captureFilters(root){
    if(contextKey!==SkazStorage.contextKey())return;
    const details=root.querySelector('.book-filters');
    if(!details)return;
    filtersOpen=details.open;
    queryCursor=SkazUI.captureQuery(details.querySelector('input[name=q]'));
  }
  function restoreFilters(root){
    const input=root.querySelector('#personal-spell-search input[name=q]');
    if(contextKey===SkazStorage.contextKey()&&input&&queryCursor?.value===input.value){
      SkazUI.restoreQuery(input,queryCursor);
    }
    queryCursor=null;
  }
  document.addEventListener('input',rememberSearch);
  document.addEventListener('change',rememberSearch);
  document.addEventListener('submit',event=>{
    if(event.target.id!=='personal-spell-search')return;
    event.preventDefault();
    if(key!==SkazStorage.snapshotKey())return;
    const fields=event.target.elements;
    query=fields.q.value.trim();
    scope=fields.scope.value;
    level=fields.level.value;
    ritual=fields.ritual?.value||'';
    concentration=fields.concentration?.value||'';
    draft={q:query,scope,level,ritual,concentration};
    offset=0;
    refresh(data);
    focusSearch();
  });
  document.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;if(key!==SkazStorage.snapshotKey())return;
    if(b.id==='personal-spell-retry'){if(status==='error')return load(true);return;}
    if(b.id==='book-add-spell'){
      const owner=SkazStorage.contextKey();
      if(!(SkazStorage.can?.('character')??true))return;
      SkazPlay.findSpell((entry,returnToSearch)=>{
        const item=data.find(value=>value.catalogId===entry.id);
        SkazStorage.editSpell(entry,item?.status??null,()=>{
          if(SkazStorage.contextKey()===owner&&document.activeElement===document.body){
            document.getElementById('book-add-spell')?.focus({preventScroll:true});
          }
        },{returnToSearch});
      },b);
      return;
    }
    const nextScope=b.dataset.bookShow??b.dataset.bookScope;
    if(nextScope&&scopes().some(([value])=>value===nextScope)){
      scope=nextScope;
      draft.scope=scope;
      offset=0;
      refreshFilters();
      // The empty state disappears. Keep focus on the toolbar for regular tabs.
      if(b.dataset.bookShow)focusSearch();
      return;
    }
    if(b.id==='personal-spell-reset'){query='';scope=knownCaster()?'known':'prepared';level='';ritual='';concentration='';draft={q:'',scope,level:'',ritual:'',concentration:''};offset=0;refreshFilters();}
    if(b.id==='personal-spell-prev'||b.id==='personal-spell-next'){
      if(status!=='ready'||b.disabled)return;
      offset=Math.max(0,offset+(b.id==='personal-spell-next'?limit:-limit));
      refresh();
      const direction=document.getElementById(b.id);
      const opposite=document.getElementById(b.id==='personal-spell-next'?'personal-spell-prev':'personal-spell-next');
      if(!SkazUI.focusPager(direction,opposite))focusResults();
      return;
    }
    if(b.dataset.personalSpell){
      const item = data.find(x => x.catalogId === b.dataset.personalSpell);
      if(!item) return;
      if(SkazStorage.resourceReadPending?.()){
        if(!SkazStorage.queuedSpellbook({includeConflict:true}))return;
        const capturedContext=contextKey;
        const visible=()=>page==='spells'&&capturedContext===SkazStorage.contextKey()&&
          key===SkazStorage.snapshotKey()&&status==='ready'&&data.includes(item);
        SkazCatalog.readSnapshot(item.entry,closeModal,visible,'К книге');
        return;
      }
      const openedContext = SkazStorage.contextKey();
      const cards=resultCards(document.getElementById('personal-spell-results'));
      const position=offset+Math.max(0,cards.findIndex(card=>card.dataset.personalSpell===item.catalogId));
      SkazStorage.editSpell(item.entry, item.status, () => {
        const results = document.getElementById('personal-spell-results');
        if(page!=='spells'||openedContext!==SkazStorage.contextKey()||!results)return;
        focusResults(item.catalogId,position);
      });
    }
  });
  return {view,updateResources,captureFilters,restoreFilters};
})();
