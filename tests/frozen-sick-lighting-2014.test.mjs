import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isKnownBundledUpgrade, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const id = 'srd51:2014:spell:continual-flame';
const darkness = 'srd51:2014:spell:darkness';
const light = 'srd51:2014:spell:light';
const historical = read('catalog/history/2026-12-09/srd51-level-two-before-continual-flame.json');
const historicalPack = JSON.parse(historical);
const [prior] = validateCatalog({...historicalPack, entries: historicalPack.entries.filter(entry => entry.id === id)});
const originals = JSON.parse(read('catalog/history/2026-11-28/bundled-catalog.json'));
const [original] = validateCatalog({schemaVersion: 1, entries: originals.entries.filter(entry => entry.id === id)});
const { bundle, upgrades } = bundledCatalog();

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.importEntries({...bundle, entries: bundle.entries.map(entry => entry.id === id ? prior : entry)}, {apply: true});
  return {
    db, catalog,
    lookup: entryId => catalog.lookup(new URLSearchParams({id: entryId})),
    update: mode => updateReviewedSpellClarifications(db, mode, 'continual-flame-magical-darkness'),
    rows: () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all(),
  };
}

test('the three official Frozen Sick spell links resolve to playable cards of the 2014 ruleset', t => {
  const evidence = JSON.parse(read('catalog/unindexed-adventure-spells-2014.json'));
  assert.equal(createHash('sha256').update(historical).digest('hex'), evidence.inputsSha256['catalog/srd51-level-two.json']);
  const { lookup } = fixture(t);
  const links = evidence.frozenSick.resolvedSpellLinks;
  assert.deepEqual(links.map(row => row.providerCardId), [2035, 2048, 2065]);
  assert.deepEqual(links.map(row => lookup(row.localSpellId).entry.spell.level), [1, 2, 1]);
  for (const row of links) {
    const { entry } = lookup(row.localSpellId);
    assert.equal(entry.name.en, row.name);
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.ok(entry.text);
  }
  assert.equal(evidence.frozenSick.frigidWoe.changeToSharedHealingSpells, false);
  assert.equal(evidence.frozenSick.unlinkedReferencesExhaustive, false);
});

test('Continual Flame uses its casting level against Darkness and installs and rolls back only the reviewed card', t => {
  const { db, catalog, lookup, update, rows } = fixture(t);
  const before = rows();
  assert.deepEqual(update('--preview').pending, [id]);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  const current = lookup(id);
  assert.match(current.entry.text, /ячейкой 2-го круга, рассеивается/u);
  assert.match(current.entry.text, /Ячейка 3-го круга или выше повышает круг этого наложения.*свет сохраняется/u);
  assert.match(current.entry.text, /рубиновая пыль стоимостью 50 зм, расходуется/u);
  assert.match(lookup(darkness).entry.text, /не поднимает предел рассеивания заклинаний света/u);
  assert.deepEqual(current.entry.spell, prior.spell);
  const [oldReference, newReference] = spellMaterialReferences([prior, current.entry]);
  assert.deepEqual(oldReference.materials, newReference.materials);
  assert.match(newReference.materials.price.text, /50 зм/u);
  assert.equal(newReference.materials.consumption.kind, 'consumed');
  assert.deepEqual(spellMaterialReferences([{...current.entry, text:'Личное решение мастера.'}]), []);
  assert.deepEqual(new Set(current.related.map(entry => entry.id)), new Set([light, darkness]));
  assert.ok(catalog.search(new URLSearchParams({kind:'spell', q:'Вечный огонь', level:'2'})).entries.some(row => row.id === id));
  assert.equal(isKnownBundledUpgrade(prior, current.entry, upgrades), true);
  assert.equal(isKnownBundledUpgrade(original, current.entry, upgrades), true);
  assert.deepEqual(rows().filter(row => row.id !== id), before.filter(row => row.id !== id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({...prior, text:'Личное решение мастера.'}), id);
  const personal = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*continual-flame/);
  assert.deepEqual(rows(), personal);
});
