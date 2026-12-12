import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-alchemist-foundation.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'legacy:2014:mechanic:artificer-tasha-' + id);
const ray = read('phb-2014-low-circle-summaries.json').entries.find(card => card.id === 'phb:2014:spell:ray-of-sickness');

test('Tasha Alchemist starts at level three and links the ten 2014 spells at their five thresholds', () => {
  const skill = get('alchemist-specialty');
  assert.match(skill.text, /с 3-го уровня.*владение инструментами алхимика.*уже ими владеешь.*другой набор ремесленных инструментов/);
  const table = get('alchemist-spell-table');
  const expected = [
    [3, 'srd51:2014:spell:healing-word', ray.id],
    [5, 'srd51:2014:spell:flaming-sphere', 'srd51:2014:spell:acid-arrow'],
    [9, 'srd51:2014:spell:gaseous-form', 'srd51:2014:spell:mass-healing-word'],
    [13, 'srd51:2014:spell:blight', 'srd51:2014:spell:death-ward'],
    [17, 'srd51:2014:spell:cloudkill', 'srd51:2014:spell:raise-dead'],
  ];
  const byId = new Map([...bundledCatalog().bundle.entries, ray].map(card => [card.id, card]));
  const rows = table.text.split('\n').filter(line => /^\d+ \//.test(line));
  assert.equal(rows.length, 5);
  assert.deepEqual(table.links.filter(link => link.includes(':spell:')), expected.flatMap(([,a,b]) => [a,b]).sort());
  for (const [index, [level, ...links]] of expected.entries()) {
    const spells = links.map(link => byId.get(link));
    assert.ok(spells.every(spell => spell.ruleset === '5e-2014' && spell.spell.level === index + 1));
    assert.equal(rows[index], level + ' / ' + spells.map(card => card.name.ru).join(' и '));
  }
  assert.match(table.text,/всегда подготовленные заклинания.*это заклинания изобретателя.*не занимают места в обычном списке подготовки/);
  assert.match(ray.text,/спасбросок Телосложения.*отравленной до конца твоего следующего хода/);
});

test('2014 Experimental Elixir keeps the free random and paid choice paths, tools, vessels and use action distinct', () => {
  const text = get('alchemist-experimental-elixir').text;
  assert.match(text,/С 3-го уровня изобретателя.*закончив продолжительный отдых.*в пустом сосуде.*инструменты алхимика при себе.*броском к6/);
  assert.match(text,/С 6-го уровня изобретателя так можно получить два эликсира, с 15-го — три.*отдельный пустой сосуд и отдельный бросок/);
  assert.match(text,/действием создать дополнительный эликсир.*одну ячейку 1-го круга или выше.*выбери один эффект сам/);
  assert.match(text,/до выпития или до конца твоего следующего продолжительного отдыха.*действием выпить его само или влить в недееспособное существо/);
});

test('the six 2014 elixir effects retain their dice, durations, targets and modifiers', () => {
  const text = get('alchemist-elixir-effects').text;
  const rows = text.split('\n').filter(line => /^[1-6] \//.test(line));
  assert.equal(rows.length, 6);
  assert.match(rows[0],/Лечение.*2к4 \+ модификатор Интеллекта Алхимика/);
  assert.match(rows[1],/скорость ходьбы на 10 футов на 1 час/);
  assert.match(rows[2],/\+1 к КД на 10 минут/);
  assert.match(rows[3],/один раз бросить к4.*1 минуты.*выпавшее число прибавляется к каждому его броску атаки и спасброску/);
  assert.match(rows[4],/полёта 10 футов на 10 минут/);
  assert.match(rows[5],/«Изменения облика».*10 минут/);
  assert.match(text,/Интеллекте Алхимика 16.*2к4 \+ 3 хита/);
});

test('prepared spell links resolve the explicitly reviewed PHB card and install atomically and repeatably', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const state = store.read();
  const preview=store.catalog.importEntries(pack, { withBundledLinks: true });
  assert.ok(preview.bundledLinks.includes(ray.id));
  for (const card of cards) assert.equal(store.catalog.search(new URLSearchParams({ q: card.name.en })).entries.some(entry => entry.id === card.id), false);
  const applied = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.ok(applied.bundledLinks.includes(ray.id));
  const published = store.catalog.lookup(new URLSearchParams({ id: ray.id })).entry;
  assert.deepEqual(published, validateCatalog({ schemaVersion: 1, entries: [ray] })[0]);
  assert.equal(applied.added, 4 + applied.bundledLinks.length);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
  for(const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    for (const q of Object.values(card.name)) {
      const { entries }=store.catalog.search(new URLSearchParams({kind:card.kind,q}));
      assert.ok(entries.some(entry=>entry.id===card.id),q);
    }
    const { entry, related }=store.catalog.lookup(new URLSearchParams({id:card.id}));
    assert.deepEqual(entry,card);
    assert.deepEqual(related.map(({id})=>id).sort(),card.links);
  }
  assert.deepEqual(store.read(),state);
});

test('a same-ID manual Ray of Sickness is preserved and blocks the complete dependency import', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const own = { ...ray, text: ray.text + ' Ручная заметка.' };
  store.catalog.importEntries({ schemaVersion: 1, entries: [own] }, { apply: true });
  const before = store.read();
  assert.throws(() => store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }), { status: 409 });
  assert.deepEqual(store.catalog.lookup(new URLSearchParams({ id: ray.id })).entry, validateCatalog({ schemaVersion: 1, entries: [own] })[0]);
  for (const card of cards) assert.equal(store.catalog.search(new URLSearchParams({ q: card.name.en })).entries.some(entry => entry.id === card.id), false);
  assert.deepEqual(store.read(), before);
});
