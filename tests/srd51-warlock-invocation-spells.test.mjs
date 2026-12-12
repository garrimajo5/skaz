import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { invocationDescription } from '../server/class-invocations.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-warlock-invocation-spells.json');
const cards = validateCatalog(pack);
const prefix = 'srd51:2014:mechanic:warlock-invocation-';
const get = id => cards.find(card => card.id === prefix + id);
const query = values => new URLSearchParams(values);

test('SRD 5.1 invocations preserve the at-will and once-per-rest spell sources', () => {
 assert.equal(cards.length, 18);
 const pact = ['bewitching-whispers','dreadful-word','minions-of-chaos','mire-the-mind','sculptor-of-flesh','sign-of-ill-omen','thief-of-five-fates'];
 const waived = ['armor-of-shadows','ascendant-step','fiendish-vigor','misty-visions','otherworldly-leap'];
 const self = waived.filter(id => id !== 'misty-visions');
 const spells = [["armor-of-shadows","mage-armor"],["ascendant-step","levitate"],["beast-speech","speak-with-animals"],["bewitching-whispers","compulsion"],["dreadful-word","confusion"],["eldritch-sight","detect-magic"],["fiendish-vigor","false-life"],["mask-of-many-faces","disguise-self"],["master-of-myriad-forms","alter-self"],["minions-of-chaos","conjure-elemental"],["mire-the-mind","slow"],["misty-visions","silent-image"],["otherworldly-leap","jump"],["sculptor-of-flesh","polymorph"],["sign-of-ill-omen","bestow-curse"],["thief-of-five-fates","bane"],["visions-of-distant-realms","arcane-eye"],["whispers-of-the-grave","speak-with-dead"]];
 for (const [id, spell] of spells) {
  const card = get(id);
  const option = invocationDescription(id);
  assert.deepEqual(card.name, {ru:option.name.slice(0, option.name.lastIndexOf(' / ')), en:option.key});
  assert.equal(new URL(card.source.url).hash, '#page=' + option.sourcePage);
  assert.deepEqual(card.links.filter(link => link.includes(':spell:')), ['srd51:2014:spell:' + spell]);
  assert.equal(card.text.includes('потратив ячейку Магии договора'), pact.includes(id));
  assert.equal(card.text.includes('продолжительный отдых'), pact.includes(id));
  assert.equal(card.text.includes('без расхода ячейки'), !pact.includes(id));
  assert.equal(card.text.includes('и материальных компонентов'), waived.includes(id));
  assert.equal(card.text.includes(' на себя'), self.includes(id));
  if (option.minLevel > 2) assert.match(card.text, new RegExp(`Требование: ${option.minLevel}-й уровень колдуна`));
  else assert.doesNotMatch(card.text, /Требование:/);
 }
 assert.match(get('fiendish-vigor').text, /как заклинание 1-го круга/);
 assert.equal(cards.filter(card => card.text.includes('по желанию')).length, 11);
});

test('Reviewed spell-granting invocations open their related entries without changing a game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 18);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 18);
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
