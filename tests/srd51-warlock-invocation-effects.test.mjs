import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { invocationDescription, invocationEligibility } from '../server/class-invocations.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-warlock-invocation-effects.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:warlock-';
const get = id => cards.find(card => card.id === root + 'invocation-' + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the SRD 5.1 invocation index links the same 32 entries used for advancement', () => {
 assert.equal(cards.length, 14);
 const index = get('index');
 const options = invocationEligibility({ warlockLevel: 20, hasEldritchBlast: true });
 const grants = validateCatalog(read('srd51-warlock-invocation-spells.json'));
 const ritual = validateCatalog(read('srd51-warlock-pact-boons.json')).find(card => card.id === root + 'book-of-ancient-secrets');
 const reference = [...cards.filter(card => card.id !== index.id), ...grants, ritual];
 assert.equal(reference.length, 32);
 assert.equal(new Set(reference.map(card => card.id)).size, 32);
 assert.deepEqual(reference.map(card => card.name.en).sort(), options.map(option => option.key).sort());
 assert.deepEqual(index.links, [root+'eldritch-invocations', root+'level-progression', ...reference.map(card => card.id)].sort());
 for (const card of cards.filter(card => card.id !== index.id)) {
  const option = invocationDescription(card.id.slice((root + 'invocation-').length));
  assert.equal(card.name.ru, option.name.slice(0, option.name.lastIndexOf(' / ')));
  assert.equal(new URL(card.source.url).hash, '#page=' + option.sourcePage);
  assert.ok(card.links.includes(index.id));
 }
});

test('invocation reference boundaries preserve actions, saves, targets and senses', () => {
 assert.match(text('agonizing-blast'), /Мистический заряд.*модификатор Харизмы/s);
 assert.match(text('eldritch-spear'), /300 футов/);
 assert.match(text('repelling-blast'), /попадаешь.*до 10 футов по прямой от себя/);
 assert.match(text('chains-of-carceri'), /15-й уровень колдуна и Договор цепи/);
 assert.match(text('chains-of-carceri'), /небожителем, исчадием или элементалем.*то же существо.*продолжительного отдыха/);
 assert.match(text('devils-sight'), /включая магическую.*120 футов/);
 assert.match(text('gaze-of-two-minds'), /согласного гуманоидного существа.*одном плане/s);
 assert.match(text('gaze-of-two-minds'), /ослеплён и оглох/);
 assert.match(text('lifedrinker'), /попадаешь по существу оружием договора.*некротический.*минимум 1/);
 assert.match(text('one-with-shadows'), /тусклого света или темноты.*переместишься.*действие.*реакцию/);
 assert.match(text('thirsting-blade'), /на своём ходу.*действие Атака.*оружием договора дважды/);
 assert.match(text('voice-of-the-chain-master'), /на одном плане.*говорить через фамильяра своим голосом/);
 assert.match(text('witch-sight'), /перевёртыша.*Иллюзии или Преобразования.*30 футов.*прямой видимости/);
});

test('Reviewed invocation effects and index open their related entries without changing a game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const supplied = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplements = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (supplied.has(id)) continue;
  const entry = supplements.get(id);
  assert.ok(entry, 'No reviewed dependency '+id);
  supplied.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 14);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 14);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: card.kind, q })).entries.filter(({ id }) => id === card.id);
   assert.deepEqual(matches, [card]);
  }
  const { entry, related } = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(entry, card);
  assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
 }
 assert.deepEqual(store.read(), before);
});
