import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { advancementFeatOptions } from '../server/class-feats.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));

test('nine additional WotC feats are searchable and appear in advancement without duplicating earlier books', t => {
  const pack = read('legacy-2014-setting-feats.json');
  const cards = validateCatalog(pack);
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows;
  const sourceIds = new Set(['152', '119', '108', '207', '155']);
  const ids = discovered.filter(row => row.sources.some(code => sourceIds.has(code)))
    .map(row => 'legacy:2014:mechanic:feat-' + row.url.split('/').at(-2).replace(/^\d+-/, '')).sort();
  assert.equal(cards.length, 9);
  assert.deepEqual(cards.map(card => card.id).sort(), ids);

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['phb-feats-first', 'phb-feats-remaining', 'tasha-feats', 'xgte-feats']) {
    writer.importEntries(read('legacy-2014-' + name + '.json'), { apply: true, withBundledLinks: true });
  }
  assert.equal(writer.importEntries(pack, { apply: true }).added, 9);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 9);
  const lookup = id => reader.lookup(new URLSearchParams({ id })).entry;
  const character = { characterStats: { abilities: { str: 10, dex: 10, int: 10, wis: 10, cha: 10 } } };
  const options = new Set(advancementFeatOptions(character, lookup).map(feat => feat.id));
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total, 81);
  assert.equal(options.size, 81);

  for (const card of cards) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.ok(options.has(card.id));
    for (const q of [card.name.ru, card.name.en]) {
      assert.ok(reader.search(query(q)).entries.some(row => row.id === card.id));
    }
  }
  assert.match(lookup('legacy:2014:mechanic:feat-strixhaven-mascot').text, /4-й уровень[\s\S]*60 футов[\s\S]*2-го круга/);
  assert.match(lookup('legacy:2014:mechanic:feat-gift-of-gem-dragon').text, /2к8[\s\S]*половину урона/);
});

test('Strixhaven opens exactly the cantrips in its five choices and the two Mascot references', t => {
  const prior = validateCatalog(read('history/2026-12-14/strixhaven-feat-links-prior.json'));
  const current = validateCatalog(read('legacy-2014-setting-feats.json'));
  const [initiate, mascot] = prior.map(({ id }) => current.find(entry => entry.id === id));
  const spell = slug => 'srd51:2014:spell:' + slug;
  const colleges = [
    ['light', 'sacred-flame', 'thaumaturgy'],
    ['fire-bolt', 'prestidigitation', 'ray-of-frost'],
    ['druidcraft', 'guidance', 'mage-hand'],
    ['sacred-flame', 'thaumaturgy', 'vicious-mockery'],
    ['chill-touch', 'druidcraft', 'spare-the-dying'],
  ];
  assert.deepEqual(initiate.links, [...new Set(colleges.flat())].map(spell).sort());
  assert.deepEqual(mascot.links, [initiate.id, spell('find-familiar')]);
  assert.deepEqual([initiate, mascot].map(entry => ({ ...entry, links: [] })), prior);

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries({ schemaVersion: 1, entries: [initiate, mascot] }, { apply: true });
  const details = id => reader.lookup(new URLSearchParams({ id }));
  const related = details(initiate.id).related;
  assert.deepEqual(related.map(({ id }) => id), initiate.links);
  const cantrips = related.map(({ id }) => details(id).entry);
  assert.ok(cantrips.every(card => card.ruleset === '5e-2014' && card.kind === 'spell' && card.spell.level === 0));
  const mascotRelated = details(mascot.id).related.map(({ id }) => id);
  assert.deepEqual(mascotRelated, [initiate.id, spell('find-familiar')]);
  const ritual = details(spell('find-familiar')).entry;
  assert.equal(ritual.spell.level, 1);
  assert.equal(ritual.spell.ritual, true);
});

test('both Strixhaven link upgrades are atomic, reversible and refuse an unreviewed link', t => {
  const previous = read('history/2026-12-14/strixhaven-feat-links-prior.json');
  const ids = previous.entries.map(({ id }) => id);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(previous, { apply: true, withBundledLinks: true });
  const details = id => reader.lookup(new URLSearchParams({ id }));
  const run = mode => updateReviewedSpellClarifications(db, mode, 'strixhaven-feat-links');
  const knownEntries = () => ids.map(id => details(id).entry);
  const initial = knownEntries();
  assert.ok(initial.every(entry => entry.links.length === 0));
  assert.deepEqual(run('--preview').pending, ids);
  assert.deepEqual(knownEntries(), initial);

  const spellId = 'srd51:2014:spell:light';
  const original = details(spellId).entry;
  const updateExternal = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  const custom = JSON.stringify({ ...original, text: 'Правило из вымышленной кампании.' });
  updateExternal.run(custom, spellId);
  assert.throws(() => run('--apply'), /Unreviewed linked catalog card/);
  assert.deepEqual(knownEntries(), initial);
  assert.equal(db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(spellId).entry_json, custom);
  updateExternal.run(JSON.stringify(original), spellId);

  assert.equal(run('--apply').changed, 2);
  assert.equal(run('--apply').changed, 0);
  assert.deepEqual(knownEntries().map(entry => entry.links.length), [12, 2]);
  assert.equal(run('--rollback').changed, 2);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(knownEntries(), initial);
});


test('three setting feats open their six named 2014 spells and update atomically', t => {
  const prior = read('history/2026-12-14/setting-feat-spell-links-prior.json');
  const expected = new Map([
    ['Gift of the Metallic Dragon', [['cure-wounds', 1]]],
    ['Svirfneblin Magic', [['blindness-deafness', 2], ['blur', 2], ['disguise-self', 1], ['nondetection', 3]]],
    ['Cartomancer', [['prestidigitation', 0]]],
  ]);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(prior, { apply: true });
  const ids = prior.entries.map(entry => entry.id);
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const readFeats = () => ids.map(id => lookup(id).entry);
  const run = mode => updateReviewedSpellClarifications(db, mode, 'setting-feat-spell-links');
  const before = readFeats();
  assert.deepEqual(run('--preview').pending, ids);
  assert.deepEqual(readFeats(), before);

  const missing = 'srd51:2014:spell:nondetection';
  const original = lookup(missing).entry;
  db.prepare('DELETE FROM catalog_entries WHERE id=?').run(missing);
  assert.throws(() => run('--apply'), /Missing linked catalog card/);
  assert.deepEqual(readFeats(), before);
  db.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)').run(missing, JSON.stringify(original));

  assert.equal(run('--apply').changed, 3);
  assert.equal(run('--apply').changed, 0);
  for (const card of readFeats()) {
    const wanted = expected.get(card.name.en);
    const spells = lookup(card.id).related.map(({ id }) => lookup(id).entry);
    assert.deepEqual(spells.map(({ id, spell }) => [id, spell.level]),
      wanted.map(([slug, level]) => ['srd51:2014:spell:' + slug, level]));
    assert.ok(spells.every(spell => spell.ruleset === '5e-2014'));
  }
  assert.deepEqual(readFeats().map(entry => ({ ...entry, links: [] })), before);
  assert.equal(run('--rollback').changed, 3);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(readFeats(), before);
});

test('the four feat link batches can be released and reverted as one operation', t => {
  const names = ['setting-feat-spell-links', 'xgte-feat-spell-links', 'tasha-feat-spell-links', 'strixhaven-feat-links'];
  const previous = names.flatMap(name => read('history/2026-12-14/' + name + '-prior.json').entries);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.installBundled({ version: catalog.previewBundled().version });
  catalog.importEntries({ schemaVersion: 1, entries: previous }, { apply: true });
  const get = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
  const installed = () => previous.map(({ id }) => get.get(id).entry_json);
  const before = installed();
  const run = mode => updateReviewedSpellClarifications(db, mode, 'reviewed-feat-spell-links');
  const preview = run('--preview');
  assert.equal(preview.changed, 0);
  assert.deepEqual(preview.pending.sort(), previous.map(entry => entry.id).sort());
  assert.deepEqual(installed(), before);

  const target = 'srd51:2014:spell:nondetection';
  const original = get.get(target).entry_json;
  db.prepare('DELETE FROM catalog_entries WHERE id=?').run(target);
  assert.throws(() => run('--apply'), /Missing linked catalog card/);
  assert.deepEqual(installed(), before);
  db.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)').run(target, original);

  assert.equal(run('--apply').changed, 12);
  assert.equal(run('--apply').changed, 0);
  for (const row of installed()) {
    const card = JSON.parse(row);
    assert.equal(card.ruleset, '5e-2014');
    assert.ok(card.links.length > 0 && isReviewedCatalogEntry(card));
  }
  assert.equal(run('--rollback').changed, 12);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(installed(), before);
});
