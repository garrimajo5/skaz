
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-battle-smith.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-battle-smith-' + id);
const table = get('spell-table');
const spellTiers = [
  [3, 'srd51:2014:spell:shield', 'srd51:2014:spell:heroism'],
  [5, 'srd51:2014:spell:branding-smite', 'srd51:2014:spell:warding-bond'],
  [9, 'phb:2014:spell:aura-of-vitality', 'phb:2014:spell:conjure-barrage'],
  [13, 'phb:2014:spell:aura-of-purity', 'srd51:2014:spell:fire-shield'],
  [17, 'phb:2014:spell:banishing-smite', 'srd51:2014:spell:mass-cure-wounds'],
];
const spellIds = spellTiers.flatMap(([, ...ids]) => ids).sort();
const phb = read('phb-2014-spell-summaries-2-5.json').entries;
const phbDependencies = phb.filter(card => spellIds.includes(card.id));

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  return store;
}

test('the 2014 Battle Smith prepares the verified five spell pairs outside the ordinary list', () => {
  const spells = [...bundledCatalog().bundle.entries, ...phb];
  assert.equal(cards.length, 8);
  assert.equal(phbDependencies.length, 4);
  assert.deepEqual(table.links.filter(id => id.includes(':spell:')), spellIds);
  const rows = table.text.split('\n').filter(line => /^\d+ \//.test(line));
  for (const [index, [level, ...ids]] of spellTiers.entries()) {
    const pair = ids.map(id => spells.find(spell => spell.id === id));
    assert.deepEqual(pair.map(spell => spell.spell.level), [index + 1, index + 1]);
    assert.ok(rows[index].startsWith(level + ' / '));
    for (const spell of pair) assert.ok(rows[index].toLowerCase().includes(spell.name.ru.toLowerCase()), spell.name.ru);
  }
  assert.match(table.text, /всегда подготовленными.*заклинаниями изобретателя.*сверх обычного числа/);
  assert.match(get('specialty').text, /владение инструментами кузнеца.*другим набором ремесленных инструментов/);
  assert.match(get('battle-ready').text, /владеешь воинским оружием.*броска атаки и урона магическим оружием.*Интеллекта/);
});

test('Steel Defender keeps independent movement and reaction, and distinguishes repair, Mending and revival', () => {
  const tactics = get('steel-defender').text;
  const stats = get('steel-defender-stat-block');
  assert.match(tactics, /делит твою инициативу и ходит сразу после тебя.*реакцию он может самостоятельно.*Уклонение.*бонусным действием.*Пока ты недееспособен/);
  assert.match(tactics, /«Починка» восстанавливает ему 2к6 хитов/);
  assert.match(tactics, /не больше часа.*5 футов.*действие и инструменты кузнеца.*ячейку 1-го круга или выше.*Через минуту.*полными хитами/);
  assert.match(tactics, /В конце продолжительного отдыха.*Прежний при замене погибает.*если погибаешь ты/);
  assert.match(stats.text, /КД 15.*Скорость 40 футов.*2 \+ модификатор Интеллекта создателя \+ 5 × его уровень изобретателя.*БМ создателя/);
  assert.match(stats.text, /Сила 14, Ловкость 12, Телосложение 14, Интеллект 4, Мудрость 10, Харизма 6/);
  assert.match(stats.text, /Модификатором Интеллекта \+3 у защитника 20 хитов/i);
  assert.match(stats.text, /видимой цели в пределах 5 футов.*модификатор атаки заклинанием создателя.*1к8 \+ БМ/);
  assert.match(stats.text, /трёх раз в день.*2к8 \+ БМ.*себе, одному конструкту либо одному предмету/);
  assert.match(stats.text, /Реакцией даёт помеху.*атакующего в пределах 5 футов.*другое существо/);
  assert.equal(stats.monster, undefined);
});

test('the 5th, 9th and 15th level Battle Smith rules retain their triggers, limits and scaling', () => {
  assert.match(get('extra-attack').text, /5-го уровня.*действием Атака в свой ход.*две атаки.*разных классов не складываются/);
  const jolt = get('arcane-jolt').text;
  assert.match(jolt, /9-го уровня.*попадание своим магическим оружием.*попадание Стального защитника.*один эффект.*2к6.*2к6.*30 футов от поражённой цели/);
  assert.match(jolt, /модификатору Интеллекта, минимум одно.*один раз за ход.*Продолжительный отдых/);
  assert.match(get('improved-defender').text, /15-м уровне.*4к6.*4к6.*\+2 к КД.*«Отражение атаки».*1к4 \+ модификатор Интеллекта/);
});

test('all eight cards and their related entries are readable in both languages and the filter uses the same ten verified links', t => {
  const store = fixture(t);
  const state = store.read();
  const preview = store.catalog.importEntries(pack, { withBundledLinks: true });
  assert.equal(preview.applied, false);
  assert.equal(preview.added, cards.length + preview.bundledLinks.length);
  assert.ok(phbDependencies.every(card => preview.bundledLinks.includes(card.id)));
  const applied = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(applied.added, preview.added);
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 0);
  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const result = store.catalog.search(new URLSearchParams({ kind: card.kind, q }));
      assert.ok(result.entries.some(entry => entry.id === card.id), q);
    }
    const { entry, related } = store.catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  const options = { kind: 'spell', spellClass: 'artificer', spellSubclass: 'artificer-battle-smith' };
  const full = store.catalog.search(new URLSearchParams(options));
  assert.deepEqual(full.entries.map(({ id }) => id).sort(), spellIds);
  const level3 = store.catalog.search(new URLSearchParams({ ...options, level: '3' }));
  assert.deepEqual(level3.entries.map(({ id }) => id).sort(), spellTiers[2].slice(1).sort());
  assert.deepEqual(store.read(), state);
});

test('an edited same-ID PHB dependency neither passes the specialty filter nor lets an import write partially', t => {
  const store = fixture(t);
  const known = phbDependencies.find(card => card.id.endsWith(':conjure-barrage'));
  const own = { ...known, text: known.text + ' Ручная заметка.' };
  store.catalog.importEntries({ schemaVersion: 1, entries: [own] }, { apply: true });
  const state = store.read();
  const options = { kind: 'spell', spellClass: 'artificer', spellSubclass: 'artificer-battle-smith', q: own.name.en };
  assert.equal(store.catalog.search(new URLSearchParams(options)).total, 0);
  for (const apply of [false, true]) {
    assert.throws(() => store.catalog.importEntries(pack, { apply, withBundledLinks: true }), { status: 409 });
  }
  assert.deepEqual(store.catalog.lookup(new URLSearchParams({ id: own.id })).entry, validateCatalog({ schemaVersion: 1, entries: [own] })[0]);
  const { entries } = store.catalog.search(new URLSearchParams({ kind: 'mechanic', q: get('specialty').name.en }));
  assert.ok(!entries.some(card => card.id === get('specialty').id));
  assert.deepEqual(store.read(), state);
});
