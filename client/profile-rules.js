// Rule diagnostics do not authorize mutations or validate the transport envelope.
const SkazProfileRules = (() => {
  const abilities = ['str','dex','con','int','wis','cha'];
  // 20 balances + 20 feat limits + the sheet level. Stats are stored separately.
  const maxAcknowledgements = 41;
  const limitPrefix = 'feat-limit:';
  function limitAgreements(sheet) {
    return (sheet?.ruleAcknowledgements ?? []).filter(row => row.key.startsWith(limitPrefix));
  }
  const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  const validKey = key => typeof key === 'string' &&
    (/^ability:(str|dex|con|int|wis|cha)$/.test(key) || key === 'level' || /^(?:counter|feat-limit):[a-zA-Z0-9-]{8,80}$/.test(key));
  function validateAcknowledgements(value, scope) {
    if (!Array.isArray(value) || value.length > maxAcknowledgements) throw Error('Invalid rule acknowledgements');
    const seen = new Set();
    return value.map(row => {
      if (!exact(row, ['key','facts','note']) || !validKey(row.key) || seen.has(row.key) ||
          typeof row.facts !== 'string' || row.facts.length > 512 || typeof row.note !== 'string' || row.note.length > 500) {
        throw Error('Invalid rule acknowledgement');
      }
      if (scope === 'stats' && !row.key.startsWith('ability:') || scope === 'sheet' && row.key.startsWith('ability:')) throw Error('Wrong acknowledgement scope');
      let facts;
      try { facts = JSON.parse(row.facts); } catch { throw Error('Invalid acknowledgement facts'); }
      if (!exact(facts, ['version','key','actual','minimum','maximum']) || facts.version !== 1 || facts.key !== row.key ||
          ![facts.actual,facts.minimum,facts.maximum].every(Number.isSafeInteger) || facts.minimum > facts.maximum ||
          JSON.stringify(facts) !== row.facts) throw Error('Invalid acknowledgement facts');
      if (row.key.startsWith(limitPrefix) && (facts.minimum !== facts.maximum ||
          facts.maximum < 1 || facts.maximum > 9999 || facts.actual < 0 || facts.actual > 9999 ||
          facts.actual === facts.maximum)) throw Error('Invalid feat limit facts');
      seen.add(row.key);
      return {key:row.key, facts:row.facts, note:row.note};
    });
  }
  function warning(key, actual, minimum, maximum, acknowledgements) {
    if (!Number.isSafeInteger(actual) || !Number.isSafeInteger(maximum) || actual >= minimum && actual <= maximum) return null;
    const facts = JSON.stringify({version:1,key,actual,minimum,maximum});
    const record = acknowledgements.find(row => row.key === key && row.facts === facts);
    return {key,actual,minimum,maximum,facts,blocking:false,acknowledged:Boolean(record),note:record?.note ?? ''};
  }
  function warnings({stats=null, sheet=null, featCounterMaxima=[]} = {}) {
    const result = [];
    const statAcknowledgements = validateAcknowledgements(stats && Object.hasOwn(stats,'ruleAcknowledgements') ? stats.ruleAcknowledgements : [], 'stats');
    const sheetAcknowledgements = validateAcknowledgements(sheet && Object.hasOwn(sheet,'ruleAcknowledgements') ? sheet.ruleAcknowledgements : [], 'sheet');
    for (const id of abilities) {
      const item = warning('ability:'+id, stats?.abilities?.[id], 1, 30, statAcknowledgements);
      if (item) result.push(item);
    }
    const level = warning('level', sheet?.level, 1, 20, sheetAcknowledgements);
    if (level) result.push(level);
    for (const counter of sheet?.counters ?? []) {
      // Negative resource balances remain a technical error, never a rule exception.
      if (!Number.isSafeInteger(counter.current) || counter.current < 0 || !Number.isSafeInteger(counter.max) || counter.max < 0) {
        throw Error('Invalid resource balance');
      }
      if (!validKey('counter:'+counter.id)) throw Error('Invalid counter identity');
      const item = warning('counter:'+counter.id, counter.current, 0, counter.max, sheetAcknowledgements);
      if (item) result.push(item);
      const maximum = featCounterMaxima.find(row => row.counterId === counter.id)?.maximum;
      const limit = warning(limitPrefix+counter.id, counter.max, maximum, maximum, sheetAcknowledgements);
      if (limit) result.push(limit);
    }
    return result;
  }
  function acknowledge(item, note = '') {
    return validateAcknowledgements([{key:item.key,facts:item.facts,note}])[0];
  }
  function reconcile(profile) {
    const result = structuredClone(profile);
    const active = warnings(result);
    for (const section of ['stats','sheet']) {
      if (!result[section] || !Object.hasOwn(result[section], 'ruleAcknowledgements')) continue;
      result[section].ruleAcknowledgements = result[section].ruleAcknowledgements.filter(row => {
        // A sheet alone has no feat ledger. Carry the player's note, but only a
        // fresh projection from the ledger can mark a warning as acknowledged.
        if (row.key.startsWith(limitPrefix) && !Object.hasOwn(result,'featCounterMaxima')) {
          return result.sheet.counters.some(c => limitPrefix+c.id === row.key && c.max === JSON.parse(row.facts).actual);
        }
        return active.some(item => item.key === row.key && item.facts === row.facts);
      });
    }
    return result;
  }
  function requiresV15(profile) {
    return Boolean(profile.sheet?.cartomancer||profile.sheet?.touchedSpells||profile.sheet?.initiateSpells) || warnings(profile).length > 0 || ['stats','sheet'].some(key => profile[key] && Object.hasOwn(profile[key], 'ruleAcknowledgements'));
  }
  function proficiency(level) {
    return Number.isSafeInteger(level) && level >= 1 && level <= 20 ? 2 + Math.floor((level - 1) / 4) : null;
  }
  /**
   * Shared spell statistics after the caller has resolved the spell's source.
   * @param {{level:number|null, ability:'int'|'wis'|'cha', score:number|null, dcOverride?:number|null, attackOverride?:number|null}} input
   */
  function spellcastingFacts({level,ability,score,dcOverride=null,attackOverride=null}) {
    const bonus = proficiency(level);
    const modifier = Number.isSafeInteger(score) && score >= 1 ? Math.floor((score-10)/2) : null;
    const baseAttack = bonus === null || modifier === null ? null : bonus + modifier;
    return {
      proficiency:bonus, modifier, ability,
      dc:dcOverride ?? (baseAttack === null ? null : 8 + baseAttack),
      attack:attackOverride ?? baseAttack,
      manualDc:dcOverride !== null, manualAttack:attackOverride !== null,
    };
  }
  function adjustCounter(counter, delta) {
    if (!counter || !validKey('counter:'+counter.id) || ![1,-1].includes(delta) ||
        !Number.isSafeInteger(counter.current) || counter.current < 0 ||
        !Number.isSafeInteger(counter.max) || counter.max < 0) throw Error('Invalid resource adjustment');
    const current = counter.current + delta;
    if (!Number.isSafeInteger(current) || current < 0) throw Error('Invalid resource adjustment');
    return {...counter,current};
  }
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function render(items, editable = false, profile = {}) {
    if (!items.length) return '';
    const names = {str:'Сила',dex:'Ловкость',con:'Телосложение',int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
    const rows = items.map((item,index) => {
      const limit = item.key.startsWith(limitPrefix);
      const prefix = limit ? limitPrefix : 'counter:';
      const counter = profile.sheet?.counters?.find(c => prefix+c.id === item.key);
      const source = limit && profile.featCounterMaxima?.find(row => row.counterId === counter?.id)?.name;
      const label = item.key === 'level' ? 'Уровень' : item.key.startsWith('ability:') ? names[item.key.slice(8)] :
        (limit ? 'Максимум' : 'Остаток')+' · '+(counter?.name ?? 'Ресурс');
      const standard = limit ? (source ? 'Черта «'+escape(source)+'». ' : '')+'Обычный максимум '+item.maximum+'. ' :
        'Обычный диапазон: '+item.minimum+'–'+item.maximum+'. ';
      const prior = limit && !item.acknowledged && limitAgreements(profile.sheet).find(row => row.key === item.key);
      const history = prior ? '<p class="small">Прежнее согласование при максимуме по правилам '+
        JSON.parse(prior.facts).maximum+' больше не действует.'+(prior.note?' '+escape(prior.note):'')+'</p>' : '';
      return '<div class="rule-warning" role="group" aria-label="'+escape(label)+'"><p><strong>'+escape(label)+': '+item.actual+'</strong>. '+standard+
        (editable?'':item.acknowledged?'Согласовано с мастером.':'Можно сохранить личное значение.')+'</p>'+history+
        (editable?'<label><input type="checkbox" data-rule-agree="'+index+'" '+(item.acknowledged?'checked':'')+'> Согласовано с мастером (необязательно)</label><label>Пояснение сохранится только с отметкой<textarea data-rule-note="'+index+'" maxlength="500"'+(item.acknowledged?'':' disabled')+'>'+escape(item.note)+'</textarea></label>':item.note?'<p class="small">'+escape(item.note)+'</p>':'')+'</div>';
    }).join('');
    if (!editable && items.every(item => item.acknowledged)) return '<details class="rule-warnings"><summary>Согласованные отклонения: '+items.length+'</summary>'+rows+'</details>';
    return '<section class="panel rule-warnings" aria-label="Отклонения от правил"><h3>Личные значения</h3><p>Правила предупреждают об отличиях. Подтверждение мастера не требуется для сохранения.</p>'+rows+'</section>';
  }
  function featSpellWarnings(level,schools,spell) {
    if(!spell)return ['unavailable'];
    return [ ...(spell.level!==level?['level']:[]), ...(schools&&!schools.includes(spell.school)?['school']:[]) ];
  }
  const adeptSpellWarnings=(schools,spell)=>featSpellWarnings(2,schools,spell);
  const dragonbornBreathRule = Object.freeze({
    source:'phb-2014-dragonborn',
    featId:'legacy:2014:mechanic:feat-dragon-fear',
    maximum:1,
    recovery:Object.freeze(['short-rest','long-rest']),
  });
  function dragonbornBreathCounter(sheet) {
    const binding=sheet?.dragonbornBreath;
    return binding?.source===dragonbornBreathRule.source
      ?sheet.counters.find(row=>row.id===binding.counterId)??null:null;
  }
  function validateDragonbornBreath(value, counters) {
    if (!exact(value, ['source', 'counterId']) || value.source !== dragonbornBreathRule.source ||
        typeof value.counterId !== 'string' || !counters.some(counter => counter.id === value.counterId)) {
      throw Error('Оружие дыхания требует подтверждённого источника Книги игрока 2014 и существующего счётчика.');
    }
    return { source: value.source, counterId: value.counterId };
  }
  function counterNeedsRecovery(counter) {
    return counter?.current!=null&&counter.max!=null&&counter.current<counter.max;
  }
  function bindAgreementNotes(root, items) {
    items.forEach((_,index) => {
      const agree = root.querySelector('[data-rule-agree="'+index+'"]');
      const note = root.querySelector('[data-rule-note="'+index+'"]');
      if (!agree || !note) return;
      // Keep the draft intact if the player toggles the checkbox before saving.
      agree.onchange = () => { note.disabled = !agree.checked; };
      agree.onchange();
    });
  }
  function readAcknowledgements(root, items) {
    return items.flatMap((item,index) => root.querySelector('[data-rule-agree="'+index+'"]')?.checked ?
      [acknowledge(item,root.querySelector('[data-rule-note="'+index+'"]')?.value ?? '')] : []);
  }
  return {warnings,limitAgreements,requiresV15,validateAcknowledgements,acknowledge,reconcile,proficiency,spellcastingFacts,adjustCounter,featSpellWarnings,adeptSpellWarnings,counterNeedsRecovery,validateDragonbornBreath,dragonbornBreathRule,dragonbornBreathCounter,render,bindAgreementNotes,readAcknowledgements,maxAcknowledgements};
})();
if (typeof module !== 'undefined') module.exports = SkazProfileRules;
