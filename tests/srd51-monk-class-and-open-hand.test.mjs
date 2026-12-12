import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-monk-class-and-open-hand.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:monk-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Monk reference preserves 20 levels and the limits of Martial Arts and ki', () => {
 const monk=read('srd51-class-progression.json').classes.find(({slug})=>slug==='monk');
 const rows=text('level-progression').split('\n').filter(line=>/^\d+ \/ /.test(line));
 assert.equal(rows.length,20);
 assert.deepEqual(rows.map(row=>row.split(' / ').slice(0,5)),monk.levels.map(({level,proficiency,martialArts,kiPoints,unarmoredMovement})=>[
  String(level),'+'+proficiency,martialArts.replace('d','к'),kiPoints?String(kiPoints):'—',unarmoredMovement?'+'+unarmoredMovement:'—',
 ]));
 assert.match(text('martial-arts'),/короткие мечи и простое рукопашное оружие без свойств «двуручное» и «тяжёлое»/);
 assert.match(text('martial-arts'),/без оружия или держишь только оружие монаха.*не носишь доспех и не держишь щит, доступны все три преимущества.*Ловкость вместо Силы/is);
 assert.match(text('martial-arts'), /фиксированный базовый урон безоружного удара или обычную кость урона оружия монаха.*сохраняя соответствующий модификатор/);
 assert.match(text('ki'),/короткого или продолжительного отдыха.*30 минут.*8 \+ бонус мастерства \+ модификатор Мудрости/);
 assert.match(text('flurry-of-blows'),/Сразу после действия «Атака» на своём ходу.*1 очко ци.*два безоружных удара/);
 assert.match(text('step-of-the-wind'),/Отход или Рывок.*дистанция прыжка удваивается/);
});

test('the Monk reference keeps reaction, turn and resource boundaries', () => {
 assert.match(text('deflect-missiles'),/дальнобойной атакой категории «атака оружием».*метательным оружием.*реакцией.*1к10 \+ модификатор Ловкости \+ уровень монаха.*урон стал равен 0.*свободной руки/);
 assert.match(text('deflect-missiles'),/рамках этой же реакции.*1 очко ци.*бонус мастерства.*Дистанция 20\/60 футов/);
 assert.match(text('stunning-strike'),/в том числе безоружным ударом.*1 очко ци.*спасбросок Телосложения.*конца твоего следующего хода/);
 assert.match(text('diamond-soul'),/владение всеми спасбросками.*провалил.*1 очко ци.*использовать второй результат/);
 assert.match(text('empty-body'),/4 очка ци.*невидимым на 1 минуту.*кроме урона силовым полем.*8 очков ци.*без материальных компонентов.*других существ.*нельзя/);
 assert.match(text('perfect-self'),/при броске инициативы.*не осталось очков ци.*восстанови 4/);
});

test('all four Open Hand features preserve selection, immunity and expiration conditions', () => {
 const tradition=read('srd51-subclass-reference.json').subclasses.find(({id})=>id==='monk-open-hand');
 const ids=['open-hand-technique','wholeness-of-body','tranquility','quivering-palm'];
 assert.equal(get('open-hand').name.ru,tradition.name);
 for(const [index,id] of ids.entries()){
  const entry=get(id);
  assert.equal(entry.name.ru,tradition.features[index].name);
  assert.ok(get('open-hand').links.includes(entry.id));
  assert.ok(entry.links.includes(get('open-hand').id));
 }
 assert.match(text('open-hand-technique'),/одной из атак Шквала ударов.*один эффект.*Ловкости.*Силы.*при провале которого можешь оттолкнуть.*15 футов.*запрет реакций/);
 assert.match(text('wholeness-of-body'),/действием.*утроенному уровню монаха.*продолжительного отдыха/);
 assert.match(text('tranquility'),/по завершении продолжительного отдыха.*до начала следующего продолжительного отдыха.*может закончиться раньше/);
 assert.match(text('quivering-palm'),/попадания безоружным ударом.*3 очка ци.*дней, равное уровню монаха.*одном плане.*Телосложения.*до 0.*10к10/);
 assert.match(text('quivering-palm'),/только одно существо.*безвредно, без действия/);
});

test('all reviewed Monk references open by name and ID while preserving the game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 29);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 29);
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
