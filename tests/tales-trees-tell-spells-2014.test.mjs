import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { openStore } from '../server/store.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const report = read('tales-trees-tell-spell-evidence-2014');
const pack = read('legacy-2014-pixie');
const pixieId = report.innate.pixie.id;
const readEntry = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const search = (catalog, params) => catalog.search(new URLSearchParams(params)).entries;

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const { catalog } = store;
  catalog.installBundled({ version: catalog.previewBundled().version });
  for (const slug of ['phb-2014-low-circle-summaries', 'phb-2014-spell-summaries-2-5']) {
    catalog.importEntries(read(slug), { apply: true });
  }
  return store;
}

test('Tales Trees Tell spell evidence distinguishes the campaign reward and innate magic', t => {
  const { catalog } = fixture(t);
  const old = read('courting-of-fire-spell-evidence-2014');
  assert.equal(report.source.pages, 28);
  assert.match(report.source.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.serviceAndRecovery, { sameAs: old.publication, pages: [4, 5] });
  const services = old.entries.filter(row =>
    row.mentions.some(mention => ['campaign-service', 'campaign-recovery'].includes(mention.context)));
  assert.equal(services.length, 10);
  const { greenHag, pixie } = report.innate;
  assert.equal(greenHag.page, 25);
  assert.equal(greenHag.saveDc, 12);
  assert.equal(greenHag.atWill.length, 3);
  assert.equal(pixie.page, 27);
  assert.equal(pixie.saveDc, 12);
  assert.equal(pixie.atWill.length, 1);
  assert.equal(pixie.dailyEach.length, 10);
  assert.equal(report.scene.page, 11);
  const distinct = new Map([
    ...services, ...report.scene.spells, report.reward,
    ...greenHag.atWill, ...pixie.atWill, ...pixie.dailyEach,
  ].map(row => [row.id, row.level]));
  assert.equal(distinct.size, 25);
  for (const [id, level] of distinct) {
    const { entry } = readEntry(catalog, id);
    assert.equal(entry.kind, 'spell');
    assert.equal(entry.ruleset, report.ruleset);
    assert.equal(entry.spell.level, level);
    assert.ok(entry.text.trim(), id);
    assert.ok(search(catalog, { kind: 'spell', q: entry.name.ru, level: String(level) }).some(match => match.id === id), id);
  }
  assert.deepEqual(report.reward, {
    id: 'phb:2014:spell:chromatic-orb', level: 1, rarity: 'common',
    printedKind: 'wondrous item', genericKind: 'spell scroll', pages: [14, 23],
  });
  const orb = readEntry(catalog, report.reward.id).entry;
  assert.match(orb.text, /алмаз стоимостью не менее 50 зм, который не расходуется/);
  const scroll = readEntry(catalog, 'srd51:2014:item:spell-scroll').entry;
  assert.match(scroll.text, /^1 круг — обычный · СЛ 13 · атака \+5$/m);
});

test('the reviewed Pixie stays a single creature with eleven readable spell links', t => {
  const store = fixture(t);
  const { catalog } = store;
  const before = store.read();
  const total = catalog.coverage().total;
  assert.equal(catalog.importEntries(pack, { withBundledLinks: true }).added, 1);
  assert.equal(catalog.coverage().total, total);
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).unchanged, 1);
  assert.equal(catalog.coverage().total, total + 1);
  const { entry, related } = readEntry(catalog, pixieId);
  assert.deepEqual(entry.monster, pack.entries[0].monster);
  assert.equal(entry.monster.challenge, '1/4');
  assert.equal(entry.monster.hitPoints, 1);
  assert.match(entry.source.version, /2014/);
  assert.match(entry.text, /СЛ спасброска 12/);
  assert.match(entry.text, /Единственный компонент.*пыльца пикси/);
  assert.match(entry.text, /По одному применению в день каждого/);
  assert.match(entry.text, /пока пикси поддерживает концентрацию/);
  const ids = [...report.innate.pixie.atWill, ...report.innate.pixie.dailyEach].map(row => row.id).sort();
  assert.deepEqual(related.map(card => card.id).sort(), ids);
  for (const q of ['Пикси', 'Pixie']) {
    assert.ok(search(catalog, { kind: 'monster', q, monsterType: 'fey' }).some(card => card.id === pixieId));
  }
  assert.deepEqual(store.read(), before);
});

test('an installed personal interpretation at the Pixie ID survives the protected import', t => {
  const { catalog } = fixture(t);
  const [original] = pack.entries;
  const custom = { ...original, source: { ...original.source, usage: 'personal' }, text: 'Мой вариант феи.' };
  catalog.importEntries({ ...pack, entries: [custom] }, { apply: true });
  assert.throws(() => catalog.importEntries(pack, { apply: true, withBundledLinks: true }), { status: 409 });
  assert.equal(readEntry(catalog, pixieId).entry.text, custom.text);
});
