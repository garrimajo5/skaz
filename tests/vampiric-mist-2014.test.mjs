import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const prior = read('history/2026-12-10/six-faces-censer');
const [mist] = validateCatalog(read('legacy-2014-vampiric-mist'));
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const censer = prior.entries[0].id;

function fixture(t, bundle = prior) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries(bundle, { apply: true });
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  return { catalog, reader, update: mode => updateReviewedSpellClarifications(db, mode, 'six-faces-censer') };
}

test('official 2018 Vampiric Mist and the censer link install and roll back independently of user state', t => {
  const { reader, update } = fixture(t);
  const old = lookup(reader, censer).entry;
  assert.throws(() => lookup(reader, mist.id), { status: 404 });
  assert.deepEqual(update('--preview').pendingReferences, [mist.id]);
  assert.throws(() => lookup(reader, mist.id), { status: 404 });
  assert.equal(update('--apply').addedReferences, 1);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--apply').addedReferences, 0);

  const detail = lookup(reader, censer);
  assert.deepEqual(detail.entry, { ...old, links: [...old.links, mist.id].sort() });
  const stats = lookup(reader, mist.id);
  assert.equal(stats.entry.monster.hitPoints, 30);
  assert.equal(stats.entry.monster.armorClass, 13);
  assert.deepEqual(stats.entry.monster.speed, { walk: 0, fly: 30 });
  assert.deepEqual(stats.entry.monster.abilities, { str: 6, dex: 16, con: 16, int: 6, wis: 12, cha: 7 });
  assert.equal(stats.entry.monster.challenge, '3');
  assert.match(stats.entry.text, /Может зависать в полёте/);
  assert.match(stats.entry.text, /не нужны воздух и сон/);
  assert.match(stats.entry.text, /местоположение любого существа в пределах 60 футов, кроме нежити и конструктов/);
  assert.match(stats.entry.text, /дробящему, колющему и рубящему урону от немагических атак/);
  assert.match(stats.entry.text, /10 урона излучением/);
  assert.match(stats.entry.text, /Телосложения СЛ 13.*автоматически.*2к6 \+ 3.*восстанавливает 10 хитов.*до конца её продолжительного отдыха/);
  assert.ok(stats.related.some(({ id }) => id === censer));
  for (const q of Object.values(mist.name)) {
    assert.deepEqual(reader.search(new URLSearchParams({ q, kind: 'monster', monsterType: 'undead', challenge: '3', movement: 'fly' })).entries, [mist]);
  }
  assert.equal(update('--rollback').changed, 1);
  assert.deepEqual(lookup(reader, censer).entry, old);
  assert.deepEqual(lookup(reader, mist.id).entry, mist);
  assert.equal(update('--apply').addedReferences, 0);
  assert.deepEqual(lookup(reader, censer).entry, detail.entry);
});

test('a same-ID local edit prevents both the censer update and the linked creature insertion', t => {
  const custom = structuredClone(prior);
  custom.entries[0].text += ' Личная заметка.';
  const { catalog, update } = fixture(t, custom);
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(lookup(catalog, censer).entry, validateCatalog(custom)[0]);
  assert.throws(() => lookup(catalog, mist.id), { status: 404 });
});
