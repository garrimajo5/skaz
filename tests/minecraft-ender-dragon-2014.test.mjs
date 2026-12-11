import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-minecraft-ender-dragon.json');
const inventory = read('minecraft-source-units-2014.json');
const [dragon] = validateCatalog(pack);
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  return { writer, reader };
}

test('the Ender Dragon is pinned to the original page and keeps the embedded crystal rules', () => {
  assert.deepEqual(dragon.monster, {size:'gargantuan',type:'dragon',armorClass:22,hitPoints:350,speed:{walk:30,fly:120},abilities:{str:27,dex:14,con:25,int:10,wis:15,cha:19},challenge:'19',xp:22000});
  const witness = inventory.reviewedSummaries.find(({ canonicalId }) => canonicalId === dragon.id);
  assert.deepEqual(witness.pages, { original: 5, revised: null });
  assert.equal(witness.selectedEdition, 'original');
  assert.equal(witness.factsMatch, null);
  assert.equal(dragon.source.url, inventory.sourceUrl + '#page=5');
  assert.equal(dragon.source.usage, 'original-summary');
  assert.ok(isReviewedCatalogEntry(dragon));
  assert.deepEqual(witness.embedded, [{observationId:'dndsu:items:6328',locator:'End Crystals > Crystal Statistics',kind:'object',presentation:'creature-summary'}]);

  assert.match(dragon.text, /При падении до 0 хитов.*яйцо ценой 5000 зм/);
  assert.match(dragon.text, /взмахе крыльями.*15 футов.*СЛ 21.*отталкивает на 10 футов.*сбивает с ног/);
  assert.match(dragon.text, /перезарядкой на 5–6.*60-футовом конусе.*СЛ 21.*52 \(15к6\).*половина при успехе/);
  assert.match(dragon.text, /радиусом 10 и высотой 10 футов.*10 \(3к6\).*начинает ход в облаке.*в начале следующего хода Дракона/);
  assert.match(dragon.text, /20 хитов.*заканчивает свой ход в пределах 60 футов.*не чаще одного раза за ход.*четыре кристалла на портал/);
  assert.match(dragon.text, /Большой объект, КД 11, 30 хитов.*радиусом 20 футов.*СЛ 15.*21 \(6к6\).*половину при успехе/);
});

test('all five creature identities can be installed together and the crystal stays in the dragon card', t => {
  const { writer, reader } = fixture(t);
  const first = read('legacy-2014-minecraft-creatures-first.json');
  const battle = read('legacy-2014-minecraft-creatures-battle.json');
  const all = {schemaVersion:1,entries:[...first.entries,...battle.entries,...pack.entries]};
  const total = writer.coverage().total;
  assert.equal(writer.importEntries(all).added, 5);
  assert.equal(writer.coverage().total, total);
  assert.equal(writer.importEntries(all, { apply: true }).added, 5);
  assert.equal(writer.importEntries(all, { apply: true }).unchanged, 5);
  assert.equal(writer.coverage().total, total + 5);
  assert.deepEqual(new Set(inventory.reviewedSummaries.map(({ canonicalId }) => canonicalId)), new Set(all.entries.map(({ id }) => id)));
  assert.equal(inventory.approvedDenominator, null);
  for (const q of Object.values(dragon.name)) {
    const params = new URLSearchParams({ q, kind: 'monster', movement: 'fly', challenge: '19' });
    assert.deepEqual(reader.search(params).entries, [dragon]);
    params.set('movement', 'swim');
    assert.deepEqual(reader.search(params).entries, []);
  }
  const embeddedSearch = new URLSearchParams({ q: 'Кристалл Края', kind: 'monster', scope: 'text' });
  assert.deepEqual(reader.search(embeddedSearch).entries, [dragon]);
  assert.deepEqual(reader.search(new URLSearchParams({ q:'End Crystal',kind:'artifact' })).entries, []);
  const { related } = lookup(reader, dragon.id);
  assert.deepEqual(related.map(({ id }) => id).sort(), [...dragon.links].sort());
});

test('a same-ID personal dragon keeps its content and never promotes it to the shared catalog', t => {
  const { writer, reader } = fixture(t);
  const personal = { ...dragon, text: 'Тестовое правило ведущего для этого дракона.', links: [] };
  writer.importEntries({ schemaVersion: 1, entries: [personal] }, { apply: true });
  assert.throws(() => writer.importEntries(pack, { apply: true }), { status: 409 });
  assert.deepEqual(lookup(writer, dragon.id).entry, personal);
  assert.throws(() => lookup(reader, dragon.id), { status: 404 });
});
