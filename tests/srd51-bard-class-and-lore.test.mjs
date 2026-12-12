import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-bard-class-and-lore.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:bard-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the Bard reference keeps the 2014 class table, spellcasting and starting choices', () => {
 const bard = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'bard');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line));
 assert.equal(rows.length, 20);
 assert.deepEqual(rows.map(row => row.split(' / ').slice(0,5)), bard.levels.map(({ level, proficiency, cantrips, spellsKnown, spellSlots }) => [
  String(level), '+' + proficiency, String(cantrips), String(spellsKnown), spellSlots.join(', '),
 ]));
 assert.match(rows[4], /Бардовское вдохновение \(к8\).*Источник вдохновения/);
 assert.match(rows[16], /Песнь отдыха \(к12\)/);
 assert.match(text('class'), /Ловкости и Харизмы.*любые три навыка/);
 assert.match(text('class'), /рапиру, длинный меч или простое оружие.*набор дипломата или набор артиста.*лютню или другой музыкальный инструмент/);
 assert.match(text('spellcasting'), /два заговора и четыре заклинания 1-го круга/);
 assert.match(text('spellcasting'), /заменить одно известное заклинание барда.*При изучении и при замене.*из списка барда, круг которого доступен по таблице барда.*общие ячейки мультикласса не открывают этот круг/);
 assert.match(text('spellcasting'), /Известное заклинание барда с меткой ритуала.*музыкальный инструмент/);
});

test('Bard Inspiration, rests, reactions and knowledge keep separate triggers', () => {
 assert.match(text('inspiration'), /Бонусным действием на своём ходу.*другое существо.*слышит.*60 футов/);
 assert.match(text('inspiration'), /10 минут.*один раз.*проверке характеристики, броску атаки или спасброску.*после броска к20.*не объявил успех или провал/);
 assert.match(text('inspiration'), /модификатору Харизмы, минимум одно.*к6, к8, к10 и к12/s);
 assert.match(text('song-of-rest'), /коротком отдыхе.*слышат.*потратив одну или больше Костей Хитов.*1к6.*1к8.*1к10.*1к12/);
 assert.match(text('jack-of-all-trades'), /половину бонуса мастерства с округлением вниз.*если.*ещё не учтён/);
 assert.match(text('countercharm'), /действием.*до конца своего следующего хода.*30 футов.*испуга и очарования.*слышать исполнение/);
 assert.match(text('magical-secrets'), /10-м, 14-м и 18-м.*два заклинания.*входят в число известных/);
 assert.match(text('superior-inspiration'), /при броске инициативы.*не осталось применений.*восстанови одно/);
});

test('Lore references retain timing, immunity and the additional spell allotment', () => {
 const lore = read('srd51-subclass-reference.json').subclasses.find(({ id }) => id === 'bard-lore');
 assert.equal(get('lore-college').name.ru,lore.name);
 for (const [id,feature] of ['lore-bonus-proficiencies','cutting-words','lore-additional-magical-secrets','peerless-skill'].map((id,index)=>[id,lore.features[index]])) {
  const card=get(id);
  assert.ok(card.name.ru.startsWith(feature.name));
  assert.ok(card.source.url.endsWith('#page='+feature.sourcePage));
  assert.ok(get('lore-college').links.includes(card.id));
  assert.ok(card.links.includes(get('lore-college').id));
 }
 assert.match(text('cutting-words'), /видимое.*60 футов.*бросок атаки, проверку характеристики или бросок урона.*реакцией/);
 assert.match(text('cutting-words'), /пока мастер не объявил исход атаки или проверки либо пока существо не нанесло урон.*не слышит.*невосприимчиво к очарованию/);
 assert.match(text('lore-additional-magical-secrets'), /На 6-м уровне.*два заклинания любого класса.*не входят в обычное число/);
 assert.match(text('peerless-skill'), /при своей проверке характеристики.*после броска проверки, пока мастер не объявил успех или провал/);
});

test('all reviewed Bard references open by name and ID while preserving the game', t => {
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
  assert.ok(entry, 'No reviewed dependency ' + id);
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
