const SkazEvents = (() => {
  const labels = { pending: 'Ждёт подтверждения', accepted: 'Записано', dismissed: 'Пропущено' };
  let key = '', context = '', serial = 0, status = 'idle', data = [], error = '', filter = 'pending', offset = 0;
  const limit = 10;
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function pendingCount() { return key === SkazStorage.snapshotKey() && status === 'ready' ? data.filter(p => p.status === 'pending').length : null; }
  const busy = () => status === 'loading' || status === 'retrying';
  const failed = () => status === 'error' || status === 'retrying';
  function pendingFocus() {
    const button=document.activeElement?.closest?.('#proposal-results [data-review-proposal]');
    if(!button||filter!=='pending'||context!==SkazStorage.contextKey()||!workspaceControlVisible(button))return null;
    const id=button.dataset.reviewProposal;
    const index=data.filter(item=>item.status===filter).findIndex(item=>item.id===id);
    return index<0?null:{id,index};
  }
  function returnToPending(region,focus,scrolled) {
    if(!region||region!==document.activeElement||!region.isConnected||filter!=='pending')return;
    const buttons=[...region.querySelectorAll('[data-review-proposal]')];
    const current=buttons.find(button=>button.dataset.reviewProposal===focus.id);
    const nearest=buttons[Math.max(0,Math.min(focus.index-offset,buttons.length-1))];
    const target=failed()?document.getElementById('proposals-retry'):
      [current,nearest,...buttons].find(button=>button&&!button.disabled)??document.getElementById('proposal-filter');
    if(!target)return;
    target.focus({preventScroll:true});
    if(!scrolled)revealReadingFocus(target);
  }
  function view() {
    const current = SkazStorage.snapshotKey();
    const focus=key!==current?pendingFocus():null;
    if (key !== current) { const nextContext = SkazStorage.contextKey(); if (context !== nextContext) { context = nextContext; offset = 0; filter = 'pending'; } key = current; ++serial; status = 'idle'; data = []; }
    if (status === 'idle') {
      status = 'loading';
      if (!SkazStorage.resourceWriteInFlight?.()) queueMicrotask(()=>load(false,focus));
    }
    return `<section class="session-events" aria-label="Предложения событий"><div class="map-toolbar"><div><h2>События на проверку</h2><p>Из ручного фрагмента разговора — в подтверждённую запись.</p></div></div><p class="notice">Пока это ручной ввод и проверка. Запись звука и автоматическое распознавание ещё не подключены.</p><label class="events-filter">Показать<select id="proposal-filter">${Object.entries(labels).map(([value,label])=>`<option value="${value}" ${filter===value?'selected':''}>${label}</option>`).join('')}</select></label><div id="proposal-results" role="group" aria-label="Результаты проверки событий" tabindex="-1" class="section-results" aria-live="polite" aria-busy="${busy()}">${results()}</div></section>`;
  }
  function results() {
    if(status==='loading') return '<p class="empty">Открываем события…</p>';
    if(failed()) return SkazUI.sectionLoadFailure('События недоступны',error,'proposals-retry',busy());
    const items = data.filter(p=>p.status===filter); offset = Math.min(offset, Math.max(0, Math.floor((items.length-1)/limit)*limit)); const slice = items.slice(offset,offset+limit);
    if(!slice.length) return `<div class="panel"><h3>${filter==='pending'?'Нет событий на проверку':'Здесь пока нет событий'}</h3><p>Предложения относятся к текущей сессии и выбранному персонажу.</p></div>`;
    return `<div class="personal-quest-grid">${slice.map(p=>`<article class="panel"><span class="tag">${labels[p.status]} · ${p.suggestion.kind==='journal'?'Сюжет':'Личное'}</span>${p.importedFrom?'<span class="tag">Перенесено из другой игры</span>':''}<h3>${escape((p.appliedEntry||p.suggestion).title)}</h3><p class="session-text">${escape((p.appliedEntry||p.suggestion).text)}</p><details><summary>Исходная фраза · ${Math.floor(p.source.offsetMs/60000)} мин.</summary><blockquote class="source session-text">${escape(p.source.text)}</blockquote><p>${escape(p.source.speaker||'Говорящий не указан')}</p></details>${p.status==='pending'?`<button class="primary" data-review-proposal="${escape(p.id)}" ${(SkazStorage.can?.(p.suggestion.kind==='journal'?'shared':'character')??true)?'':'disabled title="Решение доступно мастеру или владельцу"'}>Проверить и решить</button>`:''}</article>`).join('')}</div><div class="map-pagination"><button id="proposals-prev" ${offset===0?'disabled':''}>Назад</button><span>${offset+1}–${Math.min(offset+limit,items.length)} из ${items.length}</span><button id="proposals-next" ${offset+limit>=items.length?'disabled':''}>Дальше</button></div>`;
  }
  function refresh() {
    if(key!==SkazStorage.snapshotKey())return;
    const region=document.getElementById('proposal-results');
    if(region){
      SkazUI.refreshSectionResults(region,{failure:failed()?error:null,busy:busy(),render:results,decorate:SkazStorage.decorate});
      if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    }
    syncJournalBadge(pendingCount());
  }
  function syncJournalBadge(count) {
    const value=Number.isInteger(count)&&count>0?String(count):'';
    const badge=document.getElementById('pending-count');
    if(badge){
      badge.hidden=!value;
      badge.textContent=value;
    }
    const description=document.getElementById('journal-pending-description');
    if(description)description.textContent=value?'События на проверку: '+value:'';
  }
  function updateResources(screen, settled) {
    if (!screen?.querySelector('.session-events') || context !== SkazStorage.contextKey()) return false;
    key = SkazStorage.snapshotKey();
    for (const control of screen.querySelectorAll('[data-review-proposal]')) {
      const item = data.find(proposal => proposal.id === control.dataset.reviewProposal);
      if (!item) continue;
      control.disabled = !(SkazStorage.can?.(item.suggestion.kind === 'journal' ? 'shared' : 'character') ?? true);
      if (!control.disabled) control.removeAttribute('title');
    }
    if (settled && !(status === 'ready' && SkazStorage.resourceConflictInContext?.())) void load(status === 'ready');
    return true;
  }
  async function load(keepResults = false,focus = null) {
    const region=focus&&document.activeElement===document.body?document.getElementById('proposal-results'):null;
    region?.focus({preventScroll:true});
    const n=++serial, requestedKey=SkazStorage.snapshotKey();
    if (!keepResults) { status=failed()?'retrying':'loading';refresh(); }
    const loadingTop=region&&globalThis.scrollY;
    try {
      const result=await SkazStorage.proposalsData();
      if(n!==serial||requestedKey!==SkazStorage.snapshotKey())return;
      if(keepResults&&JSON.stringify(data)===JSON.stringify(result.proposals))return;
      data=result.proposals;status='ready';
    }
    catch(e){if(n!==serial||requestedKey!==SkazStorage.snapshotKey())return;error=e.message||'Проверь соединение';status='error';}
    const scrolled=region&&globalThis.scrollY!==loadingTop;
    refresh();
    returnToPending(region,focus,scrolled);
  }
  document.addEventListener('change',event=>{if(event.target.id==='proposal-filter'){filter=event.target.value;offset=0;refresh();}});
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;
    if(button.id==='new-proposal')return SkazStorage.newProposal();
    if(button.id==='proposals-retry'){
      if(key===SkazStorage.snapshotKey()&&status==='error')return load();
      return;
    }
    if(key!==SkazStorage.snapshotKey())return;
    if(button.id==='proposals-prev'||button.id==='proposals-next'){
      const next=button.id==='proposals-next';
      if(button.disabled||status!=='ready'||(next?offset+limit>=data.filter(p=>p.status===filter).length:offset===0))return;
      offset+=next?limit:-limit;
      refresh();
      SkazUI.focusPager(document.getElementById(button.id),document.getElementById(next?'proposals-prev':'proposals-next'));
      return;
    }
    if(button.dataset.reviewProposal){const item=data.find(p=>p.id===button.dataset.reviewProposal);if(item)SkazStorage.reviewProposal(item);}
  });
  return { view, pendingCount, syncJournalBadge, updateResources };
})();
