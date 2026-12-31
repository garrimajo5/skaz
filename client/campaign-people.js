const SkazCampaign = (function(){
  const sections = {
    overview:{label:'Обзор',icon:'campaign'},
    people:{label:'Персонажи',icon:'people'},
    journal:{label:'Дневник',icon:'volumes'},
    actions:{label:'История действий',icon:'history'}
  };
  const labels = {person:'Персонаж',quest:'Задание',place:'Место',session:'Сессия'};
  const changes = {
    create:'Карточка создана',edit:'Карточка исправлена','add-knowledge':'Сведение добавлено',
    'edit-knowledge':'Сведение исправлено','confirm-knowledge':'Предположение подтверждено',
    'add-encounter':'Встреча добавлена','edit-encounter':'Встреча исправлена',
    'choose-latest':'Изменено последнее наблюдение','set-links':'Связи обновлены',
    'remove-link-snapshot':'Источник убран из связей',
  };
  const el=id=>document.getElementById(id);
  const api=()=>SkazStorage.campaignApi;
  const canWrite=()=>SkazStorage.can('shared');
  function editorAvailability(){
    if(canWrite())return 'ready';
    if(SkazStorage.access()?.shared===false)return 'read-only';
    if(SkazStorage.resourceConflictInContext?.())return 'conflict';
    if(SkazStorage.pendingCount?.()>0&&SkazStorage.canResource?.())return 'pending';
    return 'read-only';
  }
  const editorNotice={
    pending:'Дождись сохранения изменений.',
    conflict:'В меню СКАЗ выбери «Сверить очередь».'
  };
  /** @type {CampaignScreenState} */
  let view={section:'overview',query:'',selectedId:null,scope:null};
  let root=null, serial=0, version=null, editorState=null, result=null, failure='', loading=false;
  /** @type {{value:string,start:number,end:number,direction:'forward'|'backward'|'none',scrollLeft:number}|null} */
  let listDraft=null;
  /** @type {HTMLButtonElement|HTMLInputElement|null} */
  let searchNoticeOrigin=null;
  let listScroll=0, listTrigger=null, navigationFocus=null, subscriptions=null, editor=null;
  let history=null, historyWaiting=false;
  const button=(text,action,id='',extra='',icon='')=>
    `<button type="button" data-campaign-action="${action}" data-target="${esc(id)}" ${extra}>${icon?`<span aria-hidden="true" data-ui-icon="${icon}"></span>`:''}${esc(text)}</button>`;
  /** @param {keyof typeof sections} id */
  const sectionButton=id=>button(sections[id].label,'section',id,'',sections[id].icon);
  const editorButton=(text,action,id='',extra='')=>button(text,action,id,'data-campaign-editor '+extra);
  /** @param {HTMLElement} region @param {ReturnType<typeof editorAvailability>} state */
  function paintEditorAvailability(region,state){
    const disabled=String(state!=='ready');
    const notice=state==='pending'||state==='conflict'?editorNotice[state]:'';
    for(const control of region.querySelectorAll('[data-campaign-editor]')){
      if(control.getAttribute('aria-disabled')!==disabled)control.setAttribute('aria-disabled',disabled);
      if(notice&&control.title!==notice)control.title=notice;
      else if(!notice&&control.hasAttribute('title'))control.removeAttribute('title');
    }
  }
  const note=(text,kind='')=>`<p ${kind?'role="'+kind+'"':''}>${esc(text)}</p>`;
  const field=(label,name,value='',max=1200,required=false)=>{
    const common=`id="campaign-field-${name}" name="${name}" maxlength="${max}" ${required?'required':''}`;
    return `<label for="campaign-field-${name}">${label}</label>`+
      (max===120?`<input ${common} value="${esc(value)}">`:`<textarea ${common} rows="3">${esc(value)}</textarea>`);
  };
  const selector=(label,name,rows,selected='',unknown='Неизвестно')=>
    `<label for="campaign-field-${name}">${label}</label><select id="campaign-field-${name}" name="${name}">
      <option value="">${esc(unknown)}</option>${rows.map(row=>`<option value="${esc(row.id)}" ${row.id===selected?'selected':''}>${esc(row.title)}</option>`).join('')}
    </select>`;
  const knowledgeKind=`<div class="campaign-kind" role="radiogroup" aria-label="Вид сведения">
    <span aria-hidden="true">Вид сведения</span>
    <label><input id="campaign-field-kind" type="radio" name="kind" value="known" checked><span>Известно</span></label>
    <label><input type="radio" name="kind" value="assumption"><span>Предпо<wbr>ложение</span></label>
  </div>`;
  let noticeShift=0, noticeFrame=0, viewportResized=false;

  function moveNotice(message,slot=document.body){
    if(!message||message.parentElement===slot)return;
    const focus=message.contains(document.activeElement)?document.activeElement:null;
    slot.append(message);
    focus?.focus({preventScroll:true});
  }
  function toolbarFeedbackSlot(width,height,start,end){
    if(width>480||height>=500)return null;
    const toolbar=el('campaign-people-toolbar');
    const action=el('campaign-people-actions')?.getBoundingClientRect();
    if(!toolbar||!action?.width)return null;
    const bounds=toolbar.getBoundingClientRect();
    const availableWidth=action.left-bounds.left;
    if(bounds.top<start||bounds.bottom>end||availableWidth<152)return null;
    const slot=el('campaign-toolbar-feedback');
    if(slot)slot.style.inlineSize=(availableWidth-8)+'px';
    return slot;
  }
  function visibleContentBottom(viewportBottom){
    const pult=el('quick-state');
    if(!pult||getComputedStyle(pult).getPropertyValue('--pult-side').trim()==='1')return viewportBottom;
    return Math.min(viewportBottom,pult.getBoundingClientRect().top);
  }
  function isNarrowKeyboardViewport(viewport){
    return viewport?.scale===1&&viewport.width<=480&&window.innerHeight-viewport.height>48;
  }
  function revealSearchForKeyboard(search,viewport){
    const query=el('campaign-query');
    if(!query||!search||document.activeElement!==query||!isNarrowKeyboardViewport(viewport))return;
    const bottom=visibleContentBottom(viewport.offsetTop+viewport.height);
    const form=search.getBoundingClientRect();
    const gap=8;
    if(form.bottom>bottom-gap&&form.height+gap<=bottom-viewport.offsetTop){
      window.scrollBy({top:form.bottom-bottom+gap,behavior:'instant'});
    }
  }
  function positionMenuUndo(message,undo,slot){
    if(!undo)return;
    const button=undo.getBoundingClientRect(), panel=slot.parentElement.getBoundingClientRect();
    if(button.right<=panel.left||button.left>=panel.right||button.bottom<=panel.top||button.top>=panel.bottom)return;
    moveNotice(message);
    noticeShift=0;
    message.style.removeProperty('--campaign-notice-shift');
    if(positionWorkspaceNotice(true))return;
    moveNotice(message,slot);
    message.classList.add('workspace-notice-action-only');
  }
  function positionSearchError(viewport){
    const notice=el('campaign-notice');
    if(!notice?.hasAttribute('data-retained'))return;
    notice.style.removeProperty('transform');
    const active=document.activeElement;
    const obstacles=[el('session-menu-trigger'),el('toast'),notice.contains(active)?null:active]
      .filter(node=>node&&node!==document.body&&node!==el('campaign-content')&&node.getClientRects().length)
      .map(node=>node.getBoundingClientRect());
    const top=viewport?.offsetTop??0,left=viewport?.offsetLeft??0;
    const nav=document.querySelector('.bottomnav')?.getBoundingClientRect();
    const end=top+(viewport?.height??window.innerHeight);
    const bounds={top,left,right:left+(viewport?.width??window.innerWidth),
      bottom:Math.min(end,nav?.height?nav.top:end)};
    const place=()=>SkazUI.noticeClearance(notice.getBoundingClientRect(),bounds,obstacles,4);
    notice.removeAttribute('data-small');
    let offset=place();
    if(!offset){
      notice.setAttribute('data-small','');
      offset=place();
    }
    if(offset)notice.style.transform=`translate(${offset[0]}px,${offset[1]}px)`;
  }
  function positionNotice(){
    noticeFrame=0;
    const message=el('toast'), search=el('campaign-search'), viewport=window.visualViewport;
    if(viewportResized){
      viewportResized=false;
      revealSearchForKeyboard(search,viewport);
    }
    positionSearchError(viewport);
    if(message?.parentElement===el('dialog'))return;
    const pending=document.querySelector('.concentration-question');
    const ordinaryNotice=isTransientWorkspaceNotice(message)&&!pending;
    const relevant=search&&ordinaryNotice;
    const menuSlot=el('session-menu-notice');
    const menuUndo=ordinaryNotice&&el('session-menu')?.open&&message.dataset.position==='top'&&
      menuSlot&&message.querySelector('#undo');
    if(menuUndo&&message.parentElement===menuSlot)return;
    if(message)resetWorkspaceNoticeLayout(message);
    // The full-width phone query leaves no side slot. Keep Undo clear of the crest.
    const pendingUndo=pending&&isTransientWorkspaceNotice(message)&&message.querySelector('#undo');
    // Place incoming receipts clear of the return button and crest first.
    // The search and toolbar slots below remain available on crowded screens.
    const topNotice=ordinaryNotice&&!menuUndo&&message.dataset.position==='top';
    if(pendingUndo||topNotice){
      moveNotice(message);
      noticeShift=0;
      message.style.removeProperty('--campaign-notice-shift');
      if(positionWorkspaceNotice(true))return;
    }
    const viewportHeight=viewport?.height??window.innerHeight;
    const viewportWidth=viewport?.width??window.innerWidth;
    const viewportTop=viewport?.offsetTop??0;
    const viewportBottom=viewportTop+viewportHeight;
    const end=relevant?visibleContentBottom(viewportBottom):viewportBottom;
    const searchBounds=relevant&&search.getBoundingClientRect();
    const formVisible=searchBounds&&searchBounds.top>=viewportTop&&searchBounds.bottom<=end;
    const searchFeedback=el('campaign-search-feedback');
    const feedbackBounds=searchFeedback?.getBoundingClientRect();
    const viewportRight=(viewport?.offsetLeft??0)+viewportWidth;
    const shortLayout=searchBounds&&searchBounds.bottom<=end&&viewportHeight<=260&&feedbackBounds?.width>0&&
      feedbackBounds.right<=viewportRight&&getComputedStyle(searchFeedback).position==='relative'&&
      el('campaign-query')?.getBoundingClientRect().top>=viewportTop;
    const toolbarSlot=formVisible&&(viewport?.scale??1)===1
      ?toolbarFeedbackSlot(viewportWidth,viewportHeight,viewportTop,end):null;
    const inlineSlot=shortLayout?searchFeedback:
      toolbarSlot&&message.parentElement===toolbarSlot?toolbarSlot:null;
    const compact=Boolean(relevant&&viewportWidth<=360&&viewportHeight<500);
    moveNotice(message,inlineSlot||document.body);
    message?.classList.toggle('campaign-notice-compact',compact);
    let shift=0;
    if(shortLayout){
      const bounds=message.getBoundingClientRect();
      const top=bounds.top-noticeShift, bottom=bounds.bottom-noticeShift;
      const add=el('campaign-people-actions')?.getBoundingClientRect();
      const overlapsAdd=add?.width&&add.left<bounds.right&&add.right>bounds.left&&add.top<bottom&&add.bottom>viewportTop;
      const ceiling=overlapsAdd?Math.max(viewportTop,add.bottom+4):viewportTop;
      shift=Math.min(Math.max(0,ceiling-top),Math.max(0,end-bottom));
    }else if(relevant&&!inlineSlot){
      const form=search.getBoundingClientRect(), bounds=message.getBoundingClientRect();
      const top=bounds.top-noticeShift, bottom=bounds.bottom-noticeShift;
      const nearby=[form,...Array.from(document.querySelectorAll(
        '.shell > header, #main .play-heading, .campaign-sections, #campaign-people-actions'
      ),element=>element.getBoundingClientRect())].filter(rect=>
        rect.bottom>viewportTop && rect.top<end && rect.width>0 &&
        bounds.left<rect.right && bounds.right>rect.left);
      if(toolbarSlot&&isNarrowKeyboardViewport(viewport)&&bottom>viewportBottom){
        moveNotice(message,toolbarSlot);
      }else if(nearby.some(rect=>top<rect.bottom&&bottom>rect.top)){
        const placement=SkazUI.noticePlacement(top,bottom,viewportTop,end,nearby);
        if(placement===undefined&&toolbarSlot)moveNotice(message,toolbarSlot);
        else shift=placement??SkazUI.noticePlacement(top,bottom,viewportTop,end,[form])??0;
      }
    }
    if(shift!==noticeShift){
      noticeShift=shift;
      message?.style.setProperty('--campaign-notice-shift',shift+'px');
    }
    positionMenuUndo(message,menuUndo,menuSlot);
  }
  function scheduleNotice(){
    const message=el('toast');
    const relocated=message&&message.parentElement!==document.body;
    if(!noticeFrame&&(viewportResized||noticeShift||relocated||el('campaign-notice')?.hasAttribute('data-retained')||
      message?.classList.contains('campaign-notice-compact')||isTransientWorkspaceNotice(message))){
      noticeFrame=requestAnimationFrame(positionNotice);
    }
  }
  function visualViewportResized(){
    viewportResized=true;
    scheduleNotice();
  }
  function rootActive(){
    return root?.isConnected && api().scope()?.key===view.scope?.key;
  }
  function current(request){
    return rootActive() && request===serial;
  }
  function linkedRows(kind, refs){
    if(kind==='session')return refs.sessions;
    if(kind==='person')return refs.people;
    return kind==='quest'?refs.quests:refs.places;
  }
  function reference(kind,id,snapshot,refs,unknown){
    if(snapshot)return `<span>${esc(snapshot.text)} · Источник недоступен${snapshot.origin?' (из другой игры)':''}</span>`;
    if(!id)return `<span>${esc(unknown)}</span>`;
    const row=linkedRows(kind,refs).find(item=>item.id===id);
    return row?button(row.title,'reference',id,`data-link-kind="${kind}"`):'<span>Источник недоступен</span>';
  }
  function lastEncounterPreview(person,refs){
    const encounter=person.latestEncounter;
    if(!encounter)return note('Последняя встреча неизвестна');
    const place=person.latestPlaceTitle || (encounter.placeId||encounter.placeSnapshot
      ?referenceText('place',encounter.placeId,encounter.placeSnapshot,refs):'');
    const session=encounter.sessionId||encounter.sessionSnapshot
      ?referenceText('session',encounter.sessionId,encounter.sessionSnapshot,refs):'';
    const details=[place,encounter.text?.trim(),session].filter(Boolean);
    return `<div class="campaign-encounter-preview"><small>Последняя встреча</small>
      ${details.length?details.map(text=>note(text)).join(''):note('Место и сессия не указаны')}</div>`;
  }
  function matchingPeople(people, refs){
    return people.map(person=>`<article class="panel campaign-panel">
      <h3>${esc(person.name)}</h3>${person.description?`<p class="session-text">${esc(person.description)}</p>`:''}
      ${lastEncounterPreview(person,refs)}
      ${button('Открыть карточку','person-open',person.id,`class="campaign-entry" aria-label="Открыть карточку ${esc(person.name)}"`)}
    </article>`).join('');
  }
  function records(person,refs,showEditors){
    const sections=[['known','Известно'],['assumption','Предположения']];
    return sections.map(([kind,title])=>`<section class="panel campaign-panel">
      <h3>${title}</h3>
      ${person.knowledge.filter(item=>item.kind===kind).map(item=>`<div class="campaign-record">
        <p class="session-text">${esc(item.text)}</p>
        ${reference('session',item.sessionId,item.sessionSnapshot,refs,'Сессия неизвестна')}
        ${showEditors?`<div class="campaign-controls">${editorButton('Исправить сведение','edit-knowledge',item.id)}
          ${kind==='assumption'?editorButton('Подтвердить как факт','confirm-knowledge',item.id):''}</div>`:''}
      </div>`).join('')||note('Записей пока нет.')}
    </section>`).join('');
  }
  function encounterRow(encounter,refs){
    return `${encounter.text?`<p class="session-text">${esc(encounter.text)}</p>`:''}
      <div class="campaign-controls">
        ${reference('place',encounter.placeId,encounter.placeSnapshot,refs,'Место неизвестно')}
        ${reference('session',encounter.sessionId,encounter.sessionSnapshot,refs,'Сессия неизвестна')}
      </div>`;
  }
  function snapshotText(row){
    if(!row)return 'Карточки ещё нет';
    return [row.name,row.description,row.relation].filter(Boolean).join(' · ');
  }
  function referenceText(kind,id,snapshot,refs){
    if(snapshot)return 'Недоступный источник · '+snapshot.text;
    if(!id)return kind==='place'?'Место неизвестно':kind==='session'?'Сессия неизвестна':'Источник неизвестен';
    return linkedRows(kind,refs).find(row=>row.id===id)?.title??'Источник недоступен';
  }
  function describeRecord(row,kind,refs){
    if(!row)return kind==='knowledge'?'Сведения ещё нет':'Встреча не выбрана';
    const type=kind==='knowledge'?(row.kind==='known'?'Известно':'Предположение'):'Встреча';
    const parts=[type,row.text,referenceText('session',row.sessionId,row.sessionSnapshot,refs)];
    if(kind==='encounters')parts.push(referenceText('place',row.placeId,row.placeSnapshot,refs));
    return parts.filter(Boolean).join(' · ');
  }
  function describeLinks(links,refs){
    return links.map(link=>labels[link.kind]+': '+referenceText(link.kind,link.id,link.snapshot,refs)).join(' · ')||'Связей нет';
  }
  function recordedDifference(entry,side,refs){
    const row=entry[side], other=entry[side==='before'?'after':'before'];
    if(!row||!other)return snapshotText(row);
    for(const field of ['knowledge','encounters']){
      if(JSON.stringify(row[field])===JSON.stringify(other[field]))continue;
      const different=row[field].find(item=>!other[field].some(prev=>JSON.stringify(item)===JSON.stringify(prev)));
      return describeRecord(different,field,refs);
    }
    if(row.latestEncounterId!==other.latestEncounterId)return describeRecord(row.encounters.find(item=>item.id===row.latestEncounterId),'encounters',refs);
    if(JSON.stringify(row.links)!==JSON.stringify(other.links))return describeLinks(row.links,refs);
    return snapshotText(row);
  }
  function cardHistoryRecords(entries, refs){
    return entries.map(entry=>`<details class="campaign-record"><summary>${esc(changes[entry.operation]||'Карточка изменена')}
      <small class="campaign-change-meta"><span>№ ${esc(entry.position)}</span> <span>${esc(new Date(entry.createdAt).toLocaleString('ru-RU'))}</span></small></summary>
      <p>Было: ${esc(recordedDifference(entry,'before',refs))}</p><p>Стало: ${esc(recordedDifference(entry,'after',refs))}</p></details>`).join('');
  }
  function cardHistoryActions(){
    if(historyWaiting)return note('Загружаем историю…','status');
    if(!history)return button('Показать историю','person-history');
    if(history.failure)return `<p role="alert">${esc(history.failure)}</p>${button('Повторить','person-history',String(history.retryBeforePosition??''))}`;
    if(!history.changes.length)return note('История карточки пуста.','status');
    return history.nextBeforePosition?button('Показать более ранние записи','person-history',String(history.nextBeforePosition)):'';
  }
  function card(person,refs,showEditors){
    const latest=person.encounters.find(row=>row.id===person.latestEncounterId);
    return `<div class="campaign-toolbar"><h2 id="campaign-section-heading" tabindex="-1">${esc(person.name)}</h2>
        <div class="campaign-controls">${button('К списку персонажей','people-back')}${showEditors?editorButton('Изменить карточку','edit'):''}</div></div>
      ${person.description?`<p class="session-text">${esc(person.description)}</p>`:''}
      <p>${person.relation?'Отношения: '+esc(person.relation):'Отношение неизвестно'}</p>
      <div class="campaign-layout">${records(person,refs,showEditors)}</div>
      ${showEditors?editorButton('Добавить сведение','add-knowledge'):''}
      <section class="panel campaign-panel"><h3>Последняя встреча</h3>
        ${latest?encounterRow(latest,refs):note('Последняя встреча неизвестна.')}
        <div class="campaign-controls">${showEditors?editorButton('Добавить встречу','add-encounter'):''}
          ${showEditors&&latest?editorButton('Исправить встречу','edit-encounter',latest.id)+editorButton('Снять выбор последней встречи','choose-latest'):''}</div>
        ${person.encounters.filter(encounter=>encounter.id!==person.latestEncounterId).map(encounter=>`<div class="campaign-record">
          ${encounterRow(encounter,refs)}
          ${showEditors?`<div class="campaign-controls">${editorButton('Исправить встречу','edit-encounter',encounter.id)}
            ${encounter.id!==person.latestEncounterId?editorButton('Отметить последней','choose-latest',encounter.id):''}</div>`:''}
        </div>`).join('')}
      </section>
      <section class="panel campaign-panel"><h3>Связи</h3>
        ${person.links.map((link,index)=>`<div class="campaign-controls">
          <span>${labels[link.kind]}</span>${reference(link.kind,link.id,link.snapshot,refs,'Источник неизвестен')}
          ${showEditors&&link.snapshot?editorButton('Убрать снимок','remove-link-snapshot',String(index)):''}
        </div>`).join('')||note('Связей пока нет.')}
        ${showEditors?editorButton('Изменить связи','set-links'):''}
      </section>
      <section class="panel campaign-panel" aria-labelledby="campaign-card-history-title">
        <h3 id="campaign-card-history-title">История карточки</h3>
        <div id="campaign-card-history-entries"></div>
        <div id="campaign-card-history-actions" role="group" tabindex="-1" aria-labelledby="campaign-card-history-title"></div>
      </section>`;
  }
  function overview(data){
    const narrative=[...state.journal].reverse().find(entry=>['Событие сессии','Зацепка'].includes(entry.kind));
    const goals=SkazCampaignModel.currentGoals(data?.quests||[]);
    const lastArchive=data?.sessions.slice().reverse().find(row=>row.archived);
    const known=data?.people.filter(person=>person.latestEncounter).slice(0,3)||[];
    return `<h2 id="campaign-section-heading" tabindex="-1">Обзор</h2>
      <div class="campaign-layout campaign-overview">
        <div class="campaign-stack">
          <section class="panel campaign-panel"><h3>Где остановились</h3>
            <p>${esc(SkazStorage.sessionTitle())}</p>${narrative?`<p>${esc(narrative.title)}</p>`:note('В текущей сессии пока нет сюжетного итога.')}
            ${sectionButton('journal')}
          </section>
          <section class="panel campaign-panel"><h3>Следующие цели</h3>
            ${goals.map(goal=>`<div class="campaign-record">${button(goal.title,'reference',goal.id,'data-link-kind="quest"')}
              <p>${esc(goal.next??'Следующий шаг не указан')}</p></div>`).join('')||note('Нет активных заданий.')}
            <div class="campaign-controls"><button type="button" data-page="quests">Все задания</button><button type="button" data-page="map">Места</button></div>
          </section>
        </div>
        <div class="campaign-stack">
          <section class="panel campaign-panel"><h3>Прошлая сессия</h3>
            ${lastArchive?reference('session',lastArchive.id,null,data,'') : note('Архивных сессий пока нет.')}
          </section>
          <section class="panel campaign-panel"><h3>Известные встречи</h3>
            ${known.map(person=>button(person.name,'person-open',person.id)).join('')||note('Встреч пока нет.')}
            ${sectionButton('people')}
          </section>
        </div>
      </div>`;
  }
  function journalSection(data){
    return `<h2 id="campaign-section-heading" tabindex="-1">Дневник</h2>
      <section class="panel campaign-panel"><h3>Текущая сессия</h3>
        <p>${esc(SkazStorage.sessionTitle())}</p><button data-page="journal">Открыть текущий журнал</button></section>
      <section class="panel campaign-panel"><h3>Прошлые сессии</h3>
        ${data.sessions.filter(row=>row.archived).reverse().map(row=>reference('session',row.id,null,data,'')).join('')||note('Архивных сессий пока нет.')}
      </section>`;
  }
  function actionsSection(){
    return `<h2 id="campaign-section-heading" tabindex="-1">История действий</h2><section class="panel campaign-panel">
      <p>Действия текущей сессии и их результаты доступны в общей истории сохранений.</p>
      ${SkazStorage.historyAvailable()?button('Открыть историю действий','history-screen'):note('История сейчас недоступна.')}
    </section>`;
  }
  function peopleSection(){
    return `<div id="campaign-people-toolbar" class="campaign-toolbar">
        <h2 id="campaign-section-heading" tabindex="-1">Персонажи</h2>
        <div id="campaign-toolbar-feedback"></div>
        <div id="campaign-people-actions"></div>
      </div>
      <div class="campaign-search-tools">
        <form id="campaign-search" class="campaign-search">
          <label for="campaign-query"><span>Имя или сведения</span>
            <input id="campaign-query" name="q" type="search" maxlength="200" value="${esc(view.query)}"></label>
          <button type="submit" class="campaign-search-submit" id="campaign-search-submit"><span>Найти</span><span class="campaign-search-progress">Ищем…</span></button>
        </form>
        <div id="campaign-search-feedback"></div>
      </div>
      <div id="campaign-people-results" aria-live="polite"></div>`;
  }
  const renderedMarkup=new WeakMap();
  function paintMarkup(region,markup){
    if(renderedMarkup.get(region)===markup)return;
    region.innerHTML=markup;
    renderedMarkup.set(region,markup);
  }
  function drawCardHistory(added){
    const entries=el('campaign-card-history-entries'), actions=el('campaign-card-history-actions');
    if(!entries||!actions)return;
    if(added){
      const markup=cardHistoryRecords(added,result);
      entries.insertAdjacentHTML('beforeend',markup);
      renderedMarkup.set(entries,(renderedMarkup.get(entries)||'')+markup);
    }else paintMarkup(entries,cardHistoryRecords(history?.changes||[],result));
    paintMarkup(actions,cardHistoryActions());
    scheduleNotice();
  }
  function drawResults(mayAddPerson){
    const region=el('campaign-people-results');
    if(!region)return;
    region.setAttribute('aria-busy',String(loading));
    el('campaign-search-submit')?.toggleAttribute('data-searching',loading);
    if(loading&&result&&renderedMarkup.has(region))return;
    let markup='';
    if(result)markup=result.people.length?
      `<div class="campaign-layout">${matchingPeople(result.people,result)}</div>`:
      view.query?`<section class="panel campaign-panel"><h3>Персонажи не найдены</h3>${button('Очистить поиск','search-clear')}</section>`:
      `<section class="panel campaign-panel"><h3>В кампании пока нет известных персонажей</h3>
        ${mayAddPerson?note('Добавь имя или прозвище первого знакомого.'):note('Добавлять персонажей могут мастер и владелец.')}</section>`;
    else if(loading)markup=note('Ищем персонажей…','status');
    paintMarkup(region,markup);
  }
  function draw(){
    if(!rootActive())return;
    const region=el('campaign-content'), alert=el('campaign-notice');
    if(!region||!alert)return;
    paintRecovery();
    const retained=Boolean(failure&&view.section==='people'&&!view.selectedId&&result);
    alert.toggleAttribute('data-retained',retained);
    if(!retained){
      alert.style.removeProperty('transform');
      searchNoticeOrigin=null;
    }
    const dismiss=retained?button('','dismiss-search-error','','aria-label="Закрыть сообщение о поиске"','close'):'';
    const reason=retained?'Поиск не обновлён. Показаны прежние результаты.':failure;
    const retry=retained?`<button type="button" data-campaign-action="reload" aria-label="Повторить поиск"><span>Повторить</span><span aria-hidden="true" data-ui-icon="refresh"></span></button>`:button('Повторить','reload');
    const short=retained?'<span aria-hidden="true">Сбой поиска</span>':'';
    paintMarkup(alert,failure?`<div role="alert"><span>${esc(reason)}</span>${short}</div>${retry}${dismiss}`:'');
    for(const nav of root.querySelectorAll('[data-campaign-action="section"]')){
      if(nav.closest('.campaign-sections'))nav.setAttribute('aria-current',nav.dataset.target===view.section?'page':'false');
    }
    const editorMode=editorAvailability(),showEditors=editorMode!=='read-only';
    const peopleList=view.section==='people'&&!view.selectedId;
    const message=el('toast');
    if(!peopleList&&message&&region.contains(message))moveNotice(message);
    if(peopleList){
      if(!el('campaign-search'))paintMarkup(region,peopleSection());
      const actions=el('campaign-people-actions');
      if(Boolean(actions.firstElementChild)!==Boolean(showEditors)){
        actions.innerHTML=showEditors?editorButton('Добавить персонажа','create','', 'class="primary"'):'';
      }
      drawResults(showEditors);
    }else if(view.section==='actions')paintMarkup(region,actionsSection());
    else if(loading&&!result)paintMarkup(region,note('Загружаем кампанию…','status'));
    else if(view.section==='people'&&result?.person){
      paintMarkup(region,card(result.person,result,showEditors));
      drawCardHistory();
    }
    else if(view.section==='overview'&&result)paintMarkup(region,overview(result));
    else if(view.section==='journal'&&result)paintMarkup(region,journalSection(result));
    else paintMarkup(region,'');
    paintEditorAvailability(region,editorMode);
    scheduleNotice();
  }
  async function references(scope, query='', {includeQuests=false,includePlaces=false}={}){
    const [people,sessions,quests,places]=await Promise.all([
      api().list(scope,query),api().sessions(scope),
      includeQuests?api().quests(scope):{quests:[]},includePlaces?api().places(scope):{places:[]},
    ]);
    return {
      people:people.people.map(row=>({...row,title:row.name})),
      sessions:sessions.sessions.map((row,index)=>({...row,title:row.name||'Сессия '+(index+1)})),
      quests:quests.quests,
      places:places.places,
    };
  }
  async function load({holdResults=false,retry}={}){
    const scope=api().scope();
    if(!scope||!rootActive())return;
    const request=++serial;
    const panel=view.section, selected=view.selectedId, query=view.query;
    const focusAnchor=retry&&document.activeElement===retry?el('campaign-content'):null;
    const retrySearch=focusAnchor&&el('campaign-notice')?.hasAttribute('data-retained');
    const retryOrigin=retrySearch?searchNoticeOrigin:null;
    const retryRow=retryOrigin?.dataset.target;
    // The retry button disappears while loading. Only its own pending return may follow it.
    if(retry)navigationFocus=focusAnchor&&navigationFocus?.origin===retry&&navigationFocus.destination==='list'
      ?{origin:focusAnchor,destination:'list'}:null;
    const requestedFocus=navigationFocus;
    const last=holdResults?result:null;
    loading=true;failure='';result=last;historyWaiting=false;draw();
    if(focusAnchor&&document.activeElement===document.body)focusAnchor.focus({preventScroll:true});
    try{
      if(panel==='actions')result={};
      else if(panel==='journal'){
        const value=await api().sessions(scope);
        if(!current(request))return;
        result={sessions:value.sessions.map((row,index)=>({...row,title:row.name||'Сессия '+(index+1)}))};
      }else{
        const values=await Promise.all([references(scope,selected||panel==='overview'?'':query,
          {includeQuests:Boolean(selected)||panel==='overview',includePlaces:Boolean(selected)}),
          selected?api().person(scope,selected):null]);
        if(!current(request))return;
        result={...values[0],person:values[1]?.person};
      }
    }catch(error){
      if(!current(request))return;
      failure=[401,403,404].includes(error.status)?'Записи недоступны. Проверь доступ к кампании.':error.message;
      result=[401,403,404].includes(error.status)?null:last;
      if([401,403].includes(error.status)&&editor){
        editor=null;closeModal();
      }
    }
    if(!current(request))return;
    const focusUnchanged=requestedFocus&&navigationFocus===requestedFocus&&
      document.activeElement===requestedFocus.origin;
    if(navigationFocus===requestedFocus)navigationFocus=null;
    // Capture the current action at response time. The user may already be elsewhere.
    const listRefresh=panel==='people'&&!selected;
    const region=selected?el('campaign-content'):listRefresh?el('campaign-people-results'):null;
    const active=holdResults&&region?.contains(document.activeElement)?document.activeElement:null;
    const visible=active&&workspaceControlVisible(active);
    loading=false;draw();
    if(active&&!active.isConnected&&document.activeElement===document.body){
      const replacement=Array.from(region.querySelectorAll('[data-campaign-action]'))
        .find(item=>item.dataset.campaignAction===active.dataset.campaignAction&&
          item.dataset.target===active.dataset.target&&item.dataset.linkKind===active.dataset.linkKind&&!item.disabled);
      // The heading and row keyboard handlers reveal their targets even with preventScroll.
      const target=listRefresh&&!visible?el('campaign-content'):
        replacement||el(listRefresh?'campaign-query':'campaign-section-heading');
      target?.focus({preventScroll:true});
      if(visible&&target)revealReadingFocus(target);
    }
    if(failure&&(focusAnchor&&document.activeElement===focusAnchor||
      focusUnchanged&&requestedFocus.destination==='list')){
      const button=el('campaign-notice')?.querySelector('[data-campaign-action="reload"]');
      if(button){
        if(focusUnchanged)navigationFocus={origin:button,destination:'list'};
        button.focus({preventScroll:true});
        // focusin came from the loading container. Keep the original row across repeated failures.
        if(retryOrigin&&button.closest('[data-retained]'))searchNoticeOrigin=retryOrigin;
        revealReadingFocus(button);
      }
      return;
    }
    if(retrySearch&&document.activeElement===focusAnchor){
      const row=retryRow&&Array.from(region.querySelectorAll('[data-campaign-action="person-open"]'))
        .find(item=>item.dataset.target===retryRow);
      const target=row||el('campaign-query');
      target?.focus({preventScroll:true});
      if(target)revealReadingFocus(target);
      return;
    }
    if(!focusUnchanged||
      (document.activeElement!==requestedFocus.origin&&document.activeElement!==document.body))return;
    if(requestedFocus.destination==='list'){
      const opener=Array.from(root.querySelectorAll('[data-campaign-action="person-open"]'))
        .find(item=>item.dataset.target===listTrigger);
      window.scrollTo({top:listScroll,behavior:'instant'});
      const target=opener||el('campaign-query');
      target?.focus({preventScroll:true});
      if(target&&typeof revealReadingFocus==='function')revealReadingFocus(target);
    }else (el('campaign-section-heading')||el('campaign-title'))?.focus({preventScroll:true});
  }
  function sectionMarkup(){
    return `<nav class="campaign-sections" aria-label="Разделы кампании">
        ${Object.keys(sections).map(id=>sectionButton(/** @type {keyof typeof sections} */ (id))).join('')}
      </nav><p id="campaign-save-status" role="status" class="small" hidden></p>
      <div id="campaign-notice"></div><div id="campaign-pending" class="campaign-controls"></div><div id="campaign-content" class="campaign-stack" tabindex="-1"></div>
      <details class="campaign-transfer" ${api().needsTransferFile()?'open':''}><summary>Перенос кампании</summary>
        ${api().needsTransferFile()?'<p id="campaign-transfer-recover" role="status">Выбери тот же файл, чтобы повторить незавершённый импорт.</p>':''}
        <div class="campaign-controls">${button('Скачать пакет кампании','transfer-export')}
          ${SkazStorage.access()?.import===false?'':'<label class="file-label">Импортировать пакет<input id="campaign-transfer-file" type="file" accept=".json,application/json"></label>'}
        </div></details>`;
  }
  // Only the section survives a session refresh. Rebuild all data from the new scope.
  function refreshedSection(previous,next){
    const from=previous.scope?.context,to=next?.context;
    if(!from?.campaignId||!from.characterId||!from.sessionId||!to?.sessionId||
       from.campaignId!==to.campaignId||from.characterId!==to.characterId)return 'overview';
    return previous.section;
  }

  /**
   * @param {HTMLElement} main
   * @param {{section: string, focus: boolean, fromHistory?: boolean} | null} entry An explicit section requested by the outer navigation.
   * @param {string} [returnLabel] Label for the route that the heading returns to.
   * @param {boolean} [refresh] Explicit refresh of the current screen.
   */
  function mount(main, entry=null, returnLabel='Вернуться в игру', refresh=false){
    const scope=api().scope();
    const existing=main.querySelector('#campaign-screen');
    const section=entry&&Object.hasOwn(sections,entry.section)?entry.section:null;
    const replaceScreen=!existing||view.scope?.key!==scope?.key;
    const actor=SkazPlay.actorView();
    if(replaceScreen){
      moveNotice(el('toast'));
      const target=section||(refresh&&existing?refreshedSection(view,scope):'overview');
      // Compact navigation goes through Overview. Browser history restores only the section.
      if(existing||entry?.fromHistory||!scope||view.scope?.key!==scope.key||
         (target!=='people'&&target!=='overview'))listDraft=null;
      ++serial; view={section:target,query:listDraft?view.query:'',selectedId:null,scope}; version=null;editorState=null;
      history=null;historyWaiting=false;listTrigger=null;listScroll=0;navigationFocus=null;result=null;failure='';
      if(editor){editor=null;closeModal();}
      // Existing fragments are replaced only on entry or a context change.
      subscriptions?.abort();
      subscriptions=new AbortController();
      main.innerHTML=SkazPlayPresentation.prepare({
        actor,
        title:'Кампания',
        titleId:'campaign-title',
        returnLabel,
        content:`<section id="campaign-screen" class="campaign-screen">${sectionMarkup()}</section>`
      });
      root=el('campaign-screen');
      const options={signal:subscriptions.signal};
      main.querySelector('[data-campaign-action="return-game"]').addEventListener('click',click,options);
      root.addEventListener('click',click,options);
      // Tab also passes through the session menu and hero strip outside campaign-screen.
      document.addEventListener('focusin',event=>{
        const notice=el('campaign-notice');
        if(!notice?.hasAttribute('data-retained'))return;
        if(!notice.contains(event.target)){scheduleNotice();return;}
        if(notice.contains(event.relatedTarget))return;
        searchNoticeOrigin=el('campaign-content')?.contains(event.relatedTarget)?event.relatedTarget:null;
      },options);
      root.addEventListener('submit',search,options);
      root.addEventListener('change',changeFile,options);
      window.addEventListener('scroll',scheduleNotice,{...options,passive:true,capture:true});
      window.addEventListener('resize',scheduleNotice,options);
      window.visualViewport?.addEventListener('resize',visualViewportResized,options);
      window.visualViewport?.addEventListener('scroll',scheduleNotice,options);
    }else SkazPlayPresentation.refreshActor(main,actor);
    if(!scope){
      paintMarkup(el('campaign-content'),note('Подключись к игре, чтобы открыть кампанию.','status'));
      scheduleNotice();
      return;
    }
    if(section&&!replaceScreen&&(view.section!==section||view.selectedId!==null))navigate(section,null,false);
    else {
      const availability=editorAvailability();
      if(editorState!==availability){
        editorState=availability;draw();
      }
      if(replaceScreen)restoreListDraft();
      if(version!==scope.revision){
        version=scope.revision;
        void load({holdResults:Boolean(result)});
      }
    }
    if(section&&entry.focus)el('campaign-section-heading')?.focus({preventScroll:true});
    scheduleNotice();
  }
  function unmount({keepSearch=false}={}){
    ++serial;
    if(!keepSearch||!root||view.section!=='people'||!view.scope||view.scope.key!==api().scope()?.key)listDraft=null;
    else if(!view.selectedId)listDraft=SkazUI.captureQuery(el('campaign-query'));
    subscriptions?.abort();
    root=null;
    searchNoticeOrigin=null;
    navigationFocus=null;
    if(noticeFrame)cancelAnimationFrame(noticeFrame);
    noticeFrame=0;
    noticeShift=0;
    viewportResized=false;
    const message=el('toast');
    moveNotice(message);
    message?.classList.remove('campaign-notice-compact');
    message?.style.removeProperty('--campaign-notice-shift');
    if(message)resetWorkspaceNoticeLayout(message);
  }
  function selectView(section,person){
    if((view.section!==section||view.selectedId!==person)&&typeof routeVersion==='number')routeVersion++;
    view.section=section;view.selectedId=person;history=null;historyWaiting=false;
    if(typeof syncWorkspaceNavigation==='function')syncWorkspaceNavigation();
  }
  function restoreListDraft(){
    if(!listDraft||view.section!=='people'||view.selectedId)return;
    // Restore before the request. A late response must never replace new typing.
    SkazUI.restoreQuery(el('campaign-query'),listDraft);
    listDraft=null;
  }
  function navigate(section,person=null,focusDestination='heading'){
    if(!Object.hasOwn(sections,section))return;
    if(section!=='people')listDraft=null;
    else if(view.section==='people'&&!view.selectedId&&person){
      listDraft=SkazUI.captureQuery(el('campaign-query'));
    }
    selectView(section,person);result=null;failure='';
    draw();
    restoreListDraft();
    navigationFocus=focusDestination?{origin:document.activeElement,destination:focusDestination}:null;
    void load();
  }
  function search(event){
    if(event.target.id!=='campaign-search')return;
    event.preventDefault();
    navigationFocus=null;
    view.query=el('campaign-query').value.trim();
    void load({holdResults:Boolean(result)});
  }
  function openReference(kind,id,origin){
    const refs=result;
    if(!refs||!rootActive())return;
    const row=linkedRows(kind,refs).find(item=>item.id===id);
    if(!row)return;
    const opener=()=>{closeModal();if(origin.isConnected)origin.focus({preventScroll:true});};
    if(kind==='session'){void SkazArchive.open(id,opener,view.selectedId?'К персонажу':'К кампании',origin);return;}
    if(kind==='person'){navigate('people',id);return;}
    const path=kind==='quest'?'quests':'map';
    const section=kind==='quest'?'К заданиям':'К местам';
    modal(`<section data-fit-dialog-viewport><h2 id="campaign-reference-title">${esc(row.title)}</h2>${row.description?`<p class="session-text">${esc(row.description)}</p>`:''}
      ${kind==='quest'?`<ul>${row.steps.map(step=>`<li>${esc(step.title)} · ${step.done?'выполнен':'открыт'}</li>`).join('')}</ul>`:''}
      <div class="dialog-actions campaign-dialog-actions"><button id="campaign-reference-back">К кампании</button><button id="campaign-reference-page">${section}</button></div></section>`,{focusReturn:origin,revealFocusOnResize:'when-visible'});
    el('campaign-reference-back').onclick=opener;
    el('campaign-reference-page').onclick=()=>{closeModal();go(path,null,{focusDestination:'heading'});};
  }
  async function loadHistory(before){
    if(historyWaiting)return;
    const scope=api().scope(), request=serial, selected=view.selectedId;
    const stillSelected=()=>current(request)&&view.selectedId===selected;
    const actions=el('campaign-card-history-actions');
    const historyFocused=actions?.contains(document.activeElement);
    const previousCount=before?history.changes.length:0;
    historyWaiting=true;
    drawCardHistory();
    if(historyFocused)actions.focus({preventScroll:true});
    let added;
    try{
      const data=await api().history(scope,selected,before);
      if(!stillSelected())return;
      if(before)added=data.changes;
      history={...data,changes:before?[...history.changes,...added]:data.changes};
    }catch(error){
      if(!stillSelected())return;
      const retainEntries=before&&(error.status===undefined||error.status>=500||[408,429].includes(error.status));
      history=retainEntries?{...history,failure:error.message,retryBeforePosition:before}:{failure:error.message};
    }
    historyWaiting=false;
    const showResult=actions&&document.activeElement===actions&&workspaceControlVisible(actions);
    drawCardHistory(added);
    if(showResult&&document.activeElement===actions){
      const summary=el('campaign-card-history-entries')?.querySelectorAll('summary')[previousCount];
      const target=summary||actions.querySelector('button');
      target?.focus({preventScroll:true});
      if(target&&!target.matches(':focus-visible'))revealReadingFocus(target);
    }
  }
  function click(event){
    const target=event.target.closest('[data-campaign-action]');
    if(!target||!rootActive())return;
    const action=target.dataset.campaignAction, id=target.dataset.target;
    switch(action){
      case 'section': return navigate(id);
      case 'return-game': return returnFromCampaign();
      case 'reload': return load({holdResults:true,retry:target});
      case 'dismiss-search-error':{
        const origin=searchNoticeOrigin;
        searchNoticeOrigin=null;
        failure='';
        draw();
        const visible=origin?.isConnected&&!origin.disabled&&workspaceControlVisible(origin,{fully:true});
        (visible?origin:el('campaign-content'))?.focus({preventScroll:true});
        return;
      }
      case 'recover-person': return recoverPerson(target);
      case 'people-back': return navigate('people',null,'list');
      case 'person-open':
        listScroll=window.scrollY;listTrigger=id;
        return navigate('people',id);
      case 'search-clear':
        navigationFocus=null;
        view.query='';el('campaign-query').value='';el('campaign-query').focus();
        return load({holdResults:Boolean(result)});
      case 'history-screen': return api().historyScreen().catch(error=>toast(error.message));
      case 'person-history': return loadHistory(id?Number(id):undefined);
      case 'reference': return openReference(target.dataset.linkKind,id,target);
      case 'transfer-export':
        return api().savePackage(api().scope()).catch(error=>toast(error.message,undefined,{error:true}));
      default: {
        const availability=editorAvailability();
        if(availability==='ready')return openEditor(action,id,target);
        if(target.hasAttribute('data-campaign-editor')&&(availability==='pending'||availability==='conflict')){
          toast(editorNotice[availability],undefined,{error:availability==='conflict'});
        }
      }
    }
  }
  async function changeFile(event){
    if(event.target.id!=='campaign-transfer-file')return;
    const file=event.target.files?.[0], scope=api().scope();
    event.target.value='';
    if(!file||!scope)return;
    const opened=serial;
    if(file.size>SkazCampaignModel.maxTransferBytes)return toast('Пакет больше 8 МиБ.',undefined,{error:true});
    /** @type {unknown} */
    let value;
    try{
      value=JSON.parse(await file.text());
    }catch{
      if(current(opened))toast('Не удалось прочитать JSON. Выбери целый пакет кампании СКАЗ.',undefined,{error:true});
      return;
    }
    if(!current(opened))return;
    try{
      const review=SkazCampaignModel.transferPreview(value);
      if(!review)throw new Error('Нужен пакет картотеки кампании v1 для D&D 2014.');
      api().checkImport?.(value);
      modal(`<section data-fit-dialog-viewport><h2 id="campaign-transfer-title">Открыть пакет кампании</h2><p>${esc(review.name)} · ${esc(review.hero)}</p>
        <p>Карточек: ${review.people}. Архивных сессий: ${review.archives}.</p>
        <p>Будет создана отдельная кампания с выбранным героем, картотекой и связанными архивами.</p>
        <div class="dialog-actions campaign-dialog-actions"><button id="campaign-confirm-import" class="primary">Импорт в новую кампанию</button></div></section>`,{focusReturn:event.target,revealFocusOnResize:true});
      el('campaign-confirm-import').onclick=async event=>{
        if(!current(opened))return;
        const submit=event.currentTarget;
        submit.disabled=true;
        try{await api().importPackage(scope,value);el('campaign-transfer-recover')?.remove();}
        catch(error){toast(error.message,undefined,{error:true});}
        finally{if(submit.isConnected)submit.disabled=false;}
      };
    }catch(error){toast(error.message,undefined,{error:true});}
  }

  function paintRecovery(){
    const region=el('campaign-pending');
    if(!region)return;
    const recovery=api().pendingPerson(api().scope());
    region.innerHTML=recovery?button(recovery.conflicted?'Сверить черновик карточки':'Открыть запрос карточки','recover-person'):'';
  }
  async function recoverPerson(origin){
    const scope=api().scope(), recovery=api().pendingPerson(scope);
    if(!recovery)return;
    let request=serial;
    origin.disabled=true;
    const {command}=recovery;
    try{
      const [refs,payload]=await Promise.all([references(scope,'',{includeQuests:true,includePlaces:true}),
        command.operation==='create'?null:api().person(scope,command.personId)]);
      if(!current(request))return;
      request=++serial;
      selectView('people',payload?.person.id??null);
      result={...refs,person:payload?.person};failure='';loading=false;draw();
      const id=command.operation==='remove-link-snapshot'?String(command.data.index):command.data.id??'';
      openEditor(command.operation,id,origin,recovery);
    }catch(error){
      if(current(request))toast(error.message,undefined,{error:true});
    }finally{if(origin.isConnected)origin.disabled=false;}
  }
  function recoveredFields(command) {
    const data=command.data;
    if(command.operation==='create')return {...data.details,relation:data.details.relation??'',knowledge:data.knowledge?.text??'',kind:data.knowledge?.kind??'known'};
    if(command.operation==='edit')return {...data,relation:data.relation??''};
    if(command.operation.includes('knowledge')||command.operation.includes('encounter'))return {
      text:data.text??'',kind:data.kind??'',session:data.sessionId??'',place:data.placeId??'',
      latest:data.makeLatest===true,clearSession:data.clearSnapshots?.includes('session')===true,
      clearPlace:data.clearSnapshots?.includes('place')===true,
    };
    return data;
  }
  function editorSpec(action,id){
    const person=result?.person, refs=result;
    const itemId=crypto.randomUUID();
    if(action==='create'||action==='edit'){
      const base=action==='create'?null:person;
      if(action==='edit'&&!base)return null;
      return {
        kind:'campaign-details',title:base?'Изменить карточку':'Добавить персонажа',
        markup:field('Имя или прозвище','name',base?.name??'',120,true)+
          (!base?'<p id="campaign-name-hint" role="status" class="small" hidden></p>':'')+
          field('Краткое описание','description',base?.description??'')+
          field('Отношения','relation',base?.relation??'')+
          (!base?field('Первое сведение','knowledge')+
            knowledgeKind:''),
        target:base,entityId:base?.id??itemId,
        build(values){
          const details={name:values.name.trim(),description:values.description,relation:values.relation.trim()||null};
          if(!details.name)throw new Error('Введи имя или прозвище.');
          if(base)return {operation:'edit',data:details};
          const text=values.knowledge.trim();
          if(text&&!['known','assumption'].includes(values.kind))throw new Error('Выбери вид первого сведения.');
          return {operation:'create',data:{details,knowledge:text?{id:itemId,kind:values.kind,text,sessionId:null}:null}};
        },
      };
    }
    if(!person||!refs)return null;
    if(['add-knowledge','edit-knowledge','add-encounter','edit-encounter'].includes(action)){
      const isKnowledge=action.endsWith('knowledge'), editing=action.startsWith('edit');
      const row=(isKnowledge?person.knowledge:person.encounters).find(item=>item.id===id);
      if(editing&&!row)return null;
      const title=(editing?'Исправить ':'Добавить ')+(isKnowledge?'сведение':'встречу');
      const sessionDefault=editing?row.sessionId??'':isKnowledge?'':api().scope().context.sessionId;
      const caution=(snapshot,key)=>snapshot?`<p>${esc(snapshot.text)} · Источник недоступен</p>
        <label class="campaign-check"><input type="checkbox" name="${key}"><span>Убрать сохранённый источник</span></label>`:'';

      const markup=field(isKnowledge?'Что известно':'Уточнение встречи','text',row?.text||'',1200,isKnowledge)+
        (isKnowledge ? (editing ? `<p>${row.kind==='known'?'Известно':'Предположение'}</p>` :
          knowledgeKind) :
          selector('Место','place',refs.places,row?.placeId||'')+caution(row?.placeSnapshot,'clearPlace'))+
        selector('Сессия','session',refs.sessions,sessionDefault)+caution(row?.sessionSnapshot,'clearSession')+
        (!isKnowledge&&!editing?'<label class="campaign-check"><input type="checkbox" name="latest"><span>Выбрать последней известной встречей</span></label>':'');
      return {
        kind:isKnowledge?'campaign-knowledge':'campaign-encounter',title,markup,target:row||person,
        entityId:row?.id??person.id,personId:person.id,
        build(values){
          const data={id:row?.id??itemId,text:isKnowledge?values.text.trim():values.text,sessionId:values.session||null};
          if(isKnowledge&&!data.text)throw new Error('Введи сведение.');
          if(isKnowledge&&!editing){
            if(!['known','assumption'].includes(values.kind))throw new Error('Выбери вид сведения.');
            data.kind=values.kind;
          }
          if(!isKnowledge){
            data.placeId=values.place||null;
            if(!editing)data.makeLatest=values.latest===true;
          }
          const clear=[!data.sessionId&&values.clearSession?'session':null,!data.placeId&&values.clearPlace?'place':null].filter(Boolean);
          if(editing&&clear.length)data.clearSnapshots=clear;
          return {operation:action,data};
        },
      };
    }
    if(action==='set-links'){
      let links=person.links.filter(link=>link.id).map(({kind,id})=>({kind,id}));
      const kinds=Object.entries(labels).map(([id,title])=>({id,title}));
      const markup=`<div id="campaign-link-rows" class="campaign-stack"></div>
        ${selector('Тип связи','linkKind',kinds,'quest','Выбери тип')}
        <div id="campaign-target-choice"></div>
        <button type="button" id="campaign-add-link">Добавить связь</button>`;
      return {
        kind:'campaign-links',title:'Изменить связи',target:person,entityId:person.id,personId:person.id,markup,
        initialize(form){
          const selectedKind=()=>form.elements.linkKind.value;
          const drawTargets=()=>{
            const kind=selectedKind();
            const candidates=kind?linkedRows(kind,refs).filter(row=>kind!=='person'||row.id!==person.id):[];
            el('campaign-target-choice').innerHTML=selector('Запись «'+(labels[kind]||'—')+'»','linkTarget',candidates,'','Выбери запись');
          };
          const drawLinks=()=>{
            el('campaign-link-rows').innerHTML=links.map(({kind,id},index)=>{
              const title=linkedRows(kind,refs).find(row=>row.id===id)?.title??'Источник недоступен';
              return `<div class="campaign-controls"><span>${esc(labels[kind]+' · '+title)}</span>
                <button type="button" data-campaign-link-remove="${index}">Убрать</button></div>`;
            }).join('')||note('Рабочих связей пока нет.');
          };
          form.elements.linkKind.addEventListener('change',drawTargets);
          el('campaign-add-link').onclick=()=>{
            const kind=selectedKind(), id=form.elements.linkTarget.value;
            if(!kind||!id||links.some(row=>row.kind===kind&&row.id===id))return;
            if(links.length>=64)return setEditorMessage('Допустимо не более 64 связей.','alert');
            links.push({kind,id});drawLinks();editor?.draft?.save();
          };
          el('campaign-link-rows').onclick=event=>{
            const selected=event.target.closest('[data-campaign-link-remove]');
            if(!selected)return;
            links.splice(Number(selected.dataset.campaignLinkRemove),1);drawLinks();editor?.draft?.save();
          };
          drawTargets();drawLinks();
          return {
            read:()=>({links:[...links]}),
            restore:values=>{links=values.links;drawLinks();},
            valid:values=>Array.isArray(values?.links)&&values.links.length<=64&&values.links.every(
              row=>Object.hasOwn(labels,row.kind)&&typeof row.id==='string'&&row.id.length<=80),
          };
        },
        build:values=>({operation:action,data:{links:values.links}}),
      };
    }
    const confirmTitles={
      'confirm-knowledge':['Подтвердить как факт','Сведение перейдёт в раздел «Известно». Предыдущая запись останется в истории.'],
      'choose-latest':[id?'Выбрать последней встречей':'Снять выбор последней встречи',
        id?'Карточка будет показывать выбранную встречу первой.':'История встреч сохранится.'],
      'remove-link-snapshot':['Убрать снимок связи','Снимок останется в истории карточки.'],
    };
    if(!Object.hasOwn(confirmTitles,action))return null;
    const [title,description]=confirmTitles[action];
    return {
      kind:'campaign-choice',title,markup:note(description),personId:person.id,
      build:()=>({operation:action,data:action==='remove-link-snapshot'?{index:Number(id)}:{id:id||null}}),
    };
  }
  function validValues(values){
    return values&&Object.values(values).every(value=>typeof value==='boolean'||typeof value==='string'&&value.length<=1200);
  }
  function setEditorMessage(message,role){
    const node=el('campaign-editor-message');
    if(!node)return;
    node.setAttribute('role',role);
    node.textContent=message;
  }
  function showSaveStatus(message){
    const node=el('campaign-save-status');
    if(!node)return;
    node.hidden=false;node.textContent=message;
  }
  function refreshEditorControls(meta){
    meta.form.querySelector('fieldset').disabled=meta.busy||Boolean(meta.command);
    el('campaign-editor-submit').disabled=meta.busy||meta.conflicted||meta.blocked;
    el('campaign-editor-submit').textContent=meta.busy?'Сохраняем…':meta.command?'Повторить тот же запрос':'Сохранить';
    el('campaign-reconcile').hidden=!meta.conflicted;
    el('campaign-reconcile').disabled=meta.busy;
    meta.form.setAttribute('aria-busy',String(meta.busy));
  }
  function openEditor(action,id,origin,recovery=null){
    if(!rootActive()||!canWrite()&&!recovery)return;
    const spec=editorSpec(action,id),scope=api().scope();
    if(!spec||!scope)return;
    modal(`<h2 id="campaign-editor-title" tabindex="-1">${esc(spec.title)}</h2>
      <form id="${spec.kind}-form" class="campaign-form" data-fit-dialog-viewport>
        <p id="${spec.kind}-draft-status" class="small" role="status"></p>
        <fieldset>${spec.markup}</fieldset><p id="campaign-editor-message" role="status"></p>
        <div id="campaign-compare"></div>
        <div class="dialog-actions campaign-dialog-actions"><button id="campaign-editor-submit" class="primary" type="submit">Сохранить</button>
          <button id="campaign-reconcile" type="button" hidden>Сверить с сервером</button>
          <button id="campaign-editor-cancel" type="button">Отменить</button></div>
        <p class="campaign-save-note small" role="status"></p>
      </form>`,{revealFocusOnResize:true,focusReturn:origin});
    const form=el(spec.kind+'-form');
    const defaults={read:()=>SkazCampaignModel.fields(form),restore:values=>SkazCampaignModel.restore(form,values),valid:validValues};
    const adapter=spec.initialize?.(form)??defaults;
    const initial=JSON.stringify(adapter.read());
    const draft=spec.entityId?api().draft(spec.kind,spec.target,spec.entityId,adapter.read,adapter.restore,adapter.valid):null;
    if(recovery)adapter.restore(recoveredFields(recovery.command));
    editor={form,spec,scope,origin,draft,read:adapter.read,valid:adapter.valid,initial,busy:false,blocked:false,reconciled:false,
      conflicted:recovery?.conflicted??false,command:recovery?.command??null};
    if(recovery){
      refreshEditorControls(editor);
      setEditorMessage(recovery.conflicted?'Сверь черновик с сервером.':'Нет ответа. Можно повторить запрос.','status');
    }
    form.onsubmit=event=>{event.preventDefault();void submitEditor(editor);};
    el('campaign-editor-cancel').onclick=closeModal;
    el('campaign-reconcile').onclick=()=>void reconcileEditor(editor);
    if(action==='create')form.elements.name.addEventListener('change',()=>void suggestDuplicate(editor));
    (form.querySelector('input:not([type="checkbox"]), textarea, select')||el('campaign-editor-title'))?.focus({preventScroll:true});
  }
  async function suggestDuplicate(meta){
    if(!meta||!activeEditor(meta))return;
    const name=meta.form.elements.name.value.trim(), hint=el('campaign-name-hint');
    if(!hint)return;
    hint.hidden=true;
    if(!name)return;
    try{
      const {people}=await api().list(meta.scope,name);
      if(!activeEditor(meta)||meta.form.elements.name.value.trim()!==name)return;
      const similar=people.filter(row=>row.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));
      if(similar.length){
        hint.textContent='Такое имя уже есть в кампании. Сверь записи, если это один и тот же персонаж.';
        if(document.activeElement===meta.form.elements.name)hint.hidden=false;
        else SkazUI.updateFormHint(meta.form,()=>{hint.hidden=false;});
      }
    }catch{ /* Saving remains available if this optional check is unavailable. */ }
  }
  function activeEditor(meta){
    return editor===meta && meta.form.isConnected && rootActive() && api().scope()?.key===meta.scope.key;
  }
  /** @param {Element|null} previous @param {HTMLElement|null} target */
  function restoreEditorActionFocus(previous,target){
    const active=document.activeElement;
    if(!previous||!target||(active!==previous&&active!==document.body))return;
    target.focus();
    revealWorkspaceDialogControl({resized:true});
  }
  async function submitEditor(meta){
    if(!meta||!activeEditor(meta)||meta.busy||meta.conflicted||meta.blocked)return;
    let previous=null;
    try{
      if(!meta.command){
        const change=meta.spec.build(meta.read());
        const personId=meta.spec.personId??meta.draft?.entityId??meta.spec.entityId;
        meta.command=SkazCampaignModel.command(meta.scope,personId,change,crypto.randomUUID());
        meta.draft?.save();
      }
      const active=document.activeElement;
      previous=meta.form.contains(active)&&active!==el('campaign-editor-cancel')?active:null;
      meta.busy=true;refreshEditorControls(meta);
      setEditorMessage('Сохраняем карточку…','status');
      const saved=await api().save(meta.command,meta.scope,meta.draft?.key);
      if(!activeEditor(meta))return;
      const own=meta.command;
      if(saved.affectedContext?.campaignId!==meta.scope.context.campaignId){
        throw new Error('Сервер подтвердил другую кампанию. Проверь историю.');
      }
      editor=null;closeModal();
      showSaveStatus('Карточка сохранена.');
      if(own.operation==='create'){navigate('people',own.personId);return;}
      // Refresh the card after applying the shared workspace revision.
      history=null;
      await load({holdResults:true});
    }catch(error){
      if(editor!==meta||!meta.form.isConnected)return;
      if([401,403,404].includes(error.status)){
        editor=null;closeModal();result=null;
        render();
        toast('Доступ изменился. Черновик не отправлен.',undefined,{error:true,persistent:true});
        return;
      }
      if(!activeEditor(meta))return;
      if(error.status===409){
        meta.conflicted=true;
        setEditorMessage('Карточка или игра изменилась. Черновик сохранён. Сверь его с сервером.','alert');
      }else if([400,422].includes(error.status)){
        meta.command=null;
        setEditorMessage(error.message,'alert');
      }else {
        if(!meta.busy)meta.command=null;
        setEditorMessage(error.message,'alert');
      }
    }finally{
      if(activeEditor(meta)){
        meta.busy=false;
        refreshEditorControls(meta);
        restoreEditorActionFocus(previous,el(meta.conflicted?'campaign-reconcile':'campaign-editor-submit'));
      }
    }
  }
  async function reconcileEditor(meta){
    if(!meta||!activeEditor(meta)||!meta.conflicted||meta.busy)return;
    const reconcile=el('campaign-reconcile');
    const previous=document.activeElement===reconcile?reconcile:null;
    let target=reconcile;
    meta.busy=true;refreshEditorControls(meta);
    try{
      if(!meta.reconciled){
        await api().reconcile(meta.command.mutationId,meta.scope);
        meta.reconciled=true;
      }
      if(!activeEditor(meta))return;
      const scope=api().scope(), old=meta.command;
      const [payload,refs]=await Promise.all([old.operation==='create'?null:api().person(scope,old.personId),
        references(scope,'',{includeQuests:true,includePlaces:true})]);
      if(!activeEditor(meta))return;
      const ref=payload?.person, comparison=el('campaign-compare'), fields=[];
      if(ref){
        fields.push(snapshotText(ref));
        if(old.operation.includes('knowledge'))fields.push(describeRecord(ref.knowledge.find(row=>row.id===old.data.id),'knowledge',refs));
        if(old.operation.includes('encounter'))fields.push(describeRecord(ref.encounters.find(row=>row.id===old.data.id),'encounters',refs));
        if(old.operation==='choose-latest')fields.push(describeRecord(ref.encounters.find(row=>row.id===ref.latestEncounterId),'encounters',refs));
        if(old.operation==='set-links'||old.operation==='remove-link-snapshot')fields.push(describeLinks(ref.links,refs));
      }
      meta.blocked=old.operation==='remove-link-snapshot';
      comparison.innerHTML=`<section class="panel"><h3 id="campaign-compare-title" tabindex="-1">Актуальные данные сервера</h3>
        ${fields.length?fields.map(value=>note(value)).join(''):note('Игра обновилась. Черновик создания сохранён.')}
        <p>${meta.blocked?'Список мог изменить порядок. Закрой форму и выбери снимок заново.':'Сравни с полями формы. Чтобы применить свои значения к новой версии, нажми «Сохранить».'}</p></section>`;
      if(meta.draft&&meta.spec.entityId){
        const previous=meta.draft;
        const entityId=old.operation==='create'?old.personId:meta.spec.entityId;
        meta.draft=api().draft(meta.spec.kind,meta.spec.target,entityId,meta.read,()=>{},meta.valid);
        if(meta.draft.save()&&previous.key!==meta.draft.key)previous.discard();
      }
      meta.scope=scope;meta.command=null;meta.conflicted=false;meta.reconciled=false;
      setEditorMessage('Актуальная версия показана ниже. Поля черновика сохранены.','status');
      target=el('campaign-compare-title');
    }catch(error){
      if(activeEditor(meta))setEditorMessage(error.message,'alert');
    }finally{
      if(activeEditor(meta)){
        meta.busy=false;
        refreshEditorControls(meta);
        restoreEditorActionFocus(previous,target);
      }
    }
  }
  function allowClose({restoreFocus=true}={}){
    if(!editor)return true;
    const meta=editor;
    if(meta.busy)return false;
    const dirty=JSON.stringify(meta.read())!==meta.initial;
    const message=meta.command?'Закрыть форму? Запрос останется в меню сохранения.':
      'Закрыть форму? После обновления игры черновик может не открыться. Чтобы скопировать текст, нажми «Отмена».';
    if((dirty||meta.command)&&!window.confirm(message))return false;
    if(dirty)meta.draft?.save();
    editor=null;
    queueMicrotask(()=>{
      paintRecovery();
      if(restoreFocus)(meta.origin.isConnected?meta.origin:el('campaign-title'))?.focus({preventScroll:true});
    });
    return true;
  }

  return {mount,unmount,scheduleNotice,allowClose,currentSection:()=>rootActive()?view.section:null};
})();
