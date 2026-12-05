const SkazMap = (() => {
  let contextKey = '';
  let key = '', serial = 0, status = 'idle', data = [], error = '', selected = null;
  let query = '', visited = 'all', offset = 0;
  const limit = 20;
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const busy = () => status === 'loading' || status === 'retrying';
  const failed = () => status === 'error' || status === 'retrying';
  function view() {
    const current = SkazStorage.snapshotKey();
    if (current !== key) { const nextContext = SkazStorage.contextKey(); if (contextKey !== nextContext) { selected = null; offset = 0; } contextKey = nextContext; key = current; status = 'idle'; data = []; ++serial; }
    if (status === 'idle') { status = 'loading'; if (!SkazStorage.resourceWriteInFlight?.()) queueMicrotask(load); }
    return `<section id="campaign-map" aria-label="Места кампании"><div class="map-toolbar"><div><h2>Места кампании</h2><p>Твоя схема известных мест. Масштаб и расстояния условные.</p></div></div><form id="map-search" class="map-search"><label>Найти место<input name="q" type="search" maxlength="200" value="${escape(query)}" placeholder="Название или заметка"></label><label>Посещение<select name="visited"><option value="all">Все места</option><option value="yes" ${visited === 'yes' ? 'selected' : ''}>Посещённые</option><option value="no" ${visited === 'no' ? 'selected' : ''}>Ещё не посещённые</option></select></label><button type="submit">Найти</button></form><div id="map-results" role="group" aria-label="Результаты карты" tabindex="-1" class="section-results" aria-live="polite" aria-busy="${busy()}">${results()}</div></section>`;
  }
  function filtered() { const q = query.toLocaleLowerCase('ru'); return data.filter(p => (visited === 'all' || p.visited === (visited === 'yes')) && (p.title + ' ' + p.description).toLocaleLowerCase('ru').includes(q)); }
  function results() {
    if (status === 'loading') return '<p class="empty">Открываем карту…</p>';
    if (failed()) return SkazUI.sectionLoadFailure('Карта недоступна',error,'map-retry',busy());
    const matches = filtered(), slice = matches.slice(offset,offset+limit);
    if (!slice.length) {
      if (data.length) return '<div class="panel"><h3>Места не найдены</h3><p>Измени название или фильтр посещения.</p></div>';
      const writable=SkazStorage.can?.('shared')??true;
      const first=SkazStorage.access?.()?.shared===false?'':`<button type="button" class="primary section-first-action" id="new-place-empty" data-section-focus-return="new-place" ${writable?'':'disabled'}>Добавить первое место</button>`;
      return `<div class="panel"><h3>Начни свою карту</h3><p>Добавь поселение, ориентир или опасное место и запиши, что о нём известно.</p>${first}</div>`;
    }
    const chosen = slice.find(p => p.id === selected);
    return `<div class="personal-map-layout"><div><div class="personal-map" aria-label="Схема мест"><span class="map-north">СЕВЕР <span class="ui-inline-icon" data-ui-icon="arrow-up"></span></span><div class="map-points">${slice.map((p,i) => `<button class="personal-map-point ${p.id === selected ? 'selected' : ''} ${p.visited ? 'visited' : ''}" style="left:${p.x}%;top:${p.y}%" data-map-select="${escape(p.id)}" aria-label="${escape(p.title)}${p.visited ? ', посещено' : ''}" aria-pressed="${p.id === selected}">${offset+i+1}</button>`).join('')}</div></div><p>На схеме показаны места текущей страницы. Номера соответствуют списку.</p></div><div class="map-place-details">${chosen ? `<article class="panel"><h3 id="selected-place-title" tabindex="-1">${escape(chosen.title)}</h3><span class="tag">${chosen.visited ? 'Посещено' : 'Ещё не посещено'}</span><p class="session-text">${escape(chosen.description || 'Заметок пока нет.')}</p>${chosen.importedFrom ? '<p>Перенесено из другой игры. Происхождение сохранено.</p>' : ''}<button data-map-edit="${escape(chosen.id)}">Изменить место</button></article>` : '<div class="panel"><h3>Что здесь известно?</h3><p>Выбери отметку на схеме или место в списке.</p></div>'}</div></div><div class="map-place-list">${slice.map((p,i) => `<button class="map-list-place ${p.id === selected ? 'selected' : ''}" data-map-select="${escape(p.id)}" aria-pressed="${p.id === selected}"><span class="map-list-number">${offset+i+1}</span><span><strong>${escape(p.title)}</strong><small>${p.visited ? 'Посещено' : 'Ещё не посещено'}</small></span><span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button>`).join('')}</div><div class="map-pagination"><button id="map-prev" ${offset === 0 ? 'disabled' : ''}>Назад</button><span>${offset+1}–${Math.min(offset+limit,matches.length)} из ${matches.length}</span><button id="map-next" ${offset+limit >= matches.length ? 'disabled' : ''}>Дальше</button></div>`;
  }
  function refresh() {
    if (key !== SkazStorage.snapshotKey()) return;
    const region = document.getElementById('map-results');
    if (!region) return;
    SkazUI.refreshSectionResults(region,{failure:failed()?error:null,busy:busy(),render:results,decorate:SkazStorage.decorate});
    if (typeof scheduleWorkspaceNotice === 'function') scheduleWorkspaceNotice();
  }
  function updateResources(screen, settled) {
    if (!screen?.querySelector('#campaign-map') || contextKey !== SkazStorage.contextKey()) return false;
    if (!settled) return true;
    if (SkazStorage.can('shared')) for (const button of screen.querySelectorAll('#new-place, #new-place-empty, [data-map-edit]')) {
      button.disabled = false; button.removeAttribute('aria-disabled'); button.removeAttribute('title');
    }
    const current = SkazStorage.snapshotKey();
    if (status === 'ready' && SkazStorage.resourceConflictInContext?.()) {
      key = current;
      return true;
    }
    if (current !== key || status !== 'ready') {
      key = current;
      void load(status === 'ready');
    }
    return true;
  }
  async function load(keepResults = false) {
    const requestId = ++serial, requestedKey = SkazStorage.snapshotKey();
    if (!keepResults) { status = failed() ? 'retrying' : 'loading'; refresh(); }
    try {
      const result = await SkazStorage.placesData();
      if (requestId !== serial || requestedKey !== SkazStorage.snapshotKey()) return;
      if (keepResults && JSON.stringify(data) === JSON.stringify(result.places)) return;
      data = result.places; status = 'ready'; offset = Math.min(offset, Math.floor(Math.max(0,filtered().length-1)/limit)*limit);
    } catch (e) { if (requestId !== serial || requestedKey !== SkazStorage.snapshotKey()) return; status = 'error'; error = e.message || 'Проверь соединение'; }
    refresh();
  }
  document.addEventListener('submit', event => {
    if (event.target.id !== 'map-search') return;
    event.preventDefault(); query = event.target.elements.q.value.trim(); visited = event.target.elements.visited.value; offset = 0; selected = null; refresh();
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('button'); if (!target) return;
    if (target.id === 'new-place') return SkazStorage.editPlace();
    if (target.id === 'new-place-empty') {
      if (key===SkazStorage.snapshotKey()&&status==='ready'&&!data.length&&(SkazStorage.can?.('shared')??true)) SkazStorage.editPlace();
      return;
    }
    if (target.id === 'map-retry') {
      if (key === SkazStorage.snapshotKey() && status === 'error') return load();
      return;
    }
    if (key !== SkazStorage.snapshotKey()) return;
    if (target.id === 'map-prev') { offset = Math.max(0,offset-limit); selected = null; refresh(); }
    if (target.id === 'map-next') { if (offset+limit < filtered().length) offset += limit; selected = null; refresh(); }
    if (target.dataset.mapSelect) { selected = target.dataset.mapSelect; refresh(); const title = document.getElementById('selected-place-title'); title?.focus({ preventScroll: true }); document.querySelector('.map-place-details')?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }
    if (target.dataset.mapEdit) { const place = data.find(p => p.id === target.dataset.mapEdit); if (place) SkazStorage.editPlace(place); }
  });
  return { view, updateResources };
})();
