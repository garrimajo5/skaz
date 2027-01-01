// Shared entry structure. Text fields are escaped here; HTML slots are generated
// only by the caller's trusted templates, never passed through from imported data.
const SkazUI = (()=>{
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const spellSchools=Object.freeze({
  abjuration:'Ограждение',conjuration:'Вызов',divination:'Прорицание',enchantment:'Очарование',
  evocation:'Воплощение',illusion:'Иллюзия',necromancy:'Некромантия',transmutation:'Преобразование'
 });
 function spellCircleLabel(level){
  if(level===0)return 'Заговор';
  return Number.isInteger(level)?level+' круг':'Круг не указан';
 }
 function spellControlName(entry,entries){
  const name=entry.name.ru;
  if(entry.kind!=='spell')return name;
  const variants=entries.filter(other=>other.kind==='spell'&&other.id!==entry.id&&other.name.ru===name);
  if(!variants.length)return name;
  const circle=spellCircleLabel(entry.spell?.level);
  const parts=[name,circle];
  const sameCircle=variants.filter(other=>spellCircleLabel(other.spell?.level)===circle);
  if(sameCircle.length)parts.push(entry.name.en);
  const sameEnglish=sameCircle.filter(other=>(other.name.en||'')===(entry.name.en||''));
  if(sameEnglish.length)parts.push(entry.source?.title);
  const sameSource=sameEnglish.filter(other=>(other.source?.title||'')===(entry.source?.title||''));
  if(sameSource.length){
   const earlierIds=new Set(sameSource.filter(other=>other.id<entry.id).map(other=>other.id));
   parts.push('Карточка '+(earlierIds.size+1));
  }
  return parts.filter(Boolean).join(' · ');
 }
 function spellIdentityMarkup(entry){
  const level=escape(spellCircleLabel(entry.spell?.level));
  const circle=Number.isInteger(entry.spell?.level)?`<span class="spell-circle-label">${level}</span>`:level;
  const school=spellSchools[entry.spell?.school];
  return [escape(entry.name.en),circle,escape(school)].filter(Boolean).join(' · ');
 }
 function spellRange(range,{unit='фт',sight='В пределах видимости'}={}){
  if(range?.type==='feet'&&range.feet!=null)return range.feet+' '+unit;
  return {self:'На себя',touch:'Касание',sight,unlimited:'Не ограничена',special:'Особая'}[range?.type]||'';
 }
 const equipmentPrice=copper=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(copper/100)+' зм';
 const equipmentNumber=new Intl.NumberFormat('ru-RU');
 const equipmentWeight=pounds=>equipmentNumber.format(pounds)+' фнт';
 function ordinaryArmorFacts(armor){
  const {kind,value,dexterityMode,dexterityCap}=armor.armorClass;
  const modifier={
   full:' + мод. ЛОВ',
   capped:' + мод. ЛОВ (макс. +'+dexterityCap+')',
  }[dexterityMode]||'';
  const armorClass=(kind==='bonus'?'+':'')+value+modifier;
  const category={
   'light-armor':'Лёгкий доспех',
   'medium-armor':'Средний доспех',
   'heavy-armor':'Тяжёлый доспех',
   shield:'Щит',
  }[armor.category];
  const price=equipmentPrice(armor.priceCp);
  const weight=equipmentWeight(armor.weightLb);
  const summaryFacts=[['КД',armorClass],['Цена',price],['Вес',weight]];
  const facts=[...summaryFacts];
  if(armor.strengthForUnreducedSpeed!==null)facts.push(['Скорость','−10 фт при СИЛ ниже '+armor.strengthForUnreducedSpeed]);
  facts.push(['Скрытность',armor.stealthDisadvantage?'С помехой':'Без помехи от доспеха']);
  return {category,price,primary:'КД '+armorClass,summaryFacts,facts};
 }
 function ordinaryWeaponFacts(weapon){
  const category={
   'simple-melee':'Простое рукопашное оружие',
   'simple-ranged':'Простое дальнобойное оружие',
   'martial-melee':'Воинское рукопашное оружие',
   'martial-ranged':'Воинское дальнобойное оружие',
  }[weapon.category];
  const damageType={bludgeoning:'дробящий',piercing:'колющий',slashing:'рубящий'};
  const weaponDamage=weapon.damage;
  const damage=weaponDamage
   ? String(weaponDamage.value).replace('d','к')+' '+damageType[weaponDamage.type]
   : 'Не указан';
  const price=equipmentPrice(weapon.priceCp);
  const weight=weapon.weightLb===null?'Не указан':equipmentWeight(weapon.weightLb);
  const summaryFacts=[['Урон',damage],['Цена',price],['Вес',weight]];
  const propertyLabels={
   ammunition:'Боеприпасы',finesse:'Фехтовальное',heavy:'Тяжёлое',light:'Лёгкое',
   loading:'Перезарядка',reach:'Досягаемость',special:'Особое',thrown:'Метательное',
   'two-handed':'Двуручное',versatile:'Универсальное',
  };
  const labels=weapon.properties.map(({key,rangeFeet,twoHandedMeleeDamage})=>{
   const label=propertyLabels[key];
   if(rangeFeet)return label+' '+rangeFeet.normal+'/'+rangeFeet.long+' фт';
   if(twoHandedMeleeDamage)return label+' ('+twoHandedMeleeDamage.replace('d','к')+' двумя руками в ближнем бою)';
   return label;
  });
  const facts=[...summaryFacts];
  if(labels.length)facts.push(['Свойства',labels.join(' · ')]);
  return {category,price,primary:weaponDamage?'Урон '+damage:'Урон не указан',summaryFacts,facts};
 }
 function ordinaryToolFacts(tool){
  const category={artisan:'Ремесленные инструменты',gaming:'Игровой набор',musical:'Музыкальный инструмент',kit:'Инструменты и наборы'}[tool.category];
  const price=equipmentPrice(tool.priceCp);
  const weight=tool.weightLb===null?'Не указан':equipmentWeight(tool.weightLb);
  const facts=[['Цена',price],['Вес',weight]];
  return {category,price,primary:tool.weightLb===null?'Вес не указан':weight,summaryFacts:facts,facts};
 }
 function ordinaryGearFacts(gear){
  const price=equipmentPrice(gear.priceCp);
  const knownWeight=gear.weightLb!==null;
  const weight=knownWeight?equipmentWeight(gear.weightLb)+(gear.fillState==='full'?' (в полном виде)':''):'Не указан';
  const summaryFacts=[['Цена',price],['Вес',weight]];
  const facts=[...summaryFacts];
  if(gear.capacity){
   const {relationship,dimensions}=gear.capacity;
   const units={'cubic-foot':'куб. фт',pound:'фнт',gallon:'гал.',pint:'пинт.','fluid-ounce':'жидк. унц.'};
   const contents={liquid:' жидкости',solid:' твёрдого груза'};
   const measurements=dimensions.map(({amount,unit,content})=>equipmentNumber.format(amount)+' '+units[unit]
    +(relationship==='alternative-content'?contents[content]:''));
   facts.push(['Вместимость',measurements.join(relationship==='alternative-content'?' или ':' / ')]);
  }
  return {category:'Походное снаряжение',price,primary:knownWeight?weight:'Вес не указан',summaryFacts,facts};
 }
 function ordinaryVehicleFacts(vehicle){
  const water=vehicle.category==='water';
  const category=water?'Водный транспорт':'Наземный транспорт';
  const price=equipmentPrice(vehicle.priceCp);
  const knownSpeed=vehicle.speedMph!==null;
  const knownWeight=vehicle.weightLb!==null;
  const speed=knownSpeed?equipmentNumber.format(vehicle.speedMph)+' мили/ч':'Не указана';
  const weight=knownWeight?equipmentWeight(vehicle.weightLb):'Не указан';
  const primary=water?(knownSpeed?speed:'Скорость не указана'):(knownWeight?weight:'Вес не указан');
  const facts=[['Цена',price],['Скорость',speed],['Вес',weight]];
  return {category,price,primary,summaryFacts:facts,facts};
 }
 function ordinaryEquipmentFacts(item){
  if(item?.ordinaryVehicle)return ordinaryVehicleFacts(item.ordinaryVehicle);
  if(item?.ordinaryGear)return ordinaryGearFacts(item.ordinaryGear);
  if(item?.ordinaryArmor)return ordinaryArmorFacts(item.ordinaryArmor);
  if(item?.ordinaryWeapon)return ordinaryWeaponFacts(item.ordinaryWeapon);
  if(item?.ordinaryTool)return ordinaryToolFacts(item.ordinaryTool);
  return null;
 }
 function entryRow({entry,name,metadata='',badge='',description='',extra='',actions='',className='',detailsClass='',primary=null,preview=''}){
  if(primary){
   if(!['data-personal-spell','data-catalog-entry'].includes(primary.attribute))throw new Error('Unsupported row action');
   const label=primary.label??('Открыть: '+(name?.ru??''));
   return `<article class="entry-row ${escape(className)}"><button class="entry-primary" ${primary.attribute}="${escape(primary.value)}" aria-label="${escape(label)}">${entry&&typeof SkazArt!=='undefined'?SkazArt.markup(entry):''}<span class="entry-name"><strong>${escape(name?.ru)}</strong><small>${escape(name?.en)}</small></span><span class="entry-metadata">${metadata}</span>${badge?`<span class="entry-badge">${escape(badge)}</span>`:''}${preview}</button></article>`;
  }
  return `<article class="entry-row ${escape(className)}"><details class="entry-description ${escape(detailsClass)}"><summary>${entry&&typeof SkazArt!=='undefined'?SkazArt.markup(entry):''}<span class="entry-name"><strong>${escape(name?.ru)}</strong><small>${escape(name?.en)}</small></span><span class="entry-metadata">${metadata}</span>${badge?`<span class="entry-badge">${escape(badge)}</span>`:''}<span class="ui-inline-icon entry-disclosure-icon" data-ui-icon="chevron-down"></span></summary><div class="entry-expanded"><p class="session-text">${escape(description||'Сохранена справочная ссылка; описание не импортировано.')}</p>${extra}</div></details><div class="entry-actions">${actions}</div></article>`;
 }
 function patchButton(button,next){
  for(const attr of [...button.attributes])if(!next.hasAttribute(attr.name))button.removeAttribute(attr.name);
  for(const attr of next.attributes)if(button.getAttribute(attr.name)!==attr.value)button.setAttribute(attr.name,attr.value);
  if(button.innerHTML!==next.innerHTML)button.innerHTML=next.innerHTML;
 }
 function sectionLoadFailure(title,error,retryId,busy){
  const id=escape(retryId);
  return `<div class="panel"><h3>${escape(title)}</h3><button type="button" class="section-retry" id="${id}" aria-describedby="${id}-message" ${busy?'aria-disabled="true"':''}><span>Повторить</span><span>Повторяем…</span></button><p class="section-load-error" id="${id}-message" data-section-load-error>${escape(error)}</p></div>`;
 }
 // The old buttons disappear on redraw. Stay in the same row, reversing
 // direction only when the requested page is at the end of the list.
 function focusPager(requested,alternate){
  const button=[requested,alternate].find(el=>el&&!el.disabled);
  if(!button)return false;
  button.focus();
  // Native focus scrolling can leave the entire button under the fixed bottom bar.
  if(button.closest?.('#main')&&typeof revealReadingFocus==='function')revealReadingFocus(button);
  return true;
 }
 function refreshSectionResults(region,{failure,busy,render,decorate}){
  const retry=region.querySelector('.section-retry');
  if(retry&&failure!==null){
   const message=region.querySelector('[data-section-load-error]');
   if(message.textContent!==failure)message.textContent=failure;
   if(busy)retry.setAttribute('aria-disabled','true');
   else retry.removeAttribute('aria-disabled');
   region.setAttribute('aria-busy',String(busy));
   return;
  }
  const transferFocus=retry&&region.ownerDocument.activeElement===retry;
  region.setAttribute('aria-busy',String(busy));
  region.innerHTML=render();
  decorate?.(region);
  if(transferFocus)region.focus({preventScroll:true});
 }
  function noticePlacement(top,bottom,start,end,obstacles,gap=8){
    const offsets=obstacles.flatMap(rect=>[rect.top-gap-bottom,rect.bottom+gap-top]);
    return offsets.sort((a,b)=>Math.abs(a)-Math.abs(b)).find(offset=>
      top+offset>=start+gap && bottom+offset<=end-gap &&
      obstacles.every(rect=>bottom+offset<=rect.top-gap || top+offset>=rect.bottom+gap));
  }
 // Try the nearest column first and move vertically only as much as needed.
 function noticeClearance(notice, viewport, obstacles, gap=8){
  const {left,right,top,bottom}=viewport;
  const candidates=[0,...obstacles.flatMap(rect=>[rect.left-gap-notice.right,rect.right+gap-notice.left])]
   .filter(x=>notice.left+x>=left+gap&&notice.right+x<=right-gap)
   .sort((a,b)=>Math.abs(a)-Math.abs(b));
  for(const x of candidates){
   const nearby=obstacles.filter(rect=>rect.left<notice.right+x&&rect.right>notice.left+x);
   const clear=y=>nearby.every(rect=>rect.bottom<=notice.top+y||rect.top>=notice.bottom+y);
   if(notice.top>=top&&notice.bottom<=bottom&&clear(0))return [x,0];
   const y=noticePlacement(notice.top,notice.bottom,top,bottom,nearby,gap);
   if(y!==undefined)return [x,y];
   const freeHeight=bottom-top-(notice.bottom-notice.top);
   const verticalInset=Math.min(gap,Math.max(0,freeHeight/2));
   const min=top+verticalInset-notice.top,max=bottom-verticalInset-notice.bottom;
   if(min<=max){
    const edge=Math.min(max,Math.max(min,0));
    if(clear(edge))return [x,edge];
   }
  }
 }
 // A software keyboard can shrink the visible area without resizing the page.
 function keyboardReducesViewport(viewport,layoutHeight){
  return viewport?.scale===1&&layoutHeight-viewport.height>48;
 }
 function updateSessionMenuViewport(menu,viewport,layoutHeight){
  const panel=menu?.querySelector('.session-menu-panel');
  if(!panel)return;
  // A panned viewport can clip the panel even before the keyboard threshold.
  const panned=viewport?.scale===1&&viewport.offsetTop>0&&viewport.height<layoutHeight;
  if(!menu.open||(!panned&&!keyboardReducesViewport(viewport,layoutHeight))||!panel.offsetParent){
   panel.style.removeProperty('--menu-visible-top');
   panel.style.removeProperty('--menu-visible-bottom');
   return;
  }
  // The keyboard may pan the visual viewport without resizing the layout.
  const top=(viewport.offsetTop??0)-panel.offsetParent.getBoundingClientRect().top;
  panel.style.setProperty('--menu-visible-top',Math.ceil(top)+'px');
  panel.style.setProperty('--menu-visible-bottom',Math.floor(top+viewport.height)+'px');
 }
 function updateDialogViewport(dialog,viewport,layoutHeight){
  if(!dialog||!viewport)return;
  const picker=dialog.open&&dialog.querySelector('.catalog-picker');
  const editor=dialog.open&&!picker&&dialog.querySelector('[data-fit-dialog-viewport]');
  const reduced=(picker||editor)&&keyboardReducesViewport(viewport,layoutHeight);
  if(!reduced){
   if(dialog.hasAttribute('data-dialog-viewport')){
    dialog.removeAttribute('data-dialog-viewport');
    dialog.removeAttribute('data-catalog-picker-viewport');
    dialog.style.removeProperty('--dialog-visible-top');
    dialog.style.removeProperty('--dialog-visible-height');
   }
   return;
  }
  dialog.setAttribute('data-dialog-viewport',picker?'picker':'form');
  dialog.style.setProperty('--dialog-visible-top',Math.ceil(viewport.offsetTop)+'px');
  dialog.style.setProperty('--dialog-visible-height',Math.floor(viewport.height)+'px');
  if(editor){
   dialog.removeAttribute('data-catalog-picker-viewport');
   return;
  }
  dialog.setAttribute('data-catalog-picker-viewport','');
  const content=picker.parentElement,results=picker.querySelector('.catalog-picker-results');
  const {maxHeight,paddingBottom}=getComputedStyle(content);
  const start=results.getBoundingClientRect().top-content.getBoundingClientRect().top;
  const height=Number.parseFloat(maxHeight)||viewport.height;
  const minimumResultHeight=64;
  if(height-start-Number.parseFloat(paddingBottom)<minimumResultHeight)dialog.setAttribute('data-catalog-picker-viewport','compact');
 }
 function dialogReturn(panel,trigger,valid,{scrollRegion=null}={}){
  const dialog=document.getElementById('dialog'),content=document.getElementById('dialog-content');
  const offsets=[content,scrollRegion].filter(Boolean).map(region=>[region,region.scrollTop,region.scrollLeft]);
  return ()=>{
   if(!dialog.open||panel.isConnected||!valid())return false;
   modal(panel);
   for(const [region,top,left] of offsets){
    region.scrollTop=top;
    region.scrollLeft=left;
   }
   trigger.focus({preventScroll:true});
   const oversized=scrollRegion?.clientHeight&&trigger.getBoundingClientRect().height>scrollRegion.clientHeight;
   trigger.scrollIntoView({block:oversized?'start':'nearest',inline:'nearest',behavior:'instant'});
   return true;
  };
 }
 // Late form feedback above an active field must not move it under the pointer.
 function updateFormHint(form,update){
  const field=document.activeElement,content=form.closest('#dialog-content');
  const anchor=content&&form.contains(field)&&(window.visualViewport?.scale??1)===1?field:null;
  const top=anchor?.getBoundingClientRect().top;
  update();
  if(anchor)content.scrollTop+=Math.round(anchor.getBoundingClientRect().top-top);
 }
 function revealInlineControl(container,control,{includeOutline=false}={}){
  if(!control||!container.clientWidth||container.scrollWidth<=container.clientWidth||!control.getClientRects().length)return;
  const outline=includeOutline?getComputedStyle(control):null;
  const clearance=outline?Math.max(0,parseFloat(outline.outlineWidth)+parseFloat(outline.outlineOffset)):0;
  const left=container.getBoundingClientRect().left+container.clientLeft+clearance;
  const right=left+container.clientWidth-2*clearance;
  const target=control.getBoundingClientRect();
  // When the outline cannot fit, keep the label centred instead of alternating
  // between clipped edges on successive focus and resize events.
  const spare=container.clientWidth-(target.right-target.left);
  if(spare>=-1&&spare<2*clearance+1){
   const delta=Math.round((target.left+target.right-left-right)/2);
   if(delta)container.scrollLeft+=delta;
   return;
  }
  // Some engines truncate fractional scroll offsets, clipping the focused edge.
  if(target.left<left)container.scrollLeft+=Math.floor(target.left-left);
  else if(target.right>right)container.scrollLeft+=Math.ceil(target.right-right);
 }
 function sheetSaveNotice(state,reason,screen){
  const inventory=screen==='inventory';
  if(state==='saving'){
   const next=inventory?'Предметы появятся после сохранения.':'Заклинания и расходники появятся после сохранения.';
   return '<p>Сохраняем лист персонажа…</p><p>'+next+'</p>';
  }
  if(state==='rejected')return '<h2>Сервер отклонил изменения листа</h2>'+(reason?'<p>'+escape(reason)+'</p>':'')+
   '<p>Перед загрузкой актуального листа можно скачать черновик.</p><button id="'+screen+'-review-sheet" aria-haspopup="dialog">Сверить изменения</button>';
  if(state==='denied')return '<h2>Нет доступа к изменению листа</h2><p>Проверь доступ к игре в меню СКАЗ.</p>';
  if(state==='conflict')return '<h2>Игра изменилась</h2><p>Сверь изменения в меню СКАЗ.</p>';
  if(state==='pending')return '<h2>Сохранение листа не подтверждено</h2><p>Повтори сохранение в меню СКАЗ.</p>'+
   '<button id="'+screen+'-selection-menu" aria-controls="session-menu">Открыть меню СКАЗ</button>';
  return '';
 }
 // Preserve a search draft across a replaced screen without moving navigation focus.
 function captureQuery(field){
  if(!field)return null;
  const {value,selectionStart:start,selectionEnd:end,selectionDirection:direction,scrollLeft}=field;
  return {value,start,end,direction,scrollLeft};
 }
 function restoreQuery(field,draft){
  if(!field||!draft)return;
  if(field.value!==draft.value)field.value=draft.value;
  field.setSelectionRange(draft.start,draft.end,draft.direction);
  field.scrollLeft=draft.scrollLeft;
  // Chromium selects the entire input on Tab after focus. Respect explicit
  // selections on first entry only, and never override a tap or subsequent key.
  if(draft.start===draft.end||!field.addEventListener)return;
  const events=new AbortController();
  const options={once:true,signal:events.signal};
  const cancel=()=>events.abort();
  const resume=()=>{
   if(events.signal.aborted)return;
   cancel();
   if(field.value!==draft.value||document.activeElement!==field)return;
   if(field.selectionStart===0&&field.selectionEnd===field.value.length)
    field.setSelectionRange(draft.start,draft.end,draft.direction);
   if(field.selectionStart===draft.start&&field.selectionEnd===draft.end&&draft.end===field.value.length)
    field.scrollLeft=field.scrollWidth;
  };
  field.addEventListener('pointerdown',cancel,options);
  field.addEventListener('focus',()=>{
   field.addEventListener('blur',cancel,options);
   field.addEventListener('keydown',resume,options);
   requestAnimationFrame(resume);
  },options);
 }
 // Tab navigation restores input state only. The heading keeps keyboard focus.
 function captureTabSearch(form,{manual=false,onQuery=null}={}){
  const draft=captureQuery(form?.elements.namedItem('q'));
  if(!draft)return null;
  const filter=manual?form.elements.namedItem('status')?.value:null;
  return replacement=>{
   const field=replacement?.elements.namedItem('q');
   if(!field||(!manual&&field.value!==draft.value))return;
   restoreQuery(field,draft);
   const status=manual&&replacement.elements.namedItem('status');
   if(status&&filter!=null)status.value=filter;
   onQuery?.(field);
  };
 }
 function captureSearchForm(id,{manual=false,onQuery=null}={}){
  const form=document.getElementById(id);
  const field=form?.elements?.namedItem('q');
  if(!field)return null;
  const status=manual?form.elements.namedItem('status'):null;
  const active=document.activeElement;
  const selection=active===field;
  // Form elements also include the external sort control. Never match by position.
  const control=!selection && active?.form===form ? active : null;
  const key=control?.id||control?.name;
  const kind=form.elements.namedItem('kind')?.value;
  const filter=status?.value;
  const {value,selectionStart,selectionEnd,selectionDirection,scrollLeft}=field;
  return ()=>{
   if(form.isConnected)return;
   const replacement=document.getElementById(id);
   const next=replacement?.elements?.namedItem('q');
   if(!next)return;
   const nextStatus=status&&replacement.elements.namedItem('status');
   // Manual filters belong to this form, not to the applied results.
   if(manual){
    next.value=value;
    if(nextStatus)nextStatus.value=filter;
   }else if(next.value!==value)return;
   onQuery?.(next);
   if(document.activeElement!==document.body||document.getElementById('dialog')?.open)return;
   if(selection){
    next.focus({preventScroll:true});
    next.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
    next.scrollLeft=scrollLeft;
   }else if(control && replacement.elements.namedItem('kind')?.value===kind){
    const target=key ? replacement.elements.namedItem(key) :
      control.type==='submit' ? replacement.querySelector('button[type=submit]:not([id])') : null;
    if(target?.form===replacement && target.type===control.type && !target.disabled &&
       !target.closest('[hidden]'))target.focus({preventScroll:true});
   }
  };
 }
 return {captureQuery,restoreQuery,captureTabSearch,captureSearchForm,sheetSaveNotice,entryRow,spellSchools,spellCircleLabel,spellControlName,spellIdentityMarkup,spellRange,ordinaryArmorFacts,ordinaryEquipmentFacts,patchButton,sectionLoadFailure,focusPager,refreshSectionResults,noticePlacement,noticeClearance,keyboardReducesViewport,updateSessionMenuViewport,updateDialogViewport,dialogReturn,updateFormHint,revealInlineControl};
})();
