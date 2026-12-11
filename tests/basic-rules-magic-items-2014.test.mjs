import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { auditBasicRulesMagicItems } from '../scripts/audit-basic-rules-magic-items-2014.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-figurines-of-wondrous-power.json');
const inventory = read('basic-rules-2014-magic-items.json');
const [common, ...variants] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const member = name => variants.find(card => card.id.endsWith(':'+name));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { database, writer, reader };
}

test('the 2014 Magic Items chapter lists distinct headings, variants and an explicit SRD alias', () => {
  assert.equal(inventory.ruleset, '5e-2014');
  assert.equal(inventory.wholeCatalogComplete, false);
  assert.match(inventory.evidence.htmlSha256, /^[a-f0-9]{64}$/);
  assert.equal(new Set(inventory.entries.map(({ anchor }) => anchor)).size, 240);
  assert.deepEqual(inventory.entries.find(({ name }) => name === 'Javelin of Lightning').cards, ['srd51:2014:item:javelin-of-lightning']);
  assert.ok(inventory.entries.every(({ anchor }) => anchor !== 'OrbofDragonkind'));
  assert.equal(new Set(inventory.entries.flatMap(({ cards }) => cards)).size, 286);
  assert.equal(inventory.entries.filter(({ mapping }) => mapping === 'variants').length, 11);
  const knownAlias = inventory.entries.filter(({ mapping }) => mapping === 'srd-alias');
  assert.deepEqual(knownAlias.map(({ cards }) => cards), [['srd51:2014:item:restorative-ointment']]);
  assert.deepEqual(inventory.entries.find(({ anchor }) => anchor === 'FigurineofWondrousPower').cards, variants.map(({ id }) => id).sort());
});

test('the nine figurines retain edition, rarity, and their different use conditions', () => {
  assert.equal(variants.length, 9);
  assert.ok([common, ...variants].every(isReviewedCatalogEntry));
  assert.match(common.text, /в пределах 60 футов.*место свободно.*пространства достаточно/);
  assert.match(common.text, /только защищается/);
  assert.match(common.text, /0 хитов.*прикоснись.*действием снова.*После обратного превращения отсчитай срок/);
  assert.deepEqual(variants.map(({ item }) => item.rarity), [
    'rare','rare','rare','rare','rare','very-rare','rare','rare','uncommon',
  ]);
  assert.ok(variants.every(({ item, links }) => item.type === 'wondrous' && !item.attunement && links.includes(common.id)));
  assert.match(member('figurine-bronze-griffon').text, /6 часов.*5 дней/);
  assert.match(member('figurine-ebony-fly').text, /12 часов.*верхом.*2 дня/);
  assert.match(member('figurine-ebony-fly').text, /КД 11, хиты 19 .*полёт 60 футов/);
  assert.match(member('figurine-golden-lions').text, /обе одновременно.*1 часа.*отдельно для каждого/);
  const goats = member('figurine-ivory-goats');
  assert.equal(goats.item.charges, undefined);
  assert.match(goats.text, /24 заряда.*каждый час или его часть.*7 дней.*все заряды/);
  assert.match(goats.text, /Рабочий козёл.*3 часов.*30 дней/);
  assert.match(goats.text, /Козёл ужаса.*Козёл не может атаковать.*длинное копьё \+1.*длинный меч \+2/);
  assert.match(goats.text, /СЛ 15.*минуту.*своего хода.*24 часа.*15 дней/);
  assert.match(member('figurine-marble-elephant').text, /24 часов.*7 дней/);
  assert.match(member('figurine-obsidian-steed').text, /доброе мировоззрение.*10%.*игнорирует приказы.*Аида/);
  assert.match(member('figurine-onyx-dog').text, /Интеллект 8.*Общем.*Тёмное зрение 60 футов.*В том же радиусе.*невидимых существ и предметы/);
  assert.match(member('figurine-serpentine-owl').text, /8 часов.*одном плане.*любом расстоянии/);
  assert.match(member('figurine-silver-raven').text, /12 часов.*ограничения числа применений.*Животное-посланник.*2 дня/);
});

test('the 2014 chapter reaches full heading coverage after installing precisely the missing family', t => {
  const { database, writer, reader } = fixture(t);
  writer.importEntries(read('legacy-2014-potion-of-vitality.json'), { apply: true });
  const before = auditBasicRulesMagicItems(database);
  assert.equal(before.completeHeadings, 239);
  assert.equal(before.installedCards, 277);
  assert.deepEqual(before.missing.map(({ anchor }) => anchor), ['FigurineofWondrousPower']);
  assert.equal(writer.importEntries(pack).added, 10);
  assert.deepEqual(auditBasicRulesMagicItems(database), before);
  assert.equal(writer.importEntries(pack, { apply: true }).added, 10);
  assert.equal(writer.importEntries(pack, { apply: true }).unchanged, 10);
  assert.deepEqual(auditBasicRulesMagicItems(database), {
    headings: 240, completeHeadings: 240, cards: 286, installedCards: 286, missing: [],
  });
  for (const card of variants) {
    for (const q of [card.name.ru, card.name.en.split(' (')[0]]) {
      const params = new URLSearchParams({ q, kind: 'item', itemType: 'wondrous', rarity: card.item.rarity, attunement: 'false' });
      assert.deepEqual(reader.search(params).entries, [card], card.id);
    }
    const { entry, related } = lookup(reader, card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({ id }) => id).sort(), [...card.links].sort());
  }
  assert.deepEqual(reader.search(new URLSearchParams({ q:'Giant Fly',kind:'monster' })).entries, []);
});

test('a same-ID personal figurine does not alter the published item coverage or the other cards', t => {
  const { database, writer, reader } = fixture(t);
  const personal = { ...variants.at(-1), text: 'Тестовое правило ведущего для этой фигурки.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, personal.id).entry, personal);
  assert.throws(() => lookup(reader, personal.id), { status: 404 });
  assert.throws(() => lookup(reader, common.id), { status: 404 });
  assert.ok(auditBasicRulesMagicItems(database).missing.find(({ anchor }) => anchor === 'FigurineofWondrousPower').ids.includes(personal.id));
});
