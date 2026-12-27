import assert from 'node:assert/strict';
import test from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const encounterId = 'legacy:2014:mechanic:wildemount-frozen-sick-eiselcross-encounters';
const revenantId = 'legacy:2014:monster:pota-supplement-revenant';
const references = reviewedSupplementalReferences();
const table = references.find(entry => entry.id === encounterId);
const revenant = references.find(entry => entry.id === revenantId);

test('six Eiselcross outcomes retain their dice, doing the griffon check before removing the arrow', () => {
  assert.equal(table.source.url, 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick#EiselcrossEncountersLevels14');
  assert.match(table.text, /1–4-го уровня брось к6/u);
  const outcomes = table.text.split('\n\n').slice(1);
  assert.deepEqual(outcomes.map(outcome => outcome[0]), ['1', '2', '3', '4', '5', '6']);
  assert.match(outcomes[0], /1к4 местных разведчиков.*саблезубого тигра.*За боеприпасы/u);
  assert.match(outcomes[1], /Собрания Цербера.*Баленпост.*руинах Эора.*50%.*предмет/u);
  assert.match(outcomes[2], /Стрела в крыле.*Мудрости \(Уход за животными\) СЛ 15.*приближается без нападения.*извлечь стрелу.*этому персонажу.*1к10 дней/u);
  assert.match(outcomes[3], /члена своего отряда, который его убил.*труп гуманоида на том же плане/u);
  assert.match(outcomes[4], /3 фута и весом 50 фунтов.*на холоде 1к10 недель.*детёныш белого дракона/u);
  assert.match(outcomes[5], /Молодой ремораз нападает из засады/u);
});

test('the existing Revenant and canonical Griffon are reused, with no change to either stat block', () => {
  assert.deepEqual(revenant.monster, {
    size: 'medium', type: 'undead', armorClass: 13, hitPoints: 136,
    speed: { walk: 30 }, abilities: { str: 18, dex: 14, con: 18, int: 13, wis: 16, cha: 18 },
    challenge: '5', xp: 1800,
  });
  assert.match(revenant.text, /0 хитами и не регенерирует/u);
  assert.match(revenant.text, /Через 24 часа.*труп на том же плане/u);
  assert.match(revenant.text, /Мстительный взгляд.*30 футов.*Мудрости СЛ 15/u);
  assert.equal(references.filter(entry => entry.kind === 'monster' && entry.name.en === 'Revenant').length, 1);
  assert.equal(bundledCatalog().bundle.entries.find(entry => entry.id === 'srd51:2014:monster:griffon').monster.speed.fly, 80);
});

test('installed reference links all seven stat blocks and skill guidance without editing the saved game', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());

  const preview = store.catalog.previewBundled();
  assert.ok(preview.added > 0);
  store.catalog.installBundled({ version: preview.version });
  assert.equal(store.catalog.installBundled({ version: preview.version }).unchanged, preview.total);
  assert.equal(store.catalog.previewBundled().added, 0);

  const pack = { schemaVersion: 1, entries: [table] };
  const additions = store.catalog.importEntries(pack, { withBundledLinks: true });
  assert.equal(additions.added, 1 + additions.bundledLinks.length);
  assert.ok(additions.bundledLinks.includes(revenantId));
  assert.equal(store.catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, additions.added);
  const repeat = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(repeat.added, 0);
  assert.deepEqual(repeat.bundledLinks, []);

  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-eiselcross-reader';
  store.access.apply({ action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId });
  const reader = store.forUser(userId, 'synthetic-eiselcross-view');
  const before = reader.read();

  for (const q of Object.values(table.name)) {
    const found = reader.catalog.search(new URLSearchParams({ q, kind: 'mechanic', mechanicCategory: 'exploration' }));
    assert.ok(found.entries.some(entry => entry.id === encounterId));
  }
  const detail = reader.catalog.lookup(new URLSearchParams({ id: encounterId }));
  assert.ok(isReviewedCatalogEntry(detail.entry));
  assert.deepEqual(detail.related.map(entry => entry.id).sort(), [
    'srd51:2014:monster:scout',
    'srd51:2014:monster:saber-toothed-tiger',
    'srd51:2014:monster:mage',
    'srd51:2014:monster:griffon',
    revenantId,
    'srd51:2014:monster:white-dragon-wyrmling',
    'legacy:2014:monster:young-remorhaz',
    'srd51:2014:mechanic:skills-and-abilities',
  ].sort());
  assert.deepEqual(reader.read(), before);
});
