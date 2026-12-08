import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { animalFriendshipSpellId, phbErrataNoteSpellIds, phbSpellBoundaryIds, phbTargetsAndSummonsSpellIds, spellIds, teleportationAndControlSpellIds, wardAndSlowSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const oldBundle = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const allowlisted = entry => spellIds.includes(entry.id);
const reviewedIds = new Set([...spellIds, ...teleportationAndControlSpellIds, animalFriendshipSpellId, ...wardAndSlowSpellIds, ...phbErrataNoteSpellIds, ...phbTargetsAndSummonsSpellIds, ...phbSpellBoundaryIds]);
const selected = entry => reviewedIds.has(entry.id);
const bundledSpells = validateCatalog(bundledCatalog().bundle).filter(selected);
const priorBundleEntries = validateCatalog(oldBundle);
const priorById = new Map(priorBundleEntries.map(entry => [entry.id, entry]));
const fixtureIds = new Set(priorBundleEntries.filter(selected).map(entry => entry.id));
for (const spell of bundledSpells) for (const link of spell.links) fixtureIds.add(link);
// A Set also visits IDs added during iteration, so links to linked rules are included.
for (const id of fixtureIds) {
  for (const link of priorById.get(id).links) fixtureIds.add(link);
}
const priorEntries = priorBundleEntries.filter(entry => fixtureIds.has(entry.id));

function fixture(t, changes = entries => entries) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  catalog.importEntries({ schemaVersion: 1, entries: changes(structuredClone(priorEntries)) }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  return { database, catalog, rows };
}

test('2014 spell boundaries show the alternative rule and keep the original card data', () => {
  const [contagion, levitate, sanctuary] = phbSpellBoundaryIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(contagion.text, /цель сразу получает выбранную болезнь/);
  assert.match(contagion.text, /сначала отравляет цель.*в конце каждого своего хода.*Три успеха снимают отравление.*После трёх провалов отравление проходит.*одну из перечисленных болезней/i);
  assert.match(levitate.text, /предмет, он должен быть незакреплённым.*500 фунтов/);
  assert.match(sanctuary.text, /защищённое существо наносит урон другому существу/);
  for (const card of [contagion, levitate, sanctuary]) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nИсправление Книги игрока 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, card === contagion ? [...old.links, 'srd51:2014:mechanic:poisoned'].sort() : old.links);
    assert.deepEqual({ ...card.source, version: old.source.version }, old.source);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
  const materials = spellMaterialReferences([contagion, levitate, sanctuary]);
  assert.deepEqual(materials.map(row => row.catalogId), [levitate.id, sanctuary.id]);
  assert.match(materials[0].materials.description, /кожан/);
  assert.match(materials[1].materials.description, /зеркал/);
});

test('the 2014 spell boundaries install together, preserve other cards and roll back exactly', t => {
  const batch = 'phb-spell-boundaries';
  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'phb-targets-and-summons');
  const previous = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.deepEqual(new Set(update('--preview').pending), new Set(phbSpellBoundaryIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  const unrelated = row => !phbSpellBoundaryIds.includes(row.id);
  assert.deepEqual(rows().filter(unrelated), previous.filter(unrelated));
  for (const id of phbSpellBoundaryIds) {
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id })).entry, bundledSpells.find(entry => entry.id === id));
  }
  assert.equal(update('--rollback').changed, 3);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--rollback').changed, 0);

  const personal = fixture(t, entries => entries.map(entry => entry.id === phbSpellBoundaryIds[2]
    ? { ...entry, text: 'Условие мастера.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', batch), /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});

test('the 2014 cards explain aura visibility and sensing through the scrying sensor', () => {
  const [detect, scrying] = spellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(detect.text, /слабую ауру видимых в этой области существ и предметов, на которых есть магия/);
  assert.match(detect.text, /Присутствие магии можно почувствовать через большинство преград/);
  assert.match(scrying.text, /Через сенсор видишь и слышишь происходящее/);
  assert.match(scrying.text, /в пределах 10 футов от цели/);
  assert.match(scrying.text, /Сенсор появляется там и остаётся неподвижным/);
  const [material] = spellMaterialReferences([scrying]);
  assert.equal(material.catalogId, scrying.id);
  assert.match(material.materials.price.text, /1000 зм/);
  for (const card of bundledSpells.filter(allowlisted)) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.equal(card.source.url, old.source.url);
    assert.notEqual(card.source.version, old.source.version);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
});

test('release update and rollback affect only the reviewed pair, including on retry', t => {
  const { database, catalog, rows } = fixture(t);
  const old = rows();
  assert.deepEqual(updateReviewedSpellClarifications(database, '--preview'), { mode: '--preview', pending: spellIds, changed: 0 });
  assert.deepEqual(rows(), old);
  assert.equal(updateReviewedSpellClarifications(database, '--apply').changed, 2);
  assert.equal(updateReviewedSpellClarifications(database, '--apply').changed, 0);
  assert.deepEqual(rows().filter(row => !allowlisted(row)), old.filter(row => !allowlisted(row)));
  assert.equal(rows().length, old.length);
  for (const card of bundledSpells.filter(allowlisted)) {
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.equal(updateReviewedSpellClarifications(database, '--rollback').changed, 2);
  assert.deepEqual(rows(), old);
  assert.equal(updateReviewedSpellClarifications(database, '--rollback').changed, 0);
});

test('an absent or edited card stops the complete update before any write', t => {
  for (const changes of [
    entries => entries.filter(entry => entry.id !== spellIds[1]),
    entries => entries.map(entry => entry.id === spellIds[1] ? { ...entry, text: 'Ручное описание.' } : entry),
  ]) {
    const { database, rows } = fixture(t, changes);
    const old = rows();
    assert.throws(() => updateReviewedSpellClarifications(database, '--apply'), /Missing installed spell|Unreviewed version/);
    assert.deepEqual(rows(), old);
  }
});

test('teleportation and control cards explain their respective action and destination boundaries', () => {
  const [circle, door, dominate] = teleportationAndControlSpellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(circle.text, /При сотворении можно развернуть действие круга/);
  assert.match(circle.text, /те же ограничения действуют при выходе/);
  assert.match(circle.text, /целям снаружи ту же защиту/);
  assert.match(door.text, /предметы, если способен нести их суммарный вес/);
  assert.match(door.text, /Ты получаешь 4d6 урона силовым полем, и спутник, если он есть/);
  assert.match(dominate.text, /только действия, которые ты выбираешь/);
  assert.match(dominate.text, /использовать реакцию, потрать и свою реакцию/);
  assert.match(spellMaterialReferences([circle])[0].materials.price.text, /100 зм/);
  for (const card of [circle, door, dominate]) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.equal(card.source.url, old.source.url);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
});

test('the three-card update replays and rolls back without touching the previous batch', t => {
  const { database, catalog, rows } = fixture(t);
  const old = rows();
  const batch = 'teleportation-and-control';
  const affected = row => teleportationAndControlSpellIds.includes(row.id);
  const move = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.throws(() => updateReviewedSpellClarifications(database, '--apply', '__proto__'), /Unknown reviewed spell batch/);
  const preview = move('--preview');
  assert.equal(preview.changed, 0);
  assert.deepEqual(preview.pending.slice().sort(), teleportationAndControlSpellIds.slice().sort());
  assert.deepEqual(rows(), old);
  assert.equal(move('--apply').changed, 3);
  assert.equal(move('--apply').changed, 0);
  assert.deepEqual(rows().filter(row => !affected(row)), old.filter(row => !affected(row)));
  for (const card of bundledSpells.filter(affected)) {
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.equal(move('--rollback').changed, 3);
  assert.equal(move('--rollback').changed, 0);
  assert.deepEqual(rows(), old);
});

test('a personal edit rejects the three-card update atomically', t => {
  const edited = teleportationAndControlSpellIds[1];
  const { database, rows } = fixture(t, entries => entries.map(entry => entry.id === edited
    ? { ...entry, text: 'Ручное уточнение.' }
    : entry));
  const old = rows();
  assert.throws(() => updateReviewedSpellClarifications(database, '--apply', 'teleportation-and-control'),
    /Unreviewed version/);
  assert.deepEqual(rows(), old);
});


test('Animal Friendship restores the higher-slot rule and safely updates only its published card', t => {
  const { database, catalog, rows } = fixture(t);
  const old = rows();
  const card = bundledSpells.find(entry => entry.id === animalFriendshipSpellId);
  const previous = priorEntries.find(entry => entry.id === card.id);
  const apply = mode => updateReviewedSpellClarifications(database, mode, 'animal-friendship');
  assert.match(card.text, /За каждый круг ячейки выше первого можно выбрать ещё одного зверя/);
  assert.match(card.text, /При Интеллекте 4 или выше заклинание не действует/);
  assert.deepEqual(card.spell, previous.spell);
  assert.deepEqual(card.links, previous.links);
  assert.equal(card.source.url, previous.source.url);
  assert.ok(isReviewedCatalogEntry(card));
  assert.match(spellMaterialReferences([card])[0].materials.description, /Кусочек еды/);
  assert.deepEqual(apply('--preview').pending, [animalFriendshipSpellId]);
  assert.deepEqual(rows(), old);
  assert.equal(apply('--apply').changed, 1);
  assert.equal(apply('--apply').changed, 0);
  assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  const other = row => row.id !== animalFriendshipSpellId;
  assert.deepEqual(rows().filter(other), old.filter(other));
  assert.equal(apply('--rollback').changed, 1);
  assert.deepEqual(rows(), old);

  const personal = fixture(t, entries => entries.map(entry => entry.id === card.id
    ? { ...entry, text: 'Ручное уточнение.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', 'animal-friendship'),
    /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});


test('Glyph of Warding and Slow distinguish trigger, target and casting outcomes in 2014', () => {
  const [ward, slow] = wardAndSlowSpellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(ward.text, /сдвинуть поверхность или предмет более чем на 10 футов/);
  assert.match(ward.text, /Эффект появится только после срабатывания руны/);
  assert.match(ward.text, /ею становится существо, активировавшее руну/);
  assert.match(ward.text, /это существо становится центром/);
  assert.match(ward.text, /сфера радиусом 20 футов с центром на руне/);
  assert.match(ward.text, /Тип урона выбирается при создании руны/);
  assert.match(ward.text, /ловушки появляются как можно ближе к тому, кто активировал руну/);
  assert.match(ward.text, /действует всю свою обычную длительность/);
  assert.match(slow.text, /На 1–10 оно срабатывает в обычном порядке/);
  assert.match(slow.text, /На 11–20 существо должно завершить сотворение действием в свой следующий ход/);
  assert.match(slow.text, /Если потратить это действие не удаётся, отложенное заклинание пропадает/);
  const material = spellMaterialReferences([ward, slow]);
  assert.equal(material.length, 2);
  assert.match(material[0].materials.price.text, /200 зм/);
  assert.match(material[1].materials.description, /паток/);
  for (const card of [ward, slow]) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.equal(card.source.url, old.source.url);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
});

test('the ward-and-slow batch updates exactly two published cards, preserving earlier spell updates', t => {
  const { database, rows } = fixture(t);
  for (const name of ['divination', 'teleportation-and-control', 'animal-friendship']) {
    updateReviewedSpellClarifications(database, '--apply', name);
  }
  const previous = rows();
  const move = mode => updateReviewedSpellClarifications(database, mode, 'ward-and-slow');
  assert.deepEqual(move('--preview').pending, wardAndSlowSpellIds);
  assert.deepEqual(rows(), previous);
  assert.equal(move('--apply').changed, 2);
  assert.equal(move('--apply').changed, 0);
  const other = row => !wardAndSlowSpellIds.includes(row.id);
  assert.deepEqual(rows().filter(other), previous.filter(other));
  assert.equal(move('--rollback').changed, 2);
  assert.deepEqual(rows(), previous);

  const personal = fixture(t, entries => entries.map(entry => entry.id === wardAndSlowSpellIds[1]
    ? { ...entry, text: 'Ручное уточнение.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', 'ward-and-slow'),
    /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});


test('PHB 2014 corrections are signed notes alongside the original SRD rules', () => {
  const [lightning, colors, sleet] = phbErrataNoteSpellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(lightning.text, /Молния бьёт по видимой точке под облаком/);
  assert.match(lightning.text, /в пределах дистанции/i);
  assert.match(colors.text, /Ослепление длится до конца твоего следующего хода/);
  assert.match(sleet.text, /кто начинает свой ход в области и уже концентрируется/);
  for (const card of [lightning, colors, sleet]) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.ok(card.text.startsWith(old.text + '\nИсправление Книги игрока 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.equal(card.source.url, old.source.url);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
  const materials = spellMaterialReferences([lightning, colors, sleet]);
  assert.deepEqual(materials.map(row => row.catalogId), [colors.id, sleet.id]);
  assert.match(materials[0].materials.description, /порошк/);
  assert.match(materials[1].materials.description, /пыли/);
});

test('PHB notes have an isolated exact SQLite update and preserve personal spell text', t => {
  const { database, rows } = fixture(t);
  for (const batch of ['divination', 'teleportation-and-control', 'animal-friendship', 'ward-and-slow']) {
    updateReviewedSpellClarifications(database, '--apply', batch);
  }
  const previous = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'phb-errata-notes');
  assert.equal(update('--preview').pending.length, 3);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  const unrelated = row => !phbErrataNoteSpellIds.includes(row.id);
  assert.deepEqual(rows().filter(unrelated), previous.filter(unrelated));
  assert.equal(update('--rollback').changed, 3);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--rollback').changed, 0);

  const personal = fixture(t, entries => entries.map(entry => entry.id === phbErrataNoteSpellIds[1]
    ? { ...entry, text: 'Ручное уточнение.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', 'phb-errata-notes'),
    /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});


test('target and summoning corrections preserve forms, materials and earlier published changes', t => {
  const [acid, familiar, steed, servant] = phbTargetsAndSummonsSpellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(acid.text, /одно видимое существо или два видимых существа/);
  assert.match(acid.text, /между ними должно быть не больше 5 футов/);
  assert.match(familiar.text, /уходит в карманное измерение, всё, что было на нём или что он нёс, остаётся там, где он исчез/);
  assert.match(steed.text, /Связь в пределах 1 мили двусторонняя/);
  assert.match(servant.text, /бесформенная сила имеет Средний размер/);
  for (const card of [acid, familiar, steed, servant]) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.ok(card.text.startsWith(old.text + '\nИсправление Книги игрока 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
  const materials = spellMaterialReferences([acid, familiar, steed, servant]);
  assert.deepEqual(materials.map(row => row.catalogId), [familiar.id, servant.id]);
  assert.match(materials[0].materials.price.text, /10 зм/);

  const { database, rows } = fixture(t);
  for (const batch of ['divination', 'teleportation-and-control', 'animal-friendship', 'ward-and-slow', 'phb-errata-notes']) {
    updateReviewedSpellClarifications(database, '--apply', batch);
  }
  const previous = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'phb-targets-and-summons');
  assert.equal(update('--preview').pending.length, 4);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 4);
  assert.equal(update('--apply').changed, 0);
  const unrelated = row => !phbTargetsAndSummonsSpellIds.includes(row.id);
  assert.deepEqual(rows().filter(unrelated), previous.filter(unrelated));
  assert.equal(update('--rollback').changed, 4);
  assert.deepEqual(rows(), previous);

  const personal = fixture(t, entries => entries.map(entry => entry.id === acid.id
    ? { ...entry, text: 'Ручное уточнение.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', 'phb-targets-and-summons'),
    /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});
