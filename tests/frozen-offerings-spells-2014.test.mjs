import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {createCatalog, isKnownBundledUpgrade, validateCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const report = JSON.parse(read('catalog/frozen-offerings-spell-evidence-2014.json'));
const id = report.voiceComparison.id;
const {bundle, upgrades} = bundledCatalog();
const earlierRaw = read(report.historicalCantripInput.path);
const [earlier] = validateCatalog({schemaVersion: 1, entries: JSON.parse(earlierRaw).entries.filter(entry => entry.id === id)});
const originals = JSON.parse(read('catalog/history/2026-11-28/bundled-catalog.json'));
const [original] = validateCatalog({schemaVersion: 1, entries: originals.entries.filter(entry => entry.id === id)});

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.importEntries({...bundle, entries: bundle.entries.map(entry => entry.id === id ? earlier : entry)}, {apply: true});
  return {
    db, catalog,
    lookup: entryId => catalog.lookup(new URLSearchParams({id: entryId})),
    update: mode => updateReviewedSpellClarifications(db, mode, 'thaumaturgy-own-voice'),
    rows: () => db.prepare('SELECT id, entry_json FROM catalog_entries ORDER BY id').all(),
  };
}

test('Frozen Offerings leaves the voice scene unnamed and fireball in the item path', t => {
  const {lookup} = fixture(t);
  assert.match(report.source.sha256, /^[0-9a-f]{64}$/);
  assert.equal(report.source.pages, 25);
  assert.deepEqual(report.voiceScene, {...report.voiceScene, page:12, scene:39, subject:'companion', ability:'cha',
    skill:'persuasion', dc:11, benefit:'scene-advantage', namedSpell:null});
  const [potion, necklace] = report.treasure.items.map(lookup);
  assert.match(potion.entry.text, /Силы становится 23 на 1 час/u);
  assert.match(necklace.entry.text, /3 круга со СЛ 15/u);
  assert.equal(report.treasure.itemSpell.directSceneSpell, false);
  assert.ok(necklace.related.some(entry => entry.id === report.treasure.itemSpell.id));
  assert.equal(lookup(report.treasure.itemSpell.id).entry.spell.level, 3);
});

test('2014 Thaumaturgy reads in Russian with its own voice and eyes and updates exactly one reviewed card', t => {
  const {db, catalog, lookup, update, rows} = fixture(t);
  const oldReport = JSON.parse(read('catalog/unindexed-adventure-spells-2014.json'));
  const historicalSha = createHash('sha256').update(earlierRaw).digest('hex');
  assert.equal(historicalSha, report.historicalCantripInput.sha256);
  assert.equal(historicalSha, oldReport.inputsSha256['catalog/srd51-cantrips.json']);
  const before = rows();
  assert.deepEqual(update('--preview').pending, [id]);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  const current = lookup(id);
  assert.match(current.entry.text, /твой голос до трёх раз громче обычного на 1 минуту/u);
  assert.match(current.entry.text, /вида твоих глаз на 1 минуту/u);
  assert.deepEqual(current.entry.spell, earlier.spell);
  assert.deepEqual(current.related.map(entry => entry.id), ['srd51:2014:spell:knock']);
  assert.ok(catalog.search(new URLSearchParams({kind:'spell',q:'Чудотворство',level:'0'})).entries.some(row => row.id === id));
  assert.equal(isKnownBundledUpgrade(earlier, current.entry, upgrades), true);
  assert.equal(isKnownBundledUpgrade(original, current.entry, upgrades), true);
  assert.deepEqual(rows().filter(row => row.id !== id), before.filter(row => row.id !== id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({...earlier, text:'Личное решение мастера.'}), id);
  const personal = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*thaumaturgy/);
  assert.deepEqual(rows(), personal);
});
