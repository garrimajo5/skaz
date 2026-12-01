import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const dawn = (max, dice) => ({max, recharge: dice + ' израсходованных зарядов ежедневно на рассвете.'});
const records = [
  ['animal-influence', 235, 'rare', false, dawn(3, '1к3')],
  ['djinni-summoning', 235, 'legendary', true],
  ['invisibility', 236, 'legendary', true],
  ['jumping', 236, 'uncommon', true],
  ['shooting-stars', 237, 'very-rare', true, dawn(6, '1к6'), 'На открытом воздухе ночью'],
  ['the-ram', 238, 'rare', true, dawn(3, '1к3')],
  ['three-wishes', 238, 'legendary', false, {max: 3, recharge: 'Восстановление зарядов в SRD 5.1 не предусмотрено.'}],
  ['x-ray-vision', 238, 'rare', true]
].map(([key, page, rarity, attunement, charges, requirement]) => {
  const slug = 'ring-of-' + key;
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  return {slug, page, rarity, attunement, charges, requirement, bundle, entry: bundle.entries[0]};
});
const [animals, djinni, invisibility, jumping, stars, ram, wishes, vision] = records.map(record => record.entry);

test('animal influence and the djinni preserve separate targets, limits and ownership of actions', () => {
  assert.match(animals.text, /носишь его, действием.*1 заряд.*«Дружба с животными» \(СЛ спасброска 13\).*«Ужас» \(СЛ спасброска 13, цели только звери с Интеллектом 3 или ниже\).*«Разговор с животными»/u);
  assert.deepEqual(animals.links, ['animal-friendship', 'fear', 'speak-with-animals'].map(id => 'srd51:2014:spell:' + id));
  assert.match(djinni.text, /носишь его, действием.*командное слово.*конкретного джинна.*Плана Воздуха.*свободное место в пределах 120 футов/u);
  assert.match(djinni.text, /поддерживаешь концентрацию.*не дольше 1 часа.*хиты падают до 0.*возвращается на свой план/u);
  assert.match(djinni.text, /дружелюбен к тебе и спутникам.*команды на любом языке.*Без команды он защищается.*не предпринимает других действий/u);
  assert.match(djinni.text, /После ухода.*24 часа.*Если он погибает, кольцо утрачивает магию/u);
});

test('invisibility, jumping and penetrating vision distinguish timings and restrictions', () => {
  assert.match(invisibility.text, /носишь кольцо.*действием стать невидимым вместе со всем, что носишь и несёшь/u);
  assert.match(invisibility.text, /снять кольцо, атаковать, сотворить заклинание или бонусным действием вновь стать видимым/u);
  assert.match(jumping.text, /по желанию сотворять «Прыжок».*бонусным действием.*только себя/u);
  assert.match(vision.text, /действием произнеси командное слово.*1 минуту в радиусе 30 футов.*прозрачными и пропускают свет/u);
  assert.match(vision.text, /камня до 1 фута.*металла до 1 дюйма.*дерева или земли до 3 футов.*тонкий лист свинца прерывают обзор/u);
  assert.match(vision.text, /при каждом повторном использовании до продолжительного отдыха.*Телосложения СЛ 15.*один уровень истощения/iu);
});

test('shooting stars distinguishes attunement, unlimited spells and three separate charged powers', () => {
  assert.equal(stars.item.attunementRequirement, 'На открытом воздухе ночью');
  assert.match(stars.text, /на открытом воздухе ночью.*в тусклом свете или темноте.*по желанию.*«Пляшущие огоньки» или «Свет».*нужно действие/u);
  assert.match(stars.text, /«Огонь фей»\. Действием потрать 1 заряд/u);
  assert.match(stars.text, /Шаровая молния\. Действием потрать 2 заряда.*от одной до четырёх сфер диаметром 3 фута.*видимое свободное место.*120 футов.*концентрации.*1 минуты.*в радиусе 30 футов/u);
  assert.match(stars.text, /Бонусным действием.*каждую сферу.*до 30 футов.*дальше 120 футов.*другое существо.*в пределах 5 футов.*исчезает.*При провале.*Ловкости СЛ 15/iu);
  const ballDamage = [...stars.text.matchAll(/^(\d) — (\dк\d+)\.$/gmu)].map(([, count, damage]) => [Number(count), damage]);
  assert.deepEqual(ballDamage, [[1, '4к12'], [2, '5к4'], [3, '2к6'], [4, '2к4']]);
  assert.match(stars.text, /Падающие звёзды\. Действием потрать 1–3 заряда.*За каждый заряд.*видимую точку в пределах 60 футов.*в кубе со стороной 15 футов.*Ловкости СЛ 15.*5к4 урона огнём.*половину/u);
});

test('the ram and three wishes preserve distinct charge and effect rules', () => {
  assert.match(ram.text, /носишь кольцо.*действием потратить 1–3 заряда.*дальнобойную атаку заклинанием.*видимому существу в пределах 60 футов.*бонусом \+7.*за каждый заряд.*2к10.*5 футов/u);
  assert.match(ram.text, /потрать от 1 до 3 зарядов.*видимый предмет в пределах 60 футов.*никто не носит и не несёт.*проверку Силы с бонусом \+5 за каждый заряд/u);
  assert.match(wishes.text, /с 3 зарядами.*носишь кольцо.*действием потратить 1 заряд на «Желание».*последнего заряда кольцо теряет магию/u);
  assert.deepEqual(wishes.links, ['srd51:2014:spell:wish']);
});

test('each ring imports once, keeps separate charge pools and restores a nonzero and a spent balance', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    // Djinni was added later and links to the ring being imported by this fixture.
    const djinni = 'srd51:2014:monster:djinni';
    ids.add(djinni);
    const previous = {...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(previous, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 9);

    for (const {slug, bundle: single, entry, page, rarity, attunement, charges, requirement} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [page]}]);
      assert.equal(entry.id, 'srd51:2014:item:' + slug);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type: 'ring', rarity, attunement,
        ...(charges ? {charges} : {}), ...(requirement ? {attunementRequirement: requirement} : {})});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 1);
    assert.ok(store.catalog.lookup(new URLSearchParams({id: djinni})).related
      .some(row => row.id === 'srd51:2014:item:ring-of-djinni-summoning'));
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));

    for (const [ring, initial, expense] of [[stars, 6, 2], [wishes, 1, 1]]) {
      const details = {characterId: before.context.characterId, catalogId: ring.id, unit: 0};
      const command = (operation, amount) => ({...details, mutationId: randomUUID(),
        expectedRevision: store.read().revision, operation, amount});
      store.changeCharges(command('set', initial));
      const spent = command('spend', expense);
      store.changeCharges(spent);
      assert.equal(store.changeCharges(spent).replayed, true);
      assert.deepEqual(store.inventory().entries.find(row => row.catalogId === ring.id).chargeCounts, [initial - expense]);
    }
    assert.equal(store.inventory().entries.find(row => row.catalogId === ram.id).chargeCounts, undefined);
    assert.deepEqual(store.read().state, before.state);

    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});
