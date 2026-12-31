import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const ui = await readFile(new URL('../client/ui.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../client/quests.js', import.meta.url), 'utf8');
function harness({acceptStep=false}={}) {
  let shared = true; let key = 'first', editable = true, inFlight = false, conflict = false; const handlers = {}, tasks = [], requests = [], edits = [], toggles = [], messages = [];
  const region = { querySelector: () => null, innerHTML: '', setAttribute() {}, focus() {} };
  const context = vm.createContext({ queueMicrotask: fn => tasks.push(fn), toast: msg => messages.push(msg), document: { addEventListener: (name,fn) => handlers[name] = fn, getElementById(id) {
    if (!['quests-next','quests-prev'].includes(id)) return region;
    const match = region.innerHTML.match(new RegExp('id="'+id+'" ([^>]*)>'));
    return match ? { id, disabled: match[1].includes('disabled'), focus() { context.document.activeElement = this; } } : null;
  }, querySelector: () => region }, SkazStorage: { access: () => ({shared}), can: () => shared&&editable, resourceConflictInContext: () => conflict, resourceWriteInFlight: () => inFlight, snapshotKey: () => key, contextKey: () => key.split(':')[0], editable: () => editable, questsData: () => new Promise((resolve,reject) => requests.push({ resolve,reject })), editQuest: p => edits.push(p), setQuestStep: (...args) => { toggles.push(args); if(acceptStep)return Promise.resolve(); editable = false; return Promise.reject(new Error('offline')); } } });
  vm.runInContext(ui, context);
  vm.runInContext(source, context);
  return { active: () => context.document.activeElement, region, tasks, requests, edits, toggles, messages, view: () => vm.runInContext('SkazQuests.view()',context), setKey: value => key = value, setShared: value => shared = value, inFlight: value => inFlight = value, setConflict: value => conflict = value,
    update: settled => vm.runInContext('SkazQuests.updateResources({querySelector:()=>true,querySelectorAll:()=>[]},'+settled+')',context),
    click: (id, dataset = {}) => handlers.click({ target: { closest: () => ({ id, dataset }) } }),
    search: (q, status = 'all') => handlers.submit({ target: { id: 'personal-quest-search', elements: { q: { value: q }, status: { value: status } } }, preventDefault() {} }),
    change: input => handlers.change({ target: input }) };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
test('an open quest list retains ready results through a same-game conflict',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({quests:[quest(1)]});await settle();
 const current=h.region.innerHTML;
 h.setKey('first:pending');h.setShared(false);
 assert.equal(h.update(false),true);
 h.setConflict(true);
 assert.equal(h.update(true),true);
 assert.equal(h.requests.length,1);
 assert.equal(h.region.innerHTML,current);
 h.search('невозможный запрос');
 assert.doesNotMatch(h.region.innerHTML,/personal-quest-card/);
 h.setKey('other:1');assert.equal(h.update(true),false);
});
const quest = (i = 0) => ({ id: 'quest-' + i, title: 'Задание ' + i, description: '<img src=x onerror=alert(1)>', status: i % 2 ? 'completed' : 'active', steps: [{ id: 'step-' + i, title: 'Найти проводника ' + i, done: false }] });

test('quest search belongs to a character and survives a revision within that game',()=>{
  const h=harness();h.view();h.search('Проводник','completed');
  h.setKey('first:2');
  const same=h.view();
  assert.match(same,/value="Проводник"/);
  assert.match(same,/value="completed" selected/);
  h.setKey('second:1');
  assert.doesNotMatch(h.view(),/Проводник|value="completed" selected/);
});

test('quest screen searches steps, filters status, paginates and escapes text', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.requests[0].resolve({ quests: Array.from({length:15},(_,i) => quest(i)) }); await settle();
  assert.match(h.region.innerHTML, /1–12 из 15/); assert.match(h.region.innerHTML, /&lt;img/); assert.doesNotMatch(h.region.innerHTML, /<img/);
  h.click('quests-next'); assert.match(h.region.innerHTML, /13–15 из 15/);
  h.search('проводника', 'active'); assert.match(h.region.innerHTML, /1–8 из 8/);
  h.click('', { personalEdit: 'quest-0' }); assert.equal(h.edits[0].id, 'quest-0');
  h.search('nothing'); assert.match(h.region.innerHTML, /Задания не найдены/);
});

test('quest screen ignores old campaign reads and stale edit clicks', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.setKey('second'); h.view(); h.tasks.shift()();
  h.requests[1].resolve({ quests: [quest(1)] }); await settle(); const current = h.region.innerHTML;
  h.requests[0].resolve({ quests: [quest(0)] }); await settle(); assert.equal(h.region.innerHTML, current);
  h.setKey('third'); h.click('', { personalEdit: 'quest-1' }); assert.equal(h.edits.length, 0);
});

test('an earlier refresh cannot unlock edits or step writes against an obsolete quest', async () => {
  const h = harness();
  h.view(); h.tasks.shift()(); h.requests[0].resolve({quests:[quest()]}); await settle();
  h.setKey('first:1'); h.update(true);
  h.setKey('first:2'); h.update(true);
  h.requests[1].resolve({quests:[quest()]}); await settle();
  h.search('проводника');
  h.click('', {personalEdit:'quest-0'});
  const input = {dataset:{personalStep:'step-0',personalQuest:'quest-0'}, checked:true};
  await h.change(input);
  assert.equal(input.checked,false);
  assert.equal(h.edits.length,0);
  assert.equal(h.toggles.length,0);
  h.requests[2].resolve({quests:[{...quest(),title:'Новое имя'}]}); await settle();
  h.click('', {personalEdit:'quest-0'});
  assert.equal(h.edits[0].title,'Новое имя');
});

test('quick step uses stored quest and snapshot, does not show failed change as saved', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.requests[0].resolve({ quests: [quest()] }); await settle();
  const before = h.region.innerHTML;
  const attributes = new Map();
  const input = {
    dataset: { personalStep: 'step-0', personalQuest: 'quest-0' }, checked: true, disabled: false,
    getAttribute: name => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
  };
  await h.change(input);
  assert.equal(input.checked, false);
  assert.equal(input.disabled, false);
  assert.equal(input.getAttribute('aria-disabled'), 'true');
  assert.equal(h.toggles[0][0].id, 'quest-0'); assert.equal(h.toggles[0][1], 'step-0'); assert.equal(h.toggles[0][2], true); assert.equal(h.toggles[0][3], 'first');
  assert.match(h.messages[0], /offline/);
  assert.equal(h.region.innerHTML, before);
  input.checked = true;
  await h.change(input);
  assert.equal(input.checked, false);
  assert.equal(h.toggles.length, 1);
});

test('confirmed quest step keeps the live card only for an exact match',async()=>{
 for(const acceptStep of [true,false])for(const changed of [false,true]){
  const h=harness({acceptStep});
  h.view();h.tasks.shift()();
  h.requests[0].resolve({quests:[quest(),quest(1)]});await settle();
  const before=h.region.innerHTML;
  const count={textContent:'0/1 этапов'};
  const attrs=new Map();
  const input={
   dataset:{personalStep:'step-0',personalQuest:'quest-0'},checked:true,isConnected:true,
   getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value),removeAttribute:key=>attrs.delete(key),
   closest:()=>({querySelector:()=>count})
  };
  await h.change(input);
  assert.equal(input.checked,false);
  h.setKey('first:updated');
  assert.equal(h.update(true),true);
  const updated=quest();updated.steps[0].done=true;
  const other=quest(1);
  if(changed)other.title='Обновлено в игре';
  h.requests[1].resolve({quests:[updated,other]});await settle();
  if(changed){
   assert.match(h.region.innerHTML,/Обновлено в игре/);
   assert.match(h.region.innerHTML,/1\/1 этапов/);
  }else{
   assert.equal(h.region.innerHTML,before);
   assert.equal(count.textContent,'1/1 этапов');
   assert.equal(input.checked,true);
   assert.equal(attrs.has('aria-disabled'),false);
   h.search('Задание 0','all');
   assert.match(h.region.innerHTML,/1\/1 этапов/);
  }
 }
});

test('quest screen offers retry and creation for an empty campaign', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.requests[0].reject(new Error('offline')); await settle();
  assert.match(h.region.innerHTML, /Задания недоступны/); h.click('quests-retry'); h.click('quests-retry'); assert.equal(h.requests.length,2); h.requests[1].resolve({ quests: [] }); await settle();
  assert.match(h.region.innerHTML, /Первая нить приключения/); h.click('create-personal-quest'); assert.equal(h.edits.length, 1);
});


test('a filtered last page falls back one page without showing unrelated quests', async () => {
  const h = harness();
  const quests = Array.from({length:49}, (_,i) => quest(i));
  h.view(); h.tasks.shift()(); h.requests[0].resolve({quests}); await settle();
  h.search('проводника','active');
  h.click('quests-next'); h.click('quests-next');
  assert.match(h.region.innerHTML,/25–25 из 25/);
  h.setKey('first:1'); h.update(true);
  const revised = quests.map((q,i) => i===48 ? {...q,status:'completed'} : q);
  h.requests[1].resolve({quests:revised}); await settle();
  assert.match(h.region.innerHTML,/13–24 из 24/);
  assert.match(h.region.innerHTML,/data-personal-edit="quest-46"/);
  assert.doesNotMatch(h.region.innerHTML,/data-personal-edit="quest-(47|48)"/);
  h.search('проводника 48','completed');
  assert.match(h.region.innerHTML,/data-personal-edit="quest-48"/);
  assert.equal(h.toggles.length,0);
});

test('quest pagination follows the available direction and ignores a stale campaign click', async () => {
  const h = harness();
  h.view(); h.tasks.shift()();
  h.requests[0].resolve({ quests: Array.from({length:25}, (_,i) => quest(i)) });
  await settle();
  for (const [pressed,focused,range] of [
    ['next','next','13–24'], ['next','prev','25–25'],
    ['prev','prev','13–24'], ['prev','next','1–12']
  ]) {
    const previous = h.active();
    h.click('quests-'+pressed);
    assert.ok(h.region.innerHTML.includes(range+' из 25'));
    assert.notEqual(h.active(),previous);
    assert.equal(h.active().id,'quests-'+focused);
    assert.equal(h.active().disabled,false);
  }
  const last = h.active();
  h.setKey('another:1');
  h.click('quests-next');
  assert.equal(h.active(),last);
  assert.match(h.region.innerHTML,/1–12 из 25/);
});

test('quest page remains selected after a revision update within the same campaign', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); const quests = Array.from({length:15},(_,i) => quest(i));
  h.requests[0].resolve({ quests }); await settle(); h.click('quests-next');
  h.setKey('first:1'); h.view(); h.tasks.shift()(); h.requests[1].resolve({ quests }); await settle();
  assert.match(h.region.innerHTML, /13–15 из 15/);
  h.setKey('second:1'); h.view(); h.tasks.shift()(); h.requests[2].resolve({ quests }); await settle();
  assert.match(h.region.innerHTML, /1–12 из 15/);
});

test('long quest notes expose an escaped full description without requiring editing or a nested text scroller',async()=>{
 const h=harness(),long='Known lead '.repeat(50)+'<script>attack()</script> hidden-tail';h.view();h.tasks.shift()();h.requests[0].resolve({quests:[{...quest(),description:long}]});await settle();
 assert.match(h.region.innerHTML,/<details class="quest-description-full"><summary>Полное описание/);assert.match(h.region.innerHTML,/&lt;script&gt;/);assert.doesNotMatch(h.region.innerHTML,/<script>/);assert.match(h.region.innerHTML,/hidden-tail/);
 h.search('hidden-tail');assert.match(h.region.innerHTML,/1–1 из 1/);assert.equal(h.edits.length,0);assert.equal(h.toggles.length,0);
});

test('quest list waits while entering during a resource write and updates only changed results',async()=>{
  const h=harness();h.inFlight(true);
  assert.match(h.view(),/aria-busy="true"/);
  assert.equal(h.tasks.length,0);
  h.inFlight(false);h.setKey('first:1');assert.equal(h.update(true),true);
  h.requests[0].resolve({quests:[quest()]});await settle();
  let writes=0,html=h.region.innerHTML;
  Object.defineProperty(h.region,'innerHTML',{get:()=>html,set:value=>{html=value;writes++;}});
  h.setKey('first:2');assert.equal(h.update(false),true);assert.equal(h.requests.length,1);
  h.setKey('first:3');assert.equal(h.update(true),true);
  h.requests[1].resolve({quests:[quest()]});await settle();
  assert.equal(writes,0);
  h.setKey('first:4');assert.equal(h.update(true),true);
  h.requests[2].resolve({quests:[{...quest(),title:'A revised search'}]});await settle();
  assert.equal(writes,1);assert.match(html,/A revised search/);
  h.setKey('second:1');assert.equal(h.update(true),false);
});

test('quests first action uses the existing editor only for an empty writable section', async () => {
  const h=harness(); h.view(); h.tasks.shift()(); h.requests[0].resolve({quests:[]}); await settle();
  assert.match(h.region.innerHTML,/Создать первое задание/);
  h.click('create-personal-quest-empty'); assert.deepEqual(h.edits,[undefined]);
  h.setKey('another'); h.click('create-personal-quest-empty'); assert.equal(h.edits.length,1);

  const readOnly=harness(); readOnly.setShared(false);
  readOnly.view(); readOnly.tasks.shift()(); readOnly.requests[0].resolve({quests:[]}); await settle();
  assert.doesNotMatch(readOnly.region.innerHTML,/Создать первое задание/);
  readOnly.click('create-personal-quest-empty'); assert.equal(readOnly.edits.length,0);

  const filtered=harness();
  filtered.view(); filtered.tasks.shift()(); filtered.requests[0].resolve({quests:[quest()]}); await settle();
  filtered.search('Синтетическое несовпадение');
  assert.match(filtered.region.innerHTML,/не найдены/);
  assert.doesNotMatch(filtered.region.innerHTML,/Создать первое задание/);
});
