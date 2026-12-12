import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-kobold-orc-editions.json');
const cards = validateCatalog(pack);
const [motmKobold, motmOrc, voloKobold, voloOrc] = cards;

test('each kobold and orc publication keeps its own action, target, recovery and errata', () => {
  const sources = read('race-publication-identity-evidence-2014.json').records;
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. (\d+)/)[1]), ['25', '28', '119', '120']);
  for (const [index, card] of cards.entries()) {
    const isMotm = index < 2;
    const source = sources.find(({ name, publication }) => name === card.name.en &&
      publication.startsWith(isMotm ? 'Mordenkainen' : 'Volo'));
    assert.equal(card.source.url, source.url);
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset, '5e-2014');
    assert.ok(card.links.includes(cards[(index + 2) % 4].id));
    assert.equal(card.links.includes('legacy:2014:mechanic:motm-ancestry-defaults'), isMotm);
  }

  assert.match(motmKobold.text, /Бонусным действием.*10 футов.*до начала твоего следующего хода.*ты и твои союзники.*слышал крик/i);
  assert.match(motmKobold.text, /число применений равно бонусу мастерства.*после продолжительного отдыха/i);
  assert.match(motmKobold.text, /одно наследие.*Магия, Анализ, Медицина, Ловкость рук или Выживание.*избежать или снять.*«Испуг».*списка чародея.*Интеллект, Мудрость или Харизму/i);
  assert.match(voloKobold.text, /Ловкость \+2.*штрафа к Силе нет/);
  assert.match(voloKobold.text, /Действием в свой ход.*до конца твоего следующего хода союзники.*10 футов.*тебя видят.*после короткого или продолжительного отдыха/i);
  assert.match(voloKobold.text, /союзник.*в пределах 5 футов.*не находится в состоянии «Недееспособность».*Прямой солнечный свет.*помеху/);

  assert.match(motmOrc.text, /бонусным действием.*«Рывок».*временные хиты, равные бонусу мастерства.*Число применений тоже равно бонусу мастерства/);
  assert.match(motmOrc.text, /хиты опустились до 0 и ты не погиб сразу.*1 хитом.*после продолжительного отдыха/);
  assert.match(voloOrc.text, /Сила \+2, Телосложение \+1.*штрафа к Интеллекту нет/);
  assert.match(voloOrc.text, /до своей скорости.*врагу, которого видишь или слышишь.*ближе к врагу/);
  assert.match(voloOrc.text, /двух навыков из семи: Уход за животными, Проницательность, Запугивание, Медицина, Природа, Внимательность и Выживание/);
});

test('both editions and their public rule links coexist with separate monster cards', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({ id }) =>
    id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion: 1, entries: [feat] }, { apply: true });
  for (const name of ['eepc-other-ancestries', 'motm-ancestry-versions']) {
    store.catalog.importEntries(read('legacy-2014-'+name+'.json'), { apply: true, withBundledLinks: true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const monsters = ['kobold', 'orc'].map(slug => lookup('srd51:2014:monster:'+slug));
  const before = store.read();

  const added = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(added.added - added.bundledLinks.length, cards.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, cards.length);
  for (const card of cards) {
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id), card.links);
    const entries = store.catalog.search(new URLSearchParams({
      kind: 'mechanic', mechanicCategory: 'exploration', q: card.name.ru, source: card.source.title
    })).entries;
    assert.ok(entries.some(({ id }) => id === card.id));
  }
  for (const beast of monsters) {
    const { entry } = beast;
    const versions = store.catalog.search(new URLSearchParams({
      kind: 'mechanic', mechanicCategory: 'exploration', q: entry.name.en
    })).entries.filter(({ name }) => name.en === entry.name.en);
    assert.deepEqual(versions.map(({ id }) => id).sort(), cards
      .filter(({ name }) => name.en === entry.name.en).map(({ id }) => id).sort());
    assert.deepEqual(lookup(entry.id), beast);
    const monsterSearch = store.catalog.search(new URLSearchParams({kind:'monster', q: entry.name.en}));
    assert.ok(monsterSearch.entries.some(({ id }) => id === entry.id));
    assert.ok(monsterSearch.entries.every(({ kind }) => kind === 'monster'));
  }
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
