
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-armorer.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-armorer-' + id);
const table = get('spell-table');
const spellTiers = [
  [3, 'magic-missile', 'thunderwave'],
  [5, 'mirror-image', 'shatter'],
  [9, 'hypnotic-pattern', 'lightning-bolt'],
  [13, 'fire-shield', 'greater-invisibility'],
  [17, 'passwall', 'wall-of-force'],
].map(([tier, ...spells]) => [tier, ...spells.map(spell => 'srd51:2014:spell:' + spell)]);
const spellIds = spellTiers.flatMap(([, ...ids]) => ids).sort();

test('2014 Armorer grants tools and heavy armor and prepares the five exact SRD pairs', () => {
  const bundle = bundledCatalog().bundle;
  assert.equal(cards.length, 8);
  assert.deepEqual(table.links.filter(id => id.includes(':spell:')), spellIds);
  const rows = table.text.split('\n').filter(line => /^\d+ \//.test(line));
  for (const [i, [tier, ...ids]] of spellTiers.entries()) {
    assert.ok(rows[i].startsWith(tier + ' / '));
    for (const id of ids) {
      const spell = bundle.entries.find(entry => entry.id === id);
      assert.equal(spell.spell.level, i + 1);
      assert.ok(rows[i].toLowerCase().includes(spell.name.ru.toLowerCase()), spell.name.ru);
    }
  }
  assert.match(table.text, /всегда подготовленными.*заклинания изобретателя сверх обычного числа/);
  assert.match(get('specialty').text, /владение тяжёлыми доспехами и инструментами кузнеца.*другой набор ремесленника/);
});

test('2014 Arcane Armor preserves both distinct models, their costs, temporary hits and switch timing', () => {
  const armor = get('arcane-armor').text;
  assert.match(armor, /надетый доспех в мистический действием, держа инструменты кузнеца.*Пока доспех надет.*не действует его требование к Силе.*Надетый доспех служит фокусом.*против твоей воли.*замены отсутствующих конечностей работают как обычные конечности/);
  assert.match(armor, /Шлем.*бонусным действием.*весь доспех.*одним действием/);
  assert.match(armor, /наденешь другой доспех или умрёшь.*«Страж» или «Лазутчик».*Интеллект вместо Силы или Ловкости.*в конце короткого или продолжительного отдыха.*держишь инструменты кузнеца/i);
  const guardian = get('guardian').text;
  assert.match(guardian, /в этой руке ничего нет.*1к8 урона громом.*до начала твоего следующего хода.*помеху.*кроме тебя/i);
  assert.match(guardian, /бонусным действием.*равном уровню изобретателя, взамен имеющихся временных хитов.*снятии доспеха эти хиты теряются.*равно твоему бонусу мастерства.*Продолжительный отдых/);
  const infiltrator = get('infiltrator').text;
  assert.match(infiltrator, /кулаке или на груди.*90\/300 футов.*1к6.*Один раз в каждый свой ход.*ещё 1к6.*по существу/);
  assert.match(infiltrator, /ходьбы увеличивается на 5 футов.*преимущество.*Скрытность.*помеху.*взаимно погашаются/);
});

test('2014 Armorer advancement keeps the exact triggers and model-specific effects at 5, 9 and 15', () => {
  assert.match(get('extra-attack').text, /5-го уровня.*действием Атака в свой ход.*две атаки.*не складываются/);
  assert.match(get('armor-modifications').text, /9-го уровня.*нагрудник, ботинки, шлем и специальное оружие.*одну подходящую инфузию.*смене модели инфузии сохраняются/);
  assert.match(get('armor-modifications').text, /Предел активных насыщенных предметов повышается на два.*Каждое используемое дополнительное место.*только частью твоего Мистического доспеха/);
  const perfect = get('perfected-armor').text;
  assert.match(perfect, /15-м уровне/);
  assert.match(perfect, /Огромного или меньшего.*ход в пределах 30 футов.*реакцией.*Силы против СЛ.*по прямой к себе.*до 25 футов в свободное пространство.*в пределах 5 футов.*той же реакцией.*бонусу мастерства.*Продолжительный отдых/);
  assert.match(perfect, /Метатель молний причинил урон электричеством.*до начала твоего следующего хода.*тусклый свет на 5 футов.*с помехой атакует тебя.*Следующий бросок атаки по светящемуся существу.*преимущество.*1к6 урона электричеством/);
});

test('readable Armorer cards and the fourth specialty filter use exact links with repeatable installation', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const state = store.read();
  const preview = store.catalog.importEntries(pack, { withBundledLinks: true });
  assert.equal(preview.applied, false);
  assert.equal(preview.added, cards.length + preview.bundledLinks.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, preview.added);
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 0);
  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const search = store.catalog.search(new URLSearchParams({ kind: card.kind, q }));
      assert.ok(search.entries.some(result => result.id === card.id), q);
    }
    const { entry, related } = store.catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
  }
  const filters = store.catalog.coverage().filters.spellSubclasses.filter(option => option.classId === 'artificer');
  assert.deepEqual(filters.map(({ id }) => id).sort(), ['artificer-alchemist','artificer-armorer','artificer-artillerist','artificer-battle-smith']);
  const params = { kind: 'spell', spellClass: 'artificer', spellSubclass: 'artificer-armorer' };
  const full = store.catalog.search(new URLSearchParams(params));
  assert.deepEqual(full.entries.map(({ id }) => id).sort(), spellIds);
  const fourth = store.catalog.search(new URLSearchParams({ ...params, level: '4' }));
  assert.deepEqual(fourth.entries.map(({ id }) => id).sort(), spellTiers[3].slice(1).sort());
  assert.deepEqual(store.read(), state);
});
