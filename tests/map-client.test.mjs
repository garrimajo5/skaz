import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const ui = await readFile(new URL('../client/ui.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../client/map.js', import.meta.url), 'utf8');
function harness() {
  let shared = true, conflict = false; let key = 'first'; const handlers = {}, tasks = [], requests = [], edits = [];
  const region = { querySelector: () => null, innerHTML: '', setAttribute() {}, focus() {}, focus() {}, scrollIntoView() {} };
  const context = vm.createContext({ queueMicrotask: fn => tasks.push(fn), document: { addEventListener: (name,fn) => handlers[name] = fn, getElementById: () => region, querySelector: () => region }, SkazStorage: { access: () => ({shared}), can: () => shared, resourceConflictInContext: () => conflict, snapshotKey: () => key, contextKey: () => key.split(':')[0], placesData: () => new Promise((resolve,reject) => requests.push({ resolve,reject })), editPlace: p => edits.push(p) } });
  vm.runInContext(ui, context);
  vm.runInContext(source, context);
  return { region, tasks, requests, edits, view: () => vm.runInContext('SkazMap.view()',context), setKey: value => key = value, setShared: value => shared = value, setConflict: value => conflict = value,
    update: settled => vm.runInContext('SkazMap.updateResources({querySelector:()=>true,querySelectorAll:()=>[]},'+settled+')',context),
    click: (id, dataset = {}) => handlers.click({ target: { closest: () => ({ id, dataset }) } }),
    search: (q, visited = 'all') => handlers.submit({ target: { id: 'map-search', elements: { q: { value: q }, visited: { value: visited } } }, preventDefault() {} }) };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const place = (i = 0) => ({ id: 'place-' + i, title: 'Место ' + i, description: i === 0 ? '<img src=x onerror=alert(1)>' : 'Следопыт', x: 25, y: 70, visited: i % 2 === 0 });

test('an open map keeps its results during a conflict and refreshes on confirmed revision',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({places:[place(0),place(1)]});await settle();
 h.setKey('first:pending');h.setShared(false);
 assert.equal(h.update(false),true);
 h.setConflict(true);
 assert.equal(h.update(true),true);
 h.search('Место 1');
 assert.match(h.region.innerHTML,/Место 1/);
 assert.doesNotMatch(h.region.innerHTML,/Место 0/);
 const visible=h.region.innerHTML;
 h.setConflict(true);
 assert.equal(h.update(true),true);
 assert.equal(h.requests.length,1);
 assert.equal(h.region.innerHTML,visible);
 h.setConflict(false);h.setShared(true);h.setKey('first:confirmed');
 assert.equal(h.update(true),true);
 assert.equal(h.requests.length,2);
 h.requests[1].resolve({places:[{...place(1),title:'Место 1 · обновлено'}]});await settle();
 assert.match(h.region.innerHTML,/Место 1 · обновлено/);
 h.setKey('other:1');
 assert.equal(h.update(true),false);
});

test('map clears cached places on denial even when a prior conflict used the same key',async()=>{
 for(const priorConflict of [false,true]){
  const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({places:[place(1)]});await settle();
  assert.match(h.region.innerHTML,/Место 1/);
  h.setKey('first:pending');h.setShared(false);
  assert.equal(h.update(false),true);
  if(priorConflict){
   h.setConflict(true);
   assert.equal(h.update(true),true);
   assert.equal(h.requests.length,1);
   assert.match(h.region.innerHTML,/Место 1/);
   h.setConflict(false);
  }
  assert.equal(h.update(true),true);
  assert.equal(h.requests.length,2);
  h.requests[1].reject(new Error('Нет доступа'));await settle();
  assert.doesNotMatch(h.region.innerHTML,/Место 1/);
  assert.match(h.region.innerHTML,/Нет доступа/);
 }
});
test('map filters notes and visited places, paginates and escapes personal text', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.requests[0].resolve({ places: Array.from({ length: 25 }, (_,i) => place(i)) }); await settle();
  assert.match(h.region.innerHTML, /1–20 из 25/); h.click('map-next'); assert.match(h.region.innerHTML, /21–25 из 25/);
  h.search('следопыт', 'yes'); assert.match(h.region.innerHTML, /1–12 из 12/);
  h.search('img'); h.click('', { mapSelect: 'place-0' }); assert.match(h.region.innerHTML, /&lt;img/); assert.doesNotMatch(h.region.innerHTML, /<img/);
  h.click('', { mapEdit: 'place-0' }); assert.equal(h.edits[0].id, 'place-0');
  h.search('missing'); assert.match(h.region.innerHTML, /Места не найдены/);
});

test('late map response from another campaign cannot replace new map or edit it', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.setKey('second'); h.view(); h.tasks.shift()();
  h.requests[1].resolve({ places: [{ ...place(1), title: 'New campaign' }] }); await settle(); const current = h.region.innerHTML;
  h.requests[0].resolve({ places: [place()] }); await settle(); assert.equal(h.region.innerHTML, current);
  h.setKey('third'); h.click('', { mapEdit: 'place-1' }); assert.equal(h.edits.length, 0);
});

test('map offers retry on error and a distinct empty state', async () => {
  const h = harness(); h.view(); h.tasks.shift()(); h.requests[0].reject(new Error('offline')); await settle();
  assert.match(h.region.innerHTML, /Карта недоступна/); h.click('map-retry'); h.click('map-retry'); assert.equal(h.requests.length,2); h.requests[1].resolve({ places: [] }); await settle();
  assert.match(h.region.innerHTML, /Начни свою карту/); h.click('new-place'); assert.equal(h.edits.length, 1);
});

test('map first action uses the existing editor only for an empty writable section', async () => {
  const h=harness(); h.view(); h.tasks.shift()(); h.requests[0].resolve({places:[]}); await settle();
  assert.match(h.region.innerHTML,/Добавить первое место/);
  h.click('new-place-empty'); assert.deepEqual(h.edits,[undefined]);
  h.setKey('another'); h.click('new-place-empty'); assert.equal(h.edits.length,1);

  const readOnly=harness(); readOnly.setShared(false);
  readOnly.view(); readOnly.tasks.shift()(); readOnly.requests[0].resolve({places:[]}); await settle();
  assert.doesNotMatch(readOnly.region.innerHTML,/Добавить первое место/);
  readOnly.click('new-place-empty'); assert.equal(readOnly.edits.length,0);

  const filtered=harness();
  filtered.view(); filtered.tasks.shift()(); filtered.requests[0].resolve({places:[place()]}); await settle();
  filtered.search('Синтетическое несовпадение');
  assert.match(filtered.region.innerHTML,/не найдены/);
  assert.doesNotMatch(filtered.region.innerHTML,/Добавить первое место/);
});
