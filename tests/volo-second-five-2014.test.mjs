import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-volo-second-five.json');
const cards = validateCatalog(pack);
const [firbolg, kenku, lizardfolk, tabaxi, triton] = cards;

test('five Volo references preserve the distinctions in the original printing and errata', () => {
  const sources = read('race-publication-identity-evidence-2014.json').records;
  assert.deepEqual(cards.map(({ source }) => source.version.match(/с\. ([\d–]+)/)[1]), ['107', '111', '113', '115', '117–118']);
  for (const card of cards) {
    const source = sources.find(({ name, publication }) => name === card.name.en && publication.startsWith('Volo'));
    assert.equal(card.source.url, source.url);
    assert.ok(card.source.version.includes('эррата v3.0'));
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset, '5e-2014');
    assert.ok(card.links.includes(card.id.replace(':volo-', ':motm-')));
  }

  assert.match(firbolg.text, /оба используют Мудрость.*одно отдельное применение до короткого или продолжительного отдыха.*до 3 футов ниже/);
  assert.match(firbolg.text, /бросаешь урон или вынуждаешь другого сделать спасбросок.*Повтор доступен после короткого или продолжительного отдыха/);
  assert.match(kenku.text, /подделки или изготовления копии.*преимущество.*двумя навыками из четырёх/);
  assert.match(kenku.text, /проверку Мудрости \(Проницательность\) против твоей проверки Харизмы \(Обман\).*говоришь только с помощью подражания/);
  assert.match(lizardfolk.text, /Укус считается природным оружием, которым можно наносить безоружные удары.*1к6 \+ модификатор Силы колющего урона/);
  assert.match(lizardfolk.text, /временные хиты, равные модификатору Телосложения, минимум 1.*Попадание расходует применение до короткого или продолжительного отдыха.*Промах оставляет его доступным/);
  assert.match(lizardfolk.text, /За короткий отдых.*щит, дубинку, метательное копьё, 1к4 дротика или 1к4 иглы.*кость и шкура.*Маленького размера или крупнее/);
  assert.match(tabaxi.text, /ходьбы 30 футов, лазания 20 футов/);
  assert.match(tabaxi.text, /свой ход в бою.*до конца хода.*с перемещением 0 футов/);
  assert.match(tabaxi.text, /Когти считаются природным оружием, которым можно наносить безоружные удары.*1к4 \+ модификатор Силы рубящего урона/);
  assert.match(triton.text, /«Туманное облако», с 3-го уровня — «Порыв ветра», с 5-го — «Водяную стену».*Каждое заклинание.*один раз до продолжительного отдыха/);
  assert.match(triton.text, /зверям, способным дышать водой.*тёмное зрение 60 футов и сопротивление холоду/);
  assert.ok(triton.links.includes('eepc:2014:spell:wall-of-water'));
  assert.ok(!triton.links.includes('srd51:2014:spell:water-walk'));
});

test('Volo and MotM coexist with actual spell and equipment links, without writing the game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const feat = read('legacy-2014-setting-feats.json').entries.find(({ id }) =>
    id === 'legacy:2014:mechanic:feat-svirfneblin-magic');
  store.catalog.importEntries({ schemaVersion: 1, entries: [feat] }, { apply: true });
  for (const name of ['eepc-other-ancestries', 'motm-ancestry-versions', 'motm-second-five']) {
    store.catalog.importEntries(read('legacy-2014-'+name+'.json'), { apply: true, withBundledLinks: true });
  }
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  const oldMonster = lookup('srd51:2014:monster:lizardfolk');
  const before = store.read();
  const added = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(added.added - added.bundledLinks.length, cards.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, cards.length);
  for (const card of cards) {
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id), card.links);
    const results = store.catalog.search(new URLSearchParams({
      kind: 'mechanic', mechanicCategory: 'exploration', q: card.name.en
    })).entries;
    const relevant = results.filter(({ name }) => name.en === card.name.en);
    assert.deepEqual(relevant.map(({ id }) => id).sort(), [
      card.id.replace(':volo-', ':motm-'), card.id
    ]);
  }
  assert.equal(lookup('eepc:2014:spell:wall-of-water').entry.name.en, 'Wall of Water');
  assert.equal(lookup('srd51:2014:spell:water-walk').entry.name.en, 'Water Walk');
  assert.equal(lookup('srd51:2014:item:shield').entry.kind, 'item');
  const monsters = store.catalog.search(new URLSearchParams({ kind: 'monster', q: 'Lizardfolk' })).entries;
  assert.ok(monsters.some(({ id }) => id === oldMonster.entry.id));
  assert.ok(monsters.every(({ kind }) => kind === 'monster'));
  assert.deepEqual(lookup(oldMonster.entry.id), oldMonster);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
