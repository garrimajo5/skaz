import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry } from '../server/catalog.mjs';
import { advancementFeatOptions, featOriginFromChoice } from '../server/class-feats.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const feat = slug => 'legacy:2014:mechanic:feat-' + slug;
const rule = slug => 'srd51:2014:mechanic:' + slug;
const kit = 'srd51:2014:item:healers-kit';
const strikeOfGiants = feat('strike-of-the-giants');
const brawlerNote = 'legacy:2014:mechanic:tavern-brawler-unarmed-proficiency';
const expected = new Map([
  [feat('keenness-of-the-stone-giant'), [strikeOfGiants, rule('darkvision')]],
  [feat('war-caster'), [rule('concentration'), rule('opportunity-attacks'), rule('spell-components')]],
  [feat('tavern-brawler'), [brawlerNote, rule('grappling'), rule('improvised-weapons')]],
  [feat('healer'), [kit, rule('death-saving-throws')]],
  [feat('elemental-adept'), [rule('damage-resistance-and-vulnerability')]],
  [feat('mage-slayer'), [rule('concentration')]],
]);

test('existing feats open exactly their 2014 rules and remain available for advancement after an atomic update', t => {
  const prior = read('history/2026-12-15/feat-rule-links-prior.json');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const prerequisite = read('legacy-2014-bigby-feats.json').entries.find(entry => entry.id === strikeOfGiants);
  writer.importEntries({ schemaVersion: 1, entries: [prerequisite, ...prior.entries] }, { apply: true, withBundledLinks: true });

  const ids = [...expected.keys()];
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const entry = id => lookup(id).entry;
  const before = ids.map(entry);
  const run = mode => updateReviewedSpellClarifications(db, mode, 'feat-rule-links');
  const select = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
  const write = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  const concentration = rule('concentration');
  const original = select.get(concentration).entry_json;
  write.run(JSON.stringify({ ...JSON.parse(original), text: 'Правило из вымышленной кампании.' }), concentration);
  assert.throws(() => run('--apply'), /Unreviewed linked catalog card srd51:2014:mechanic:concentration/);
  assert.deepEqual(ids.map(entry), before);
  assert.equal(select.get(kit), undefined);
  write.run(original, concentration);

  const preview = run('--preview');
  assert.deepEqual(new Set(preview.pending), new Set(ids));
  assert.equal(preview.pendingReferences.length, 13);
  assert.ok(preview.pendingReferences.includes(kit));
  assert.deepEqual(ids.map(entry), before);
  assert.equal(select.get(kit), undefined);
  const applied = run('--apply');
  assert.equal(applied.changed, 6);
  assert.equal(applied.addedReferences, 13);
  assert.deepEqual(run('--apply').pendingReferences, []);
  assert.equal(run('--apply').changed, 0);

  const current = { characterStats: { abilities: { str: 10, dex: 13, con: 12, int: 10, wis: 13, cha: 10 } } };
  const options = advancementFeatOptions(current, entry);
  for (const [id, links] of expected) {
    const card = lookup(id);
    assert.deepEqual(card.related.map(related => related.id), links);
    assert.ok(card.related.every(related => {
      const target = entry(related.id);
      return isReviewedCatalogEntry(target) && target.ruleset === '5e-2014' &&
        (target.kind === 'mechanic' || (target.id === kit && target.kind === 'item'));
    }));
    const option = options.find(row => row.id === id);
    assert.ok(option, id);
    assert.deepEqual(featOriginFromChoice({
      catalogId: id, agreedWithGm: false,
    }, entry), { catalogId: id, agreedWithGm: false });
  }
  assert.deepEqual(ids.map((id, index) => ({ ...entry(id), links: before[index].links })), before);
  assert.doesNotMatch(entry(feat('keenness-of-the-stone-giant')).links.join(' '), /:spell:darkvision/);

  assert.equal(run('--rollback').changed, 6);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(ids.map(entry), before);
  assert.ok(select.get(kit), 'approved reference keeps its identity after restoring old feat entries');
  assert.equal(select.get(concentration).entry_json, original);
});
