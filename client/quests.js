const SkazQuests = (() => {
  const labels = { active: 'В процессе', completed: 'Завершено', failed: 'Не выполнено' };
  let contextKey = '', focusStep = null, retryStep = null;
  let retryCards = null;
  // A write can advance the game revision before its quest list arrives.
  let listKey = null;
  const currentList = () => status === 'ready' && listKey === key && key === SkazStorage.snapshotKey();
  function markStaleCards() {
    const region = document.getElementById('personal-quest-results');
    if (!region?.querySelectorAll) return;
    const stale = !currentList();
    for (const control of region.querySelectorAll('[data-personal-edit], [data-personal-step], #create-personal-quest-empty')) {
      if (stale && !control.hasAttribute('aria-disabled')) {
        control.dataset.awaitingQuest = '';
        control.setAttribute('aria-disabled','true');
      } else if (!stale && control.dataset.awaitingQuest !== undefined) {
        delete control.dataset.awaitingQuest;
        control.removeAttribute('aria-disabled');
      }
    }
  }
  let key = '', serial = 0, status = 'idle', data = [], error = '', query = '', filter = 'all', offset = 0;
  const limit = 12;
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const busy = () => status === 'loading' || status === 'retrying';
  const failed = () => status === 'error' || status === 'retrying';
  function view() {
    const current = SkazStorage.snapshotKey();
    retryStep = retryCards = null;
    if (key !== current) { const nextContext = SkazStorage.contextKey(); if (contextKey !== nextContext) { offset = 0; focusStep = null; query = ''; filter = 'all'; } contextKey = nextContext; key = current; ++serial; status = 'idle'; data = []; }
    if (status === 'idle') { status = 'loading'; if (!SkazStorage.resourceWriteInFlight?.()) queueMicrotask(load); }
    return `<section aria-label="Задания кампании"><div class="map-toolbar"><div><h2>Задания кампании</h2><p>Зацепки, обещания и личные цели.</p></div></div><form id="personal-quest-search" class="map-search"><label>Найти задание<input name="q" type="search" maxlength="200" value="${escape(query)}" placeholder="Название, заметка или этап"></label><label>Статус<select name="status"><option value="all">Все задания</option>${Object.entries(labels).map(([value,label]) => `<option value="${value}" ${value === filter ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button type="submit">Найти</button></form><div id="personal-quest-results" role="group" aria-label="Результаты заданий" tabindex="-1" class="section-results" aria-live="polite" aria-busy="${busy()}">${results()}</div><p class="quest-help">${(SkazStorage.can?.('shared')??true)?'Отмечай этапы прямо здесь. Статус задания и награды меняются отдельно.':'Общие задания и отметки этапов меняет мастер или владелец.'}</p></section>`;
  }
  function filtered() {
    const q = query.toLocaleLowerCase('ru');
    return data.filter(item => (filter === 'all' || item.status === filter) && [item.title,item.description,...item.steps.map(s => s.title)].join(' ').toLocaleLowerCase('ru').includes(q));
  }
  function stepRow(quest,step) {
    return `<label class="quest-check"><input type="checkbox" data-personal-step="${escape(step.id)}" data-personal-quest="${escape(quest.id)}" ${step.done ? 'checked' : ''} ${(SkazStorage.can?.('shared')??SkazStorage.editable()) ? '' : 'disabled'}><span>${escape(step.title)}</span></label>`;
  }
  function stepCount(quest) {
    return quest.steps.filter(step => step.done).length+'/'+quest.steps.length+' этапов';
  }
  function description(text) {
    if(!text)return '';
    if(text.length<=300)return '<p class="session-text">'+escape(text)+'</p>';
    return '<p class="session-text">'+escape(text.slice(0,240))+'…</p><details class="quest-description-full"><summary>Полное описание</summary><p class="session-text">'+escape(text)+'</p></details>';
  }
  function results() {
    if (status === 'loading') return '<p class="empty">Открываем задания…</p>';
    if (failed()) return SkazUI.sectionLoadFailure('Задания недоступны',error,'quests-retry',busy());
    const matches = filtered(), slice = matches.slice(offset,offset+limit);
    if (!slice.length) {
      if (data.length) return '<div class="panel"><h3>Задания не найдены</h3><p>Попробуй другой запрос или статус.</p></div>';
      const writable=SkazStorage.can?.('shared')??true;
      const first=SkazStorage.access?.()?.shared===false?'':`<button type="button" class="primary section-first-action" id="create-personal-quest-empty" data-section-focus-return="create-personal-quest" ${writable?'':'disabled'}>Создать первое задание</button>`;
      return `<div class="panel"><h3>Первая нить приключения</h3><p>Добавь обещание, зацепку или личную цель. Здесь будут только твои записи.</p>${first}</div>`;
    }
    return `<div class="personal-quest-grid">${slice.map(q => `<article class="panel personal-quest-card"><div class="quest-card-heading"><div class="quest-card-top"><span class="tag">${labels[q.status]}</span><span data-quest-count>${stepCount(q)}</span></div><h3>${escape(q.title)}</h3></div>${description(q.description)}<div class="personal-quest-steps">${q.steps.slice(0,3).map(step => stepRow(q,step)).join('')}${q.steps.length > 3 ? `<details><summary>Ещё ${q.steps.length-3} этапов</summary>${q.steps.slice(3).map(step => stepRow(q,step)).join('')}</details>` : ''}</div>${q.importedFrom ? '<p class="quest-origin">Перенесено из другой игры</p>' : ''}<button data-personal-edit="${escape(q.id)}">Изменить задание</button></article>`).join('')}</div><div class="map-pagination"><button id="quests-prev" ${offset === 0 ? 'disabled' : ''}>Назад</button><span>${offset+1}–${Math.min(offset+limit,matches.length)} из ${matches.length}</span><button id="quests-next" ${offset+limit >= matches.length ? 'disabled' : ''}>Дальше</button></div>`;
  }
  function captureCards(region) {
    if (!region?.querySelectorAll) return null;
    const opened = new Map();
    const active = region.ownerDocument.activeElement;
    let focus = active?.id === 'create-personal-quest-empty' ? {first:true} : null;
    for (const edit of region.querySelectorAll('[data-personal-edit]')) {
      const card = edit.closest('.personal-quest-card');
      const id = edit.dataset.personalEdit;
      const description = card.querySelector('.quest-description-full');
      const steps = card.querySelector('.personal-quest-steps details');
      opened.set(id, {description:description?.open, steps:steps?.open});
      if (card.contains(active)) {
        const summary = active.matches('summary') && active.parentElement;
        focus = {id, step:active.dataset.personalStep, description:summary === description, steps:summary === steps};
      }
    }
    return {opened, focus};
  }
  function restoreCards(region, previous, restoreFocus) {
    if (!previous) return;
    const {opened, focus} = previous;
    let target;
    for (const edit of region.querySelectorAll('[data-personal-edit]')) {
      const id = edit.dataset.personalEdit, state = opened.get(id);
      if (!state) continue;
      const card = edit.closest('.personal-quest-card');
      const description = card.querySelector('.quest-description-full');
      const steps = card.querySelector('.personal-quest-steps details');
      if (state.description && description) description.open = true;
      if (state.steps && steps) steps.open = true;
      if (id !== focus?.id) continue;
      if (focus.description) target = description?.querySelector('summary');
      if (focus.steps) target = steps?.querySelector('summary');
      if (focus.step) {
        target = Array.from(card.querySelectorAll('[data-personal-step]')).find(el => el.dataset.personalStep === focus.step);
        if (target && steps?.contains(target)) steps.open = true;
      }
      if (!target || target.disabled) target = edit.disabled ? null : edit;
    }
    if (!focus || !restoreFocus) return;
    if (focus.first) target = document.getElementById('create-personal-quest');
    // A filtered-out card can leave a whole previous page above the viewport.
    // Focus a readable destination without adding a Tab stop to every card.
    if (!target || target.disabled) {
      target = region.querySelector('.personal-quest-card h3');
      if (target) target.tabIndex = -1;
    }
    const control = target || region;
    control.focus({preventScroll:true});
    revealReadingFocus(control);
  }
  function refresh({keepCards=false} = {}) {
    if (key !== SkazStorage.snapshotKey()) return;
    const region = document.getElementById('personal-quest-results');
    if (!region) return;
    retryStep = null;
    const retry = region.querySelector('.section-retry');
    const returning = retry && document.activeElement === retry;
    const previous = retry ? retryCards : keepCards ? captureCards(region) : null;
    SkazUI.refreshSectionResults(region,{failure:failed()?error:null,busy:busy(),render:results,decorate:SkazStorage.decorate});
    if (failed()) {
      // Retain only IDs and disclosure flags while the results are unavailable.
      retryCards = previous;
      if (!retry && previous?.focus && document.activeElement === document.body) {
        const button = region.querySelector('.section-retry');
        button?.focus({preventScroll:true});
        if (button) revealReadingFocus(button);
      }
    } else {
      retryCards = null;
      const restoreFocus = retry ? returning && document.activeElement === region : document.activeElement === document.body;
      restoreCards(region, previous, restoreFocus);
    }
    markStaleCards();
    if(typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
  }
  function updateResources(screen, settled) {
    if (!screen?.querySelector('#personal-quest-search') || contextKey !== SkazStorage.contextKey()) return false;
    key = SkazStorage.snapshotKey();
    const editable = SkazStorage.can?.('shared') ?? SkazStorage.editable();
    for (const control of screen.querySelectorAll('#create-personal-quest, #create-personal-quest-empty, [data-personal-edit], [data-personal-step]')) {
      control.disabled = !editable;
      if (editable) { control.removeAttribute('aria-disabled'); control.removeAttribute('title'); }
    }
    markStaleCards();
    if (settled && !(status === 'ready' && SkazStorage.resourceConflictInContext?.())) void load(status === 'ready');
    return true;
  }
  function applyConfirmedStep(quests) {
    const request = focusStep || retryStep;
    if (!request) return false;
    const {input,quest,step,done} = request;
    const count = input.closest('.personal-quest-card')?.querySelector('[data-quest-count]');
    if (!count || !input.isConnected) return false;
    // Keep the live card only if the server confirmed exactly this checkbox change.
    const index = data.findIndex(item => item.id === quest);
    if (index < 0 || !data[index].steps.some(row => row.id === step && row.done !== done)) return false;
    const expected = data.slice();
    expected[index] = {...data[index], steps:data[index].steps.map(row => row.id === step ? {...row,done} : row)};
    if (JSON.stringify(expected) !== JSON.stringify(quests)) return false;
    data = quests;
    input.checked = done;
    count.textContent = stepCount(data[index]);
    return true;
  }
  async function load(keepResults = false) {
    const requestId = ++serial, requestedKey = SkazStorage.snapshotKey();
    const isCurrent = () => requestId === serial && requestedKey === SkazStorage.snapshotKey() &&
      focusStep?.snapshot !== requestedKey;
    if (!keepResults) { status = failed() ? 'retrying' : 'loading'; refresh(); }
    try {
      const result = await SkazStorage.questsData();
      if (!isCurrent()) return;
      listKey = requestedKey;
      if (keepResults && (applyConfirmedStep(result.quests) || JSON.stringify(data) === JSON.stringify(result.quests))) {
        markStaleCards();
        (focusStep || retryStep)?.input.removeAttribute('aria-disabled');
        focusStep = retryStep = null;
        return;
      }
      data = result.quests; status = 'ready'; offset = Math.min(offset, Math.floor(Math.max(0,filtered().length-1)/limit)*limit);
    } catch (e) { if (!isCurrent()) return; status = 'error'; error = e.message || 'Проверь соединение'; }
    const focused = focusStep && document.activeElement === focusStep.input ? focusStep : null;
    focusStep = retryStep = null;
    refresh({keepCards:keepResults});
    if (focused && document.activeElement === document.body) {
      const input = document.querySelector(`[data-personal-quest="${focused.quest}"][data-personal-step="${focused.step}"]`);
      const details = input?.closest('details');
      if (details) details.open = true;
      input?.focus({ preventScroll: true });
    }
  }
  document.addEventListener('submit', event => {
    if (event.target.id !== 'personal-quest-search') return;
    retryCards = null;
    event.preventDefault(); query = event.target.elements.q.value.trim(); filter = event.target.elements.status.value; offset = 0; refresh();
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('button'); if (!target) return;
    if (target.id === 'create-personal-quest') return SkazStorage.editQuest();
    if (target.id === 'create-personal-quest-empty') {
      if (currentList()&&!data.length&&(SkazStorage.can?.('shared')??true)) SkazStorage.editQuest();
      return;
    }
    if (target.id === 'quests-retry') {
      if (key === SkazStorage.snapshotKey() && status === 'error') return load();
      return;
    }
    if (key !== SkazStorage.snapshotKey()) return;
    if (target.id === 'quests-prev' || target.id === 'quests-next') {
      const next = target.id === 'quests-next';
      if (target.disabled || status !== 'ready' || (next ? offset+limit >= filtered().length : offset === 0)) return;
      offset += next ? limit : -limit;
      refresh();
      SkazUI.focusPager(document.getElementById(target.id), document.getElementById(next ? 'quests-prev' : 'quests-next'));
      return;
    }
    if (target.dataset.personalEdit && currentList()) { const item = data.find(q => q.id === target.dataset.personalEdit); if (item) SkazStorage.editQuest(item); }
  });
  document.addEventListener('change', async event => {
    const input = event.target;
    if (!input.dataset.personalStep) return;
    const quest = data.find(q => q.id === input.dataset.personalQuest), step = quest?.steps.find(s => s.id === input.dataset.personalStep);
    if (!step) return;
    const done = input.checked;
    input.checked = step.done;
    if (!currentList() || focusStep || input.getAttribute('aria-disabled') === 'true') return;
    const request = { quest: quest.id, step: step.id, input, done, snapshot:key };
    retryStep = null;
    focusStep = request;
    input.setAttribute('aria-disabled','true');
    try { await SkazStorage.setQuestStep(quest, step.id, done, key); }
    catch (e) {
      if (focusStep === request) {
        // A lost response can be replayed from the sync menu. Keep the comparison
        // separate from active writes so a failed request never locks the form.
        retryStep = !e.status && input.isConnected ? request : null;
        focusStep = null;
      }
      if (SkazStorage.can?.('shared')) input.removeAttribute('aria-disabled');
      toast(e.message || 'Не удалось сохранить этап');
    }
  });
  return { view, updateResources };
})();
