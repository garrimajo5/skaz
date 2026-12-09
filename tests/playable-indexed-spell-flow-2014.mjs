import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Casting from '../client/casting.js';
import { openStore } from '../server/store.mjs';
import { catalogWithSpellSourceLinks } from '../server/spell-source-links.mjs';
import { assertPlayableIndexedSpells } from './playable-indexed-spell-coverage-2014.mjs';

const counts = [46, 79, 88, 74, 53, 62, 48, 28, 24, 22];
const packs = [
  'legacy-2014-greater-steed-forms',
  'eepc-2014-spell-summaries',
  'eepc-2014-low-circle-summaries',
  'eepc-2014-spell-summaries-2-5',
  'phb-2014-low-circle-summaries',
  'phb-2014-spell-summaries-2-5',
  'legacy-2014-cantrip-summaries',
  'legacy-2014-first-circle-summaries',
  'legacy-2014-second-circle-summaries',
  'legacy-2014-third-circle-summaries',
  'legacy-2014-fourth-circle-summaries',
  'legacy-2014-fifth-circle-summaries',
  'legacy-2014-sixth-circle-summaries',
  'legacy-2014-seventh-circle-summaries',
  'legacy-2014-upper-circle-summaries',
].map(name => JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8')));

function installedStore(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  for (const pack of packs) store.catalog.importEntries(pack, { apply: true });
  return store;
}

test('all 524 indexed spell headers match or retain one of four reviewed source differences', t => {
  const store = installedStore(t);
  const matched = assertPlayableIndexedSpells(store.catalog, counts);
  const keys = ['level', 'school', 'components', 'ritual', 'concentration'];
  const differences = [];
  for (const { card, fields } of matched) {
    for (const field of keys) {
      if (JSON.stringify(card.spell[field]) !== JSON.stringify(fields[field])) {
        differences.push([card.id, field, fields[field], card.spell[field]]);
      }
    }
  }
  // The Acquisitions Incorporated royalty is displayed as R in the description.
  // The two other differences follow the spell headers of the English supplements.
  assert.deepEqual(differences, [
    ['legacy:2014:spell:gift-of-gab', 'components', ['M', 'S', 'V'], ['S', 'V']],
    ['legacy:2014:spell:jims-magic-missile', 'components', ['M', 'S', 'V'], ['S', 'V']],
    ['legacy:2014:spell:wristpocket', 'school', 'transmutation', 'conjuration'],
    ['legacy:2014:spell:nathairs-mischief', 'components', ['M', 'V'], ['M', 'S']],
  ]);
  const byId = new Map(matched.map(({card}) => [card.id, card]));
  for (const slug of ['gift-of-gab', 'jims-magic-missile']) {
    assert.match(byId.get('legacy:2014:spell:' + slug).text, /компонент R/i);
  }
});

test('every reviewed alternate spelling finds its exact in-app spell in the appropriate circle', t => {
  const store = installedStore(t);
  const {campaignId, characterId} = store.read().context;
  const userId = 'qa-index-aliases';
  store.access.apply({
    action: 'bootstrap-owner', userId, displayName: 'Учебный поиск', campaignId, characterId,
  });
  const owner = store.forUser(userId, userId + '-view', {write: true});
  const rows = assertPlayableIndexedSpells(owner.catalog, counts);
  const byObservation = new Map(rows.map(row => [row.observationId, row.card]));
  const readCatalog = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
  const witnesses = new Map(readCatalog('dndsu-spell-index-metadata').records.map(row => [row.pageId,row]));
  const aliases = readCatalog('reviewed-spell-search-aliases-2014').records;
  assert.equal(aliases.length, 75);
  assert.equal(aliases.flatMap(row => row.names).length, 91);
  for (const {observationId, spellId, names} of aliases) {
    const card = byObservation.get(observationId);
    const witness = witnesses.get(observationId);
    assert.equal(card.id, spellId);
    for (const query of names) {
      assert.ok([witness.ru, witness.en].includes(query), query);
      const params = new URLSearchParams({kind:'spell',level:String(card.spell.level),q:query,includeSpellSourceLinks:'1'});
      const result = catalogWithSpellSourceLinks(owner.catalog, params);
      assert.ok(result.entries.some(entry => entry.id === spellId), query);
      assert.equal(result.spellSourceLinks.status, 'ready');
      assert.ok(!result.spellSourceLinks.items.some(link => link.referenceId.endsWith('/' + observationId)), query);
    }
  }
});

for (const [level, count] of counts.entries()) {
  test('circle ' + level + ': every indexed card can be prepared, cast, replayed and transferred', t => {
    const store = installedStore(t);

    const { campaignId, characterId } = store.read().context;
    const userId = 'qa-circle-' + level;
    store.access.apply({
      action: 'bootstrap-owner', userId, displayName: 'Учебный круг ' + level, campaignId, characterId,
    });
    const owner = store.forUser(userId, userId + '-view', { write: true });
    const params = new URLSearchParams({ kind: 'spell', level: String(level), limit: '100' });
    const cards = owner.catalog.search(params).entries;
    assert.equal(cards.length, count);

    const counterId = 'qa-circle-slots';
    const cost = level === 0 ? null : { kind: 'counter', counterId, level };
    owner.saveCharacterSheet({
      mutationId: randomUUID(), expectedRevision: owner.read().revision, characterId,
      sheet: {
        ruleset: '5e-2014', ancestry: '', className: 'Проверочный заклинатель', subclass: '', level: 20,
        counters: cost ? [{ id: counterId, name: 'Ячейки учебного круга', current: count, max: count }] : [],
      },
    });
    for (const card of cards) {
      const { entry } = owner.catalog.lookup(new URLSearchParams({ id: card.id }));
      assert.equal(entry.text, card.text, card.id);
      owner.setSpell({
        mutationId: randomUUID(), expectedRevision: owner.read().revision,
        characterId, catalogId: card.id, status: 'prepared',
      });
    }

    const savedIds = cards.map(card => card.id).sort();
    const spellbook = owner.spellbook().entries;
    assert.deepEqual(spellbook.filter(item => item.status === 'prepared').map(item => item.catalogId).sort(), savedIds);
    let concentration = owner.read().state.concentration;
    for (const [index, card] of cards.entries()) {
      const game = owner.read();
      const command = Casting.prepare({ ...game, spellbook }, card.id, cost);
      const request = {
        mutationId: randomUUID(), expectedRevision: game.revision, context: game.context,
        resource: { kind: 'cast', operation: 'cast', command },
        delta: 1, before: command.before, maximum: command.maximum,
      };
      const applied = owner.changeResource(request);
      assert.equal(applied.revision, game.revision + 1, card.id);
      if (card.spell.concentration) concentration = card.name.ru;
      const replay = owner.changeResource(request);
      assert.equal(replay.replayed, true, card.id);
      assert.equal(replay.revision, applied.revision, card.id);
      const after = owner.read();
      assert.equal(after.revision, applied.revision, card.id);
      assert.equal(after.state.concentration, concentration, card.id);
      assert.equal(after.state.hp, game.state.hp, card.id);
      if (cost) assert.equal(after.characterSheet.counters[0].current, count - index - 1, card.id);
      else assert.deepEqual(after.state.slots, game.state.slots, card.id);
    }

    const exported = owner.exportActive(15);
    assert.deepEqual(exported.spellbook.filter(row => row.status === 'prepared').map(row => row.catalogId).sort(), savedIds);

    const restoredStore = openStore(':memory:');
    t.after(() => restoredStore.close());
    restoredStore.access.apply({
      action: 'bootstrap-owner', userId, displayName: 'Импорт учебного круга',
      campaignId: restoredStore.read().context.campaignId,
      characterId: restoredStore.read().context.characterId,
    });
    const restored = restoredStore.forUser(userId, userId + '-import', { write: true });
    const request = {
      mutationId: randomUUID(), expectedRevision: restored.read().revision, destination: 'new-campaign', file: exported,
    };
    const originalCampaigns = restored.campaigns();
    restored.importActive(request);
    const importedCampaigns = restored.campaigns();
    assert.equal(importedCampaigns.length, originalCampaigns.length + 1);
    assert.equal(restored.importActive(request).replayed, true);
    assert.deepEqual(restored.campaigns(), importedCampaigns);
    assert.deepEqual(restored.spellbook().entries, spellbook);
    for (const card of cards) {
      const { entry } = restored.catalog.lookup(new URLSearchParams({ id: card.id }));
      assert.equal(entry.text, card.text, card.id);
    }
    assert.deepEqual(restored.read().characterSheet.counters, owner.read().characterSheet.counters);
    assert.equal(restored.read().state.concentration, concentration);
  });
}
