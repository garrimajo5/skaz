// Pending private operations stay in RAM; leaving requires an explicit in-app choice.
const SkazPrivateExit=(()=>{
 const entries=new Set();let prompt=null,replaying=false;
 const pending=e=>entries.has(e)&&e.root.isConnected&&e.pending();
 const active=()=>[...entries].filter(pending);
 function finish(current,leave){
  if(prompt!==current)return;
  prompt=null;
  if(current.dialog.open)current.dialog.close();
  current.dialog.remove();
  const connected=current.entries.filter(e=>entries.has(e)&&e.root.isConnected);
  const navigation=current.navigation;
  const resume=navigation?.resume??current.resume;
  if(current.focus?.isConnected)current.focus.focus();
  if(!leave){
   if(document.activeElement!==current.focus)connected.find(e=>e.focusFallback)?.focusFallback();
   navigation?.restoreHistory();
  }
  if(leave&&connected.length&&resume){replaying=true;try{resume();}finally{replaying=false;}}
 }
 function ask(list,resume){
  if(prompt)return;
  const dialog=document.createElement('dialog');dialog.className='private-exit-dialog';
  dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-labelledby','private-exit-title');dialog.setAttribute('aria-describedby','private-exit-description');
  const title=document.createElement('h2');title.id='private-exit-title';title.textContent='Закрыть без подтверждения операции?';
  const description=document.createElement('p');description.id='private-exit-description';description.tabIndex=0;description.textContent='Ответ на личную операцию ещё не подтверждён. Она могла сохраниться на сервере. Закрытие удалит данные точного повтора из памяти. Остаться и повторить безопаснее.';
  const actions=document.createElement('div');actions.className='dialog-actions';
  const stay=document.createElement('button'),leave=document.createElement('button');stay.type=leave.type='button';stay.className='primary';stay.textContent='Остаться';leave.textContent='Закрыть без повтора';
  const current={dialog,entries:list,resume,focus:document.activeElement};
  stay.onclick=()=>finish(current,false);leave.onclick=()=>finish(current,true);
  dialog.oncancel=event=>{event.preventDefault();finish(current,false);};
  dialog.onclose=()=>finish(current,false);
  actions.append(stay,leave);dialog.append(title,description,actions);
  prompt=current;document.body.append(dialog);dialog.showModal();stay.focus();
 }
 function confirmNavigation(container,resume,restoreHistory){
  if(replaying)return false;
  const list=active().filter(entry=>container.contains(entry.root));
  if(!list.length)return false;
  ask(list,restoreHistory?null:resume);
  if(restoreHistory)prompt.navigation={resume,restoreHistory};
  return true;
 }
 function cancelNavigation(){
  const current=prompt;
  if(!current?.navigation)return;
  current.navigation=null;
  if(!current.resume)finish(current,false);
 }
 function dismissSettled(){
  const current=prompt;
  if(current&&!current.entries.some(pending))finish(current,false);
 }
 function register(root,pending,focusFallback){const item={root,pending,focusFallback};entries.add(item);return ()=>{entries.delete(item);if(prompt&&!prompt.entries.some(e=>entries.has(e)&&e.root.isConnected))finish(prompt,false);};}
 if(typeof document!=='undefined'){
  document.addEventListener('click',event=>{
   if(replaying||prompt?.dialog.contains(event.target))return;
   const list=active().filter(e=>!e.root.contains(event.target));if(!list.length)return;
   event.preventDefault();event.stopImmediatePropagation();
   const target=event.target.closest?.('button,a,input,summary,[role=button]')||event.target;
   ask(list,()=>{if(target.isConnected)target.click?.();});
  },true);
  document.addEventListener('cancel',event=>{
   if(replaying||event.target===prompt?.dialog)return;
   const list=active();if(!list.length)return;
   event.preventDefault();const target=event.target;ask(list,()=>{if(target.isConnected)target.close?.();});
  },true);
 }
 if(typeof window!=='undefined')window.addEventListener('beforeunload',event=>{if(active().length){event.preventDefault();event.returnValue='';}});
 return {register,dismissSettled,confirmNavigation,cancelNavigation};
})();