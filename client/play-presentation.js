// @ts-check

/**
 * @typedef {'wounded' | 'dying' | 'stable' | 'dead' | 'alive'} HealthStatus
 * @typedef {object} WorkspaceActor
 * @property {string} heroName
 * @property {string} className
 * @property {string} [subclass]
 * @property {number | null | undefined} level
 * @property {string} session
 * @property {string} [sessionIndex] Padded number from the current session, never parsed from its title.
 * @property {number} hp
 * @property {number} maxHp
 * @property {number} [rosterPeak] Largest displayed HP value across current summons
 * @property {number | undefined} tempHp
 * @property {HealthStatus} [healthStatus]
 * @property {number|null} armorClass
 * @property {string | null | undefined} concentration
 * @property {string[]} conditions
 * @property {number | undefined} gold
 * @property {{totalCopper:number,present:string[]}} [wallet]
 * @property {boolean} [goldEditable]
 * @property {boolean} [coinEditing]
 * @property {boolean} [walletOpensInventory]
 * @property {boolean} historyAvailable
 * @property {boolean} [isSummon]
 */

/**
 * @typedef {'attack'|'action'|'bonus'|'reaction'} TurnKind
 * @typedef {Partial<Record<TurnKind,number>>} TurnCounts
 * @typedef {{round:number,turnCounts?:TurnCounts,summonCount:number,summon:{id:string,name:string,number?:number,hp:number,maxHp:number,rosterPeak?:number,hasStatBlock?:boolean,armorClass?:number}|null}} PlayBattleView
 * @typedef {WorkspaceActor & {initiative:number, speed:number, checks:string, checksOpen?:boolean, magicStats:string, content:string, battle?:PlayBattleView}} QuickAccessScreen
 */

/**
 * @typedef {object} PreparationScreen
 * @property {WorkspaceActor} actor
 * @property {string} title
 * @property {string} [titleId] Focus target when a page is mounted in place.
 * @property {string} [sectionNavigation] Shared tab navigation, before page actions.
 * @property {string} [actions] Trusted commands for the section below the actor strip.
 * @property {string} [returnLabel] Label for the campaign return in the heading.
 * @property {string} content Trusted markup from the current page renderer.
 * @property {boolean} [mapOnly] Maps have a full-width layout without the combat panel.
 */

const SkazPlayPresentation = (() => {
  const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};

  /** @param {string | number} value */
  function escape(value) {
    return String(value).replace(/[&<>"']/g, character => entities[/** @type {keyof typeof entities} */ (character)]);
  }

  /**
   * Describes the cost already selected by the existing cast controls.
   * @param {boolean} enabled
   * @param {number | undefined} spellLevel
   * @param {boolean} manual
   * @param {number | undefined} slotLevel
   * @param {boolean} [circleShown] The adjacent selector shows the chosen circle.
   */
  function castCost(enabled, spellLevel, manual, slotLevel, circleShown = false) {
    if (spellLevel === 0) return 'Без ячейки';
    if (!enabled) return '';
    if (manual) return 'Выбор счётчика';
    if (slotLevel === undefined) return '';
    const amount = '1 ячейка';
    return circleShown ? amount : `${amount} · ${slotLevel} круг`;
  }


  /**
   * @param {{name: string, number: number|null} | undefined} session
   * @param {string} fallback
   */
  function sessionDetails(session, fallback) {
    if (!session || typeof session.number !== 'number' || !Number.isSafeInteger(session.number) || session.number < 1) return {session:fallback};
    const sessionIndex = String(session.number).padStart(2, '0');
    const index = 'Сессия ' + sessionIndex;
    return {sessionIndex, session:session.name ? index + ' · ' + session.name : index};
  }

  /**
   * @param {string} title
   * @param {WorkspaceActor} actor
   * @param {string} actions Trusted markup from the current page renderer.
   * @param {string} [titleId]
   */
  function heading(title, actor, actions = '', titleId) {
    const focusTarget = titleId ? ` id="${escape(titleId)}" tabindex="-1"` : '';
    return `<div class="play-heading">
      <div>${sessionLine(actor)}<h1${focusTarget}>${escape(title)}</h1></div>
      ${actions}
    </div>`;
  }

  const approval='Согласовано с мастером';
  const sheetShortage='нет доступного счётчика';
  const manualLabel='Записать вручную';

  /** @param {string} text @param {string} alternate @param {boolean} [fromSheet] */
  function reservedPrice(text,alternate,fromSheet=false){
    // A counter can run out before the player records an agreement.
    const shortage=fromSheet?' data-shortage="'+sheetShortage+'"':'';
    return '<small class="play-cost"'+shortage+' data-alternate="'+escape(alternate)+'"><span>'+escape(text)+'</span></small>';
  }

  /**
   * @param {number} level
   * @param {boolean} fromSheet
   * @param {boolean} hasPicker
   * @param {boolean} agreed
   */
  function manualCastCopy(level,fromSheet,hasPicker,agreed){
    const shortage=fromSheet?sheetShortage:'нет ячеек '+level+'+';
    const compact=hasPicker?'0 ячеек':shortage;
    const cost=agreed?approval:shortage;
    const visible=agreed?approval:compact;
    const alternate=agreed?compact:approval;
    const price=reservedPrice(visible,alternate);
    return {label:manualLabel,cost,html:price+'<span class="play-command-label">'+(hasPicker?'Вручную':manualLabel)+'</span>'};
  }

  /** @param {{manual:boolean, reserveManual:boolean, current?:string|null}} state */
  function concentrationNote({manual,reserveManual,current}){
    const replacing=!manual&&Boolean(current);
    if(!reserveManual&&!replacing)return null;
    const style=replacing?'play-cast-warning':'play-cast-note';
    const replace='Сменит конц.',keep='Без смены конц.';
    const text=manual?keep:replacing?replace:'Начнёт конц.';
    const description=manual?'Концентрация не изменится':replacing?'Сменит концентрацию «'+current+'»':'Начнёт концентрацию';
    const html=reserveManual
      ? '<small class="'+style+'" data-alternate="'+(manual?replace:keep)+'"><span>'+text+'</span></small>'
      : '<small class="'+style+'">'+text+'</small>';
    return {description,html};
  }

  /** Formats the label and cost already chosen by the action controller.
   * @param {string} label
   * @param {string} [cost]
   * @param {boolean} [hasFixedPrice] The cost is known before opening the action.
   * @param {boolean} [reserveManual] Keep the manual fallback in the same place after the final slot.
   * @param {boolean} [hasPicker] Use the short manual label next to the circle selector.
   */
  function commandCopy(label, cost = '', hasFixedPrice = false, reserveManual = false, hasPicker = false) {
    const caption = hasFixedPrice && cost ? '<small class="play-price-caption" aria-hidden="true">Цена</small>' : '';
    const price = cost ? `${caption}<small class="play-cost">${escape(cost)}</small>` : '';
    if (reserveManual && cost) {
      const command = '<span class="play-command-label" data-alternate="'+escape(hasPicker?'Вручную':manualLabel)+'"><span>'+escape(label)+'</span></span>';
      return caption + reservedPrice(cost,approval,!hasFixedPrice) + command;
    }
    return `${price}<span class="play-command-label">${escape(label)}</span>`;
  }

  /** @param {'short-rest' | 'long-rest'} recovery */
  function resourceRecovery(recovery) {
    return recovery === 'short-rest' ? 'Короткий или длительный отдых' : 'Длительный отдых';
  }

  /** @param {Pick<WorkspaceActor, 'heroName' | 'className' | 'level'>} view */
  function identityCopy(view) {
    const character = [view.className, Number.isInteger(view.level) ? `${view.level} уровень` : ''].filter(Boolean).join(' · ');
    return {character, initial: Array.from(view.heroName.trim())[0] || '?'};
  }

  /** @param {WorkspaceActor} actor */
  function sessionLine({session, sessionIndex}) {
    if (!session) return '';
    const full = escape(session);
    if (!sessionIndex) return `<p class="play-session">${full}</p>`;
    return `<p class="play-session"><span>${full}</span><span aria-hidden="true" data-session-index="${escape(sessionIndex)}"></span></p>`;
  }

  /** Refresh the displayed context without replacing the page controls.
   * @param {HTMLElement} screen
   * @param {WorkspaceActor} actor
   */
  function refreshActor(screen, actor) {
    const headingContent = screen.querySelector('.play-heading > div');
    const caption = headingContent?.querySelector('.play-session');
    if (caption) {
      if (!actor.session) caption.remove();
      else if (caption.textContent !== actor.session ||
        caption.querySelector('[data-session-index]')?.getAttribute('data-session-index') !== actor.sessionIndex) {
        caption.outerHTML = sessionLine(actor);
      }
    } else if (actor.session) {
      headingContent?.insertAdjacentHTML('afterbegin', sessionLine(actor));
    }
    const band = screen.querySelector('.play-hero-band');
    if (!band) return;
    const template = document.createElement('template');
    template.innerHTML = actorBand(actor);
    const next = template.content.firstElementChild;
    if (!next) return;
    SkazIcons.mount(next);
    if (band.isEqualNode(next)) return;
    const parts = Array.from(band.children), drafts = Array.from(next.children);
    if (!parts.length || parts.length !== drafts.length ||
        parts.some((part, index) => part.className !== drafts[index].className)) {
      band.replaceWith(next);
      return;
    }
    parts.forEach((part, index) => {
      const draft = drafts[index];
      if (part.isEqualNode(draft)) return;
      if (part.classList.contains('play-hp-summary') && patchHealth(part, draft)) return;
      part.replaceWith(draft);
    });
  }

  /** @param {Element} current @param {Element} draft */
  function patchHealth(current, draft) {
    const [label, amount, bar, temporary] = current.children;
    const [nextLabel, nextAmount, nextBar, nextTemporary] = draft.children;
    if (!label?.isEqualNode(nextLabel) || amount?.tagName !== 'STRONG' || nextAmount?.tagName !== 'STRONG' ||
        bar?.tagName !== 'PROGRESS' || nextBar?.tagName !== 'PROGRESS') return false;
    const labelText = draft.getAttribute('aria-label');
    if (labelText !== null && labelText !== current.getAttribute('aria-label')) current.setAttribute('aria-label', labelText);
    if (!amount.isEqualNode(nextAmount)) amount.replaceChildren(...Array.from(nextAmount.childNodes));
    for (const attribute of ['value', 'max']) {
      const desired = nextBar.getAttribute(attribute);
      if (desired !== null && bar.getAttribute(attribute) !== desired) bar.setAttribute(attribute, desired);
    }
    if (!nextTemporary) temporary?.remove();
    else if (!temporary) current.append(nextTemporary);
    else if (temporary.firstChild && nextTemporary.firstChild &&
             temporary.firstChild.nodeValue !== nextTemporary.firstChild.nodeValue) {
      // Only the leading amount changes. Keep the mounted shield and its text alternative.
      temporary.firstChild.nodeValue = nextTemporary.firstChild.nodeValue;
    }
    return true;
  }

  /** @param {HealthStatus | undefined} status */
  function healthStatusLabel(status) {
    if (!status) return '';
    return {wounded:'Тяжело ранен',dying:'Без сознания',stable:'Стабилизирован · без сознания',dead:'Погиб',alive:''}[status];
  }

  /** @param {WorkspaceActor} view */
  function actorBand(view) {
    const {character, initial} = identityCopy(view);
    const subclasses = view.subclass ? view.subclass.split(' / ').filter(Boolean)
      .map(name => `<span class="play-hero-subclass-name">${escape(name)}</span>`).join(' / ') : '';
    const title = '<strong>'+escape(view.heroName)+'</strong>';
    const name = view.isSummon ? title : '<a id="workspace-hero-link" class="play-hero-link" href="#hero">'+title+'</a>';
    const status = healthStatusLabel(view.healthStatus);
    const digits = String(view.rosterPeak ?? view.maxHp).length;
    const reserve = view.isSummon ? ` style="--play-summon-digits:${digits}ch"` : '';
    const hits = `Хиты: ${view.hp} из ${view.maxHp}` +
      (view.tempHp ? `, временные хиты: ${view.tempHp}` : '') + (status ? `. ${status}` : '');
    const effects = view.conditions.map(condition => `<span class="play-condition-effect">${escape(condition)}</span>`);
    if (view.concentration) effects.unshift(`<span class="play-concentration-effect"><span class="ui-inline-icon" data-ui-icon="focus" aria-hidden="true"></span><span class="visually-hidden">Концентрация </span>${escape(view.concentration)}</span>`);
    if (status) effects.unshift(`<span class="play-condition-effect">${escape(status)}</span>`);
    return `<div class="play-hero-band"${view.isSummon?' data-summon-band':''} role="group" aria-label="Состояние активного персонажа">
        <div class="play-hero-name">
          <span class="play-hero-initial" aria-hidden="true">${escape(initial)}</span>
          <div><small class="play-active-hero-label" aria-hidden="true">Активный персонаж</small>${name}<small>${escape(character)}</small>${subclasses?`<small class="play-hero-subclass">${subclasses}</small>`:''}</div>
        </div>
        <button id="workspace-health" type="button" class="play-hp-summary" aria-haspopup="dialog" aria-label="${escape(hits)}. Изменить хиты"><small>Хиты <span class="ui-inline-icon" data-ui-icon="edit" aria-hidden="true"></span></small><strong><span class="play-hp-current" style="--play-hp-number-width:${digits}ch">${escape(view.hp)}</span><span${reserve}> / ${escape(view.maxHp)}</span></strong><progress value="${escape(view.hp)}" max="${escape(view.maxHp)}" aria-hidden="true"></progress>${view.tempHp ? `<small title="Временные хиты">+${escape(view.tempHp)}<span class="play-temp-label"> временных</span><span class="play-temp-shield ui-inline-icon" data-ui-icon="shield" aria-hidden="true"></span></small>` : ''}</button>
        <div class="play-armor-summary"><small>КД</small><strong>${escape(view.armorClass??'—')}</strong></div>
        <div class="play-effects"><small>Состояния и эффекты</small>
          <div>${effects.join('') || '<span>Без отмеченных эффектов</span>'}</div>
        </div>
        ${wallet(view)}
      </div>`;
  }

  /**
   * Measure the same hero strip at the current width even when the page
   * opened on a summon. The probe never participates in focus or layout.
   * @param {HTMLElement} screen
   * On compact screens the turn counters follow the band. Include the
   * summon with the largest hit point value to account for wrapped rows.
   * @param {WorkspaceActor} hero
   * @param {PlayBattleView['summon']} [summon]
   */
  function reserveActorHeight(screen,hero,summon=null) {
    const strip=screen.querySelector('.play-actor-strip');
    if(!(strip instanceof HTMLElement))return;
    const probe=document.createElement('div');
    probe.className='play-actor-measure';
    probe.setAttribute('aria-hidden','true');
    probe.setAttribute('inert','');
    probe.innerHTML=actorBand(hero)+(summon?actorBand(battleActor(hero,summon)):'');
    probe.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
    SkazIcons.mount(probe);
    strip.append(probe);
    try{
      // The summon has no wallet. Reuse the hero column as a ceiling
      // so its free space goes to effects instead of pushing HP sideways.
      const identity=probe.querySelector('.play-hero-name')?.getBoundingClientRect();
      if(identity?.width){
        strip.style.setProperty('--play-hero-column',identity.width+'px');
        strip.style.setProperty('--play-hero-row',identity.height+'px');
      }else{
        strip.style.removeProperty('--play-hero-column');
        strip.style.removeProperty('--play-hero-row');
      }
      const height=Math.max(...Array.from(probe.children,node=>node.getBoundingClientRect().height));
      if(height)screen.style.setProperty('--play-actor-floor',height+'px');
    }finally{probe.remove();}
  }

  const walletNumber = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
  /** @param {number} amount */
  function walletNumberText(amount) {
    return walletNumber.format(amount).replace(/[\u00a0\u202f]/g, ' ');
  }

  /** @param {number} totalCopper */
  function coinGold(totalCopper) { return walletNumberText(totalCopper / 100) + ' зм'; }

  /** @param {number} count */
  function coinCount(count) { return walletNumberText(count); }

  /** @param {WorkspaceActor} view */
  function walletAmount(view) {
    if (typeof view.gold !== 'number') return '';
    return view.wallet ? coinGold(view.wallet.totalCopper) : `${view.gold} зм`;
  }

  /** @param {WorkspaceActor} view */
  function wallet(view) {
    const amount = walletAmount(view);
    if (!amount) return '';
    const count = view.wallet?.present.length ?? 0;
    const types = count === 1 ? 'вид монет' : count < 5 ? 'вида монет' : 'видов монет';
    const balance = `<strong class="play-wallet-balance"><span data-ui-icon="coin" aria-hidden="true"></span>${escape(amount)}</strong>${count?`<small class="play-wallet-types">${count} ${types}</small>`:''}`;
    if (!view.goldEditable) return `<div class="play-gold"><small>Кошелёк</small>${balance}</div>`;
    const summary = view.wallet ? `${amount} в пересчёте, ${count} ${types}` : amount;
    const action = view.walletOpensInventory ? 'Перейти к кошельку в инвентаре' :
      view.coinEditing ? 'Изменить остатки' : 'Изменить золото';
    const icon = view.walletOpensInventory ? 'arrow-right' : 'edit';
    return `<button id="workspace-wallet" type="button" class="play-gold" aria-label="Кошелёк: ${escape(summary)}. ${action}" title="${action}"><small>Кошелёк <span class="ui-inline-icon" data-ui-icon="${icon}" aria-hidden="true"></span></small>${balance}</button>`;
  }

  /** @param {string} [id] */
  function historyButton(id='play-history'){
    return `<button id="${id}"><span data-ui-icon="undo" aria-hidden="true"></span> История и отмена</button>`;
  }

  function resources() {
    return '<aside class="play-resources" aria-label="Ресурсы героя"><div class="play-rail-heading"><h2><button type="button" id="play-resource-toggle" aria-expanded="true" aria-controls="quick-resource-list" aria-labelledby="play-resource-label" aria-describedby="play-resource-caption"><span data-ui-icon="play" aria-hidden="true"></span><span class="play-resource-copy"><span id="play-resource-label" class="play-resource-title">Ресурсы персонажа</span><span id="play-resource-caption" class="play-resource-caption">Ячейки, умения и заряды</span></span><span class="play-resource-chevron" data-ui-icon="chevron-down" aria-hidden="true"></span></button></h2></div><button type="button" id="skip-to-summons">К призывам</button><div id="play-quick-slot"></div></aside>';
  }

  /** @param {WorkspaceActor} actor */
  function actorStrip(actor) {
    return `<div class="play-actor-strip">${actorBand(actor)}</div>`;
  }

  /** @param {PreparationScreen} view */
  function prepare(view) {
    const back = view.returnLabel ? `<button type="button" class="workspace-return-action" data-campaign-action="return-game" aria-label="${escape(view.returnLabel)}" title="${escape(view.returnLabel)}"><span class="heading-action-icon" data-ui-icon="arrow-left" aria-hidden="true"></span><span class="heading-action-label">${escape(view.returnLabel)}</span></button>` : '';
    const actions = view.actions ? `<div class="workspace-actions" role="group" aria-label="Действия раздела">${view.actions}</div>` : '';
    const controls = view.sectionNavigation ? `<div class="hero-toolbar">${view.sectionNavigation}${actions}</div>` : actions;
    return `<section class="play-screen workspace-prepare${view.sectionNavigation?' workspace-character':''}${view.mapOnly?' workspace-map':''}">
      ${heading(view.title, view.actor, back, view.titleId)}
      ${actorStrip(view.actor)}
      <div class="play-layout">
        <div class="workspace-content">
          ${controls}
          ${view.content}
        </div>
      </div>
    </section>`;
  }


  /** @param {string} name @param {number} [ordinal] */
  function actorName(name,ordinal){
    return (ordinal?'№'+ordinal+' · ':'')+name;
  }

  const turnLabels = {
    attack:{caption:'Атаки',editor:'Атаки действия «Атака»',icon:'combat-attack'},
    action:{caption:'Действия',editor:'Действия',icon:'combat-action'},
    bonus:{caption:'Бонусные',editor:'Бонусные действия',icon:'combat-bonus'},
    reaction:{caption:'Реакции',editor:'Реакции',icon:'combat-reaction'},
  };
  /** @type {TurnKind[]} */
  const turnKinds=['attack','action','bonus','reaction'];

  /** @param {number} round */
  const nextRoundLabel = round => 'Следующий раунд. Текущий раунд '+round;

  /** @param {TurnKind} kind @param {number} round @param {TurnCounts} counts */
  function turnCounterView(kind,round,counts) {
    const count=counts[kind]??1;
    return {
      label:turnLabels[kind].editor+(round?': осталось '+count:''),
      value:round?String(count):'—',
      spent:round>0 && count===0,
    };
  }

  /** @param {number} round @param {TurnCounts} counts */
  function turnCounters(round,counts) {
    return `<div class="play-turn-counts" role="group" aria-label="Остаток действий хода" aria-describedby="play-turn-hint">${turnKinds.map(kind=>{
      const {caption,icon}=turnLabels[kind];
      const {label,value,spent}=turnCounterView(kind,round,counts);
      return `<button type="button" id="play-turn-${kind}" data-play-turn-counter="${kind}" aria-haspopup="dialog"
        data-spent="${spent}" aria-label="${label}" ${round?'':'disabled'}>
        <span class="play-turn-value"><span data-ui-icon="${icon}" aria-hidden="true"></span>
          <strong data-turn-remaining>${value}</strong></span>
        <span class="play-turn-caption">${caption}</span></button>`;
    }).join('')}<p class="play-turn-hint" id="play-turn-hint">В бою отмечай действия вручную.<span>Новый раунд восстановит действия.</span></p></div>`;
  }

  /** @param {number} round @param {TurnCounts} [counts] */
  function refreshBattleControls(round,counts={}) {
    const start=document.getElementById('play-battle-toggle');
    const end=document.getElementById('play-battle-end');
    const next=document.getElementById('play-next-round');
    const label=document.getElementById('play-round-label');
    if(!start||!end||!next||!label)return;
    start.hidden=round>0;
    end.hidden=round===0;
    next.hidden=round===0;
    label.textContent=String(round);
    next.setAttribute('aria-label',nextRoundLabel(round));
    document.getElementById('play-turn-mode')?.setAttribute('data-in-battle',String(round>0));
    for(const kind of turnKinds){
      const button=/** @type {HTMLButtonElement|null} */ (document.getElementById('play-turn-'+kind));
      const remaining=button?.querySelector('[data-turn-remaining]');
      if(!button||!remaining)continue;
      button.disabled=round===0;
      const view=turnCounterView(kind,round,counts);
      button.setAttribute('aria-label',view.label);
      button.setAttribute('data-spent',String(view.spent));
      remaining.textContent=view.value;
    }
  }

  /** @param {WorkspaceActor} view @param {PlayBattleView['summon']} summon @returns {WorkspaceActor} */
  function battleActor(view,summon){
    return summon?{...view,heroName:summon.name,className:summon.number?'Призыв №'+summon.number:'Призыв',subclass:'',level:null,hp:summon.hp,maxHp:summon.maxHp,rosterPeak:summon.rosterPeak,
      armorClass:summon.armorClass??null,tempHp:undefined,healthStatus:undefined,conditions:[],concentration:null,gold:undefined,isSummon:true}:view;
  }

  /** @param {QuickAccessScreen} view */
  function screen(view) {
    const initiative = `${view.initiative >= 0 ? '+' : ''}${view.initiative}`;
    const {round=0,turnCounts={},summonCount=0,summon=null}=view.battle||{};
    const actor=battleActor(view,summon);
    // Keep the same line wrapping when a manual summon has no stat block.
    const statBlock=summon?'<button type="button" '+(summon.hasStatBlock?
      'id="play-summon-stat-block" aria-haspopup="dialog"':
      'aria-hidden="true" inert disabled')+'>Статблок призыва</button>':'';
    const battleButtons=`<div class="play-battle-controls" role="group" aria-label="Бой">
      <button type="button" id="play-battle-end" ${round?'':'hidden'} aria-label="Завершить бой" title="Завершить бой"><span data-ui-icon="close" aria-hidden="true"></span></button>
      <button type="button" id="play-battle-toggle" ${round?'hidden':''} aria-label="Начать бой" title="Начать бой"><span class="heading-action-icon" data-ui-icon="combat-attack" aria-hidden="true"></span><span class="heading-action-label">Начать бой</span></button>
      <button type="button" id="play-next-round" ${round?'':'hidden'} aria-label="${nextRoundLabel(round)}"><span class="play-round-copy"><span class="play-round-title"><span data-ui-icon="add" aria-hidden="true"></span><span class="heading-action-label">Раунд</span></span> <small id="play-round-label">${round}</small></span></button>
    </div>`;
    const rosterTitle='Призывы';
    const roster=summonCount?rosterTitle+' · '+summonCount:rosterTitle;
    const selectedName=summon?actorName(summon.name,summon.number):view.heroName;
    let rosterLabel=rosterTitle,rosterAttributes='';
    if(summon){
      rosterLabel=escape(selectedName);
      rosterAttributes=' aria-label="'+escape(roster+'. '+selectedName)+'"';
    }else if(summonCount){
      rosterLabel='<span class="play-roster-label">'+rosterTitle+'</span> <span class="play-roster-total">'+escape(String(summonCount))+'</span>';
      rosterAttributes=' class="play-roster" aria-label="'+escape(roster)+'"';
    }
    const actorDescription=summonCount?' aria-describedby="play-current-actor"':'';
    const switcher=`<div class="play-actor-tools" role="group" aria-label="Участники">
      ${summonCount?'<button id="play-actor-prev" aria-label="Предыдущий участник"'+actorDescription+'><span class="play-actor-chevron" data-ui-icon="chevron-down" aria-hidden="true"></span></button>':''}
      <button id="play-summons" aria-haspopup="dialog"${rosterAttributes}>${rosterLabel}</button>
      ${summonCount?`<span id="play-current-actor" class="visually-hidden">Сейчас: ${escape(selectedName)}</span>`:''}
      ${summonCount?'<button id="play-actor-next" aria-label="Следующий участник"'+actorDescription+'><span class="play-actor-chevron" data-ui-icon="chevron-down" aria-hidden="true"></span></button>':''}
    </div>`;
    return `<section class="play-screen"${summonCount?' data-has-summons':''}${summon?` data-play-summon-id="${escape(summon.id)}"`: ''} aria-label="Игровой экран">
      ${heading('Быстрый доступ',view,battleButtons)}
      ${actorStrip(actor)}
      <div class="play-combat-bar"><section class="play-turn-card" aria-label="Экономика хода"><div class="play-turn-heading">
        <h2 class="play-rail-heading">Экономика хода</h2>
        <span class="play-turn-mode" id="play-turn-mode" data-in-battle="${round>0}">
          <span data-turn-mode-label="outside">Вне боя</span>
          <span data-turn-mode-label="active">В бою</span>
        </span>
      </div>${turnCounters(round,turnCounts)}</section>${summon?'':resources()}</div>
      <div class="play-layout">
        ${summon?'':'<button type="button" class="skip-to-content" id="skip-to-resources" aria-controls="play-resource-toggle">К ресурсам</button>'}
        <div class="play-actions">
          ${switcher}
          <p class="play-section-caption" aria-hidden="true">Всё для твоего хода</p>
          <h2 id="play-actions-title" tabindex="-1">${summon?'Призванное существо':'Быстрые действия'}</h2>
          ${summon?'':'<p class="play-action-guide">Название открывает описание. Кнопка справа применяет действие.</p>'}
          <div id="play-content" tabindex="-1" aria-live="polite" aria-labelledby="play-actions-title" role="region">${summon?'<div class="dialog-actions play-summon-actions">'+statBlock+'<button type="button" id="play-remove-active-summon" aria-haspopup="dialog">Убрать призыв</button></div><p>Действия и ресурсы героя доступны после возврата к нему.</p>':view.content}</div>
          <details class="play-character-checks" ${summon?'hidden':view.checksOpen?'open':''}>
            <summary id="play-checks-toggle">Характеристики и проверки</summary>
            <div class="play-stats"><span>Инициатива ${escape(initiative)}</span><span>Скорость ${escape(view.speed)} фт</span><div class="play-spell-stats">${view.magicStats}</div>${view.checks}</div>
          </details>
        </div>

      </div>
    </section>`;
  }

  /**
   * @param {{title:string, text:string, time:string, at:number, kind?:string}} entry
   * @param {{level:number, agreed:boolean, reason:string} | null} manual
   */
  function note(entry,manual){
    if(!manual)return entry;
    const agreement=manual.agreed?' Согласовано с мастером.':'';
    return {...entry,kind:'Ручное сотворение',
      time:new Date(entry.at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}),
      text:manual.level+' круг · без расхода ячейки.'+agreement+(manual.reason?' '+manual.reason:'')};
  }

  /** @param {string} name @param {number} level */
  function counterPrice(name,level){
    return name+'\n−1 · '+level+'\u00a0круг';
  }

  /** @param {number} circle @param {number} before @param {number} after */
  function slotPreview(circle,before,after){
    return 'Ячейка '+circle+' круга · '+before+' → '+after;
  }

  /** @param {number} count */
  function checkPreview(count){
    return count?'Завершатся проверки прежней концентрации: '+count+'.':'';
  }

  /**
   * @param {{source?: {dc?:number|null, attack?:number|null}|null,
   *   plan:{mode:string,notice?:string|null},sourceWarnings?:string[],sourceWarningAccepted?:boolean}} result
   * @param {boolean} hasCosts
   * @param {{level:number}} [selectedCost]
   */
  function sourcePreview({source,plan,sourceWarnings,sourceWarningAccepted},hasCosts,selectedCost){
    const info=[];
    if(source?.dc!=null&&Number.isInteger(source.dc))info.push('СЛ '+source.dc);
    if(source?.attack!=null&&Number.isInteger(source.attack))info.push('Атака '+(source.attack>=0?'+':'')+source.attack);
    if(plan.notice==='above-own-class-circle')info.push('Круг выше доступного классу');
    if(sourceWarnings?.length)info.push(sourceWarningAccepted?'Согласовано с мастером':'Проверь список заклинаний класса');
    if(plan.mode==='cantrip')info.push('Заговор без расхода ячейки');
    else if(selectedCost)info.push('−1 ячейка · '+selectedCost.level+' круг');
    else if(hasCosts)info.push('Выбери ячейку');
    else info.push(plan.mode==='manual'?'Источник требует сверки. Доступен ручной выбор.':'Нет доступных привязанных ячеек. Можно выбрать вручную.');
    return info.join(' · ');
  }

  return {sourcePreview,slotPreview, checkPreview, castCost, manualCastCopy, concentrationNote, counterPrice, commandCopy, coinGold, coinCount, walletAmount, resourceRecovery, healthStatusLabel, identityCopy, sessionDetails, prepare, refreshActor, reserveActorHeight, resources, historyButton, screen, refreshBattleControls, actorName, turnLabels, note};
})();
