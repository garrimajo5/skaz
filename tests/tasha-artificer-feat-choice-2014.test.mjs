import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { previewClassLevel } from '../server/class-progression.mjs';
import { isReviewedCatalogEntry, reviewedFeatReferences, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-artificer-feat-choice.json');
const [card] = validateCatalog(pack);
const progressionId = 'legacy:2014:mechanic:artificer-tasha-level-progression';
const query = values => new URLSearchParams(values);

test('the legacy Artificer feat reference agrees with all five ASI rows and separates two equal total levels', () => {
  const progression = read('legacy-2014-tasha-artificer-start-and-progression.json').entries.find(row => row.id === progressionId);
  const levels = progression.text.split('\n')
    .map(row => row.match(/^(\d+) \/ .* \/ Увеличение характеристик$/u))
    .filter(Boolean)
    .map(row => Number(row[1]));
  assert.deepEqual(levels, [4, 8, 12, 16, 19]);
  assert.match(card.text, /На 4, 8, 12, 16 и 19-м уровнях Изобретателя/u);
  assert.match(card.text, /одну характеристику на 2 или две на 1.*максимум до 20/u);
  assert.match(card.text, /вместо этих прибавок можно взять одну черту/u);
  assert.match(card.text, /Изобретателя до 4, появляется выбор.*Волшебника до 7, выбора черты на этой ступени нет/u);
  assert.match(card.source.version, /с\. 10 и 13/u);
  assert.match(card.source.url, /basic-rules-2014\/customization-options#Feats$/u);
  const wizard = previewClassLevel({ classId: 'wizard', fromLevel: 6, toLevel: 7, constitution: 14 });
  assert.equal(wizard.choices.some(choice => choice.kind === 'ability-score-improvement-or-feat'), false);
  assert.ok(card.links.includes(progressionId));
  assert.equal(reviewedFeatReferences().length, 105);
  assert.ok(reviewedFeatReferences().every(feat => feat.id !== card.id));
});

test('a protected catalog reader finds Artificer feat guidance in both languages and opens all links', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const prerequisitePack = read('legacy-2014-tasha-artificer-start-and-progression.json');
  store.catalog.importEntries(prerequisitePack, { apply: true, withBundledLinks: true });
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 1);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 1);

  const { campaignId, characterId } = store.read().context;
  const userId = 'synthetic-tasha-feat-reader';
  store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic fixture', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-tasha-feat-view');
  const before = reader.read();
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
    const results = reader.catalog.search(query({ kind: card.kind, q }));
    assert.ok(results.entries.some(entry => entry.id === card.id));
  }
  const actual = reader.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(actual.entry, card);
  assert.deepEqual(actual.related.map(link => link.id).sort(), [...card.links].sort());
  assert.deepEqual(reader.read(), before);
});