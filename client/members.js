const SkazMembers=(()=>{
 const roles={player:'Игрок',gm:'Мастер',owner:'Владелец'};let serial=0,key='',data=null,pending=null,busy=false,stale=false,addDraft=null;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const region=()=>document.getElementById('members-panel');
 const visible=token=>token===serial&&document.getElementById('dialog')?.open&&region()&&key===SkazStorage.contextKey();
 const options=selected=>Object.entries(roles).map(([value,label])=>`<option value="${value}" ${selected===value?'selected':''}>${label}</option>`).join('');
 function show(content,{onCancel=null,retainView=false}={}){
  const panel=typeof content==='string'?`<div id="members-panel" data-fit-dialog-viewport>${content}</div>`:content;
  modal(panel,{onCancel,retainView,revealFocusOnResize:true});
 }
 function focusControl(control){
  control?.focus({preventScroll:true});
  if(control)revealWorkspaceDialogControl({resized:true});
 }
 const closeFocused=()=>document.activeElement?.matches?.('.dialog-close');
 function render(message='',focusId=null,draft=null){
  const keepCloseFocus=closeFocused();
  const blocked=Boolean(pending||stale);
  show(`<div class="overline">УЧАСТНИКИ КАМПАНИИ</div><h2 id="members-roster-title">Кто играет вместе</h2><p>Роль определяет общие действия. Доступ к каждому личному листу выдаётся отдельно. Пароли и аккаунты создаёт администратор сервера.</p><p id="members-status" role="status" tabindex="-1">${esc(message)}</p><button id="members-refresh">Проверить актуальный состав</button>${pending?'<p class="notice">Ответ сервера не получен. Можно повторить ту же команду или проверить состав. Новые решения пока заблокированы.</p><button id="members-retry" class="primary" aria-label="Повторить подтверждение доступа">Повторить</button>':''}<div class="member-list">${data.members.map((member,index)=>`<section class="panel"><h3>${esc(member.displayName)}${member.id===data.actorId?' · Ты':''}</h3><p>${roles[member.role]}${member.enabled?'':' · Аккаунт отключён'}</p><details><summary>Код участника</summary><p>${esc(member.id)}</p></details><div class="member-actions"><label>Роль<select id="member-role-${index}" ${blocked||member.id===data.actorId?'disabled':''}>${options(member.role)}</select></label><button data-member-role="${index}" ${blocked||member.id===data.actorId||!member.enabled?'disabled':''}>Изменить роль</button><button data-member-remove="${index}" ${blocked||member.id===data.actorId?'disabled':''}>Убрать из кампании</button></div><h4>Личные листы</h4>${data.characters.map((hero,hi)=>{const granted=member.characterIds.includes(hero.id);return `<div class="list-row"><span>${esc(hero.name)} · ${granted?'доступ открыт':'доступа нет'}</span><button data-member-hero="${index}:${hi}" ${blocked||!member.enabled||granted&&member.id===data.actorId?'disabled':''}>${granted?'Отозвать':'Открыть доступ'}</button></div>`;}).join('')}</section>`).join('')}</div><h3>Добавить существующий аккаунт</h3><form id="member-add"><label>Код участника<input id="member-code" required maxlength="80" minlength="8" pattern="[a-zA-Z0-9-]{8,80}" ${blocked?'disabled':''}></label><label>Роль<select id="member-new-role" ${blocked?'disabled':''}>${options('player')}</select></label><button id="member-add-review" class="primary" ${blocked?'disabled':''}>Проверить решение</button></form><p>Попроси у игрока код аккаунта. Он не даёт права входа. Добавление участника ещё не открывает ему личные листы.</p>`,{retainView:keepCloseFocus});
  if(draft){
   const code=document.getElementById('member-code');
   code.value=draft.userId;
   code.setAttribute('aria-describedby','members-status');
   code.setAttribute('aria-invalid','true');
   code.oninput=()=>{
    if(code.value.trim()===draft.userId)return;
    code.removeAttribute('aria-invalid');
    code.removeAttribute('aria-describedby');
    document.getElementById('members-status').textContent='';
    code.oninput=null;
   };
   document.getElementById('member-new-role').value=draft.role;
  }
  if(focusId&&!keepCloseFocus)focusControl(document.getElementById(focusId));
  document.getElementById('members-refresh').onclick=()=>open();
  if(pending)document.getElementById('members-retry').onclick=()=>perform();
  for(const button of document.querySelectorAll('[data-member-role]'))button.onclick=()=>{if(pending||stale)return;const i=Number(button.dataset.memberRole),m=data.members[i],role=document.getElementById('member-role-'+i).value;if(role===m.role)return;review({action:'set-member',userId:m.id,role},`Изменить роль «${m.displayName}»: ${roles[m.role]} → ${roles[role]}. Владелец может управлять составом и выдавать доступ к героям.`,button);};
  for(const button of document.querySelectorAll('[data-member-remove]'))button.onclick=()=>{if(pending||stale)return;const m=data.members[Number(button.dataset.memberRemove)];review({action:'remove-member',userId:m.id},`Убрать «${m.displayName}» из этой кампании и отозвать все его разрешения на её героев. Персонажи и прогресс сохранятся.`,button);};
  for(const button of document.querySelectorAll('[data-member-hero]'))button.onclick=()=>{if(pending||stale)return;const [i,hi]=button.dataset.memberHero.split(':').map(Number),m=data.members[i],hero=data.characters[hi],granted=m.characterIds.includes(hero.id);review({action:granted?'revoke-character':'grant-character',userId:m.id,characterId:hero.id},`${granted?'Отозвать':'Открыть'} доступ «${m.displayName}» к личному листу «${hero.name}». Открытый лист включает ресурсы, заметки, инвентарь и заклинания. ${granted?'Данные героя сохранятся.':'Выдавай доступ только согласованному участнику.'}`,button);};
  document.getElementById('member-add').onsubmit=event=>{event.preventDefault();if(pending||stale)return;const userId=document.getElementById('member-code').value.trim(),role=document.getElementById('member-new-role').value;review({action:'set-member',userId,role},`Добавить аккаунт с кодом «${userId}» в эту кампанию с ролью «${roles[role]}». Проверь код с участником. Аккаунт должен быть создан администратором.`,event.submitter||document.getElementById('member-add-review'),{userId,role});};
 }
 function review(command,description,trigger,draft=null){
  if(stale||!SkazStorage.can('members')||key!==SkazStorage.contextKey())return;
  const token=serial, roster=region(), content=document.getElementById('dialog-content'), top=content.scrollTop;
  const returnToRoster=()=>{
   if(!visible(token)||!SkazStorage.can('members')||pending||stale)return false;
   show(roster);
   content.scrollTop=top;
   focusControl(trigger);
   return true;
  };
  show(`<h2 id="members-review-title">Проверить изменение доступа</h2><p>${esc(description)}</p><p>Изменение вступит в силу после подтверждения. Состав повторно проверится на сервере.</p><div class="dialog-actions"><button id="members-confirm" class="primary" aria-label="Применить изменение доступа">Применить</button><button id="members-back">К составу</button></div>`,{onCancel:returnToRoster});
  document.getElementById('members-back').onclick=returnToRoster;
  document.getElementById('members-confirm').onclick=()=>{if(busy||pending)return;pending={...command,mutationId:crypto.randomUUID(),campaignId:data.campaignId,expectedVersion:data.version};addDraft=draft;return perform();};
 }
 async function perform(){
  if(busy||!pending||!SkazStorage.can('members')||key!==SkazStorage.contextKey())return;
  const token=serial;busy=true;show('<h2 id="members-saving-title">Сохраняем доступ…</h2><p role="status">Проверяем состав и права.</p>');
  try{const result=await SkazStorage.changeMembers(pending);pending=null;addDraft=null;if(!visible(token))return;data=result;render(result.replayed?'Команда уже была подтверждена. Показан актуальный состав.':'Доступ сохранён.','members-status');}
  catch(error){
   if(!visible(token))return;
   const correctable=[400,404,422].includes(error.status)?addDraft:null;
   if([400,403,404,409,422].includes(error.status)){pending=null;addDraft=null;}
   if(error.status===409)stale=true;
   const next=pending?'members-retry':stale?'members-refresh':correctable?'member-code':'members-status';
   render(error.message||'Нет связи с сервером.',next,correctable);
  }
  finally{busy=false;}
 }
 async function open(){
  if(busy||!SkazStorage.can('members'))return;
  const token=++serial;key=SkazStorage.contextKey();pending=null;addDraft=null;stale=false;show('<h2 id="members-loading-title">Участники</h2><p role="status">Загружаем состав…</p>');
  try{const result=await SkazStorage.membersData();if(!visible(token))return;data=result;render();}
  catch(error){if(!visible(token))return;show(`<h2 id="members-error-title">Состав недоступен</h2><p role="alert">${esc(error.message||'Проверь соединение.')}</p><button id="members-load-retry">Повторить</button>`,{retainView:closeFocused()});document.getElementById('members-load-retry').onclick=open;}
 }
 document.addEventListener('click',event=>{if(event.target.closest('button')?.id==='campaign-members')open();});
 return {open};
})();
