import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { animalFriendshipSpellId, darkvisionReferenceIds, phbErrataNoteSpellIds, phbSpellBoundaryIds, phbTargetsAndSummonsSpellIds, sageAdviceConjurationSpellIds, sageAdviceDamageAndActionSpellIds, sageAdviceSpellDetailIds, sageAdviceSpellIds, sageAdviceSpellOptionIds, sageAdviceSpellCastingIds, spellIds, teleportationAndControlSpellIds, wardAndSlowSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const oldBundle = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const allowlisted = entry => spellIds.includes(entry.id);
const reviewedIds = new Set([...spellIds, ...teleportationAndControlSpellIds, animalFriendshipSpellId,
  ...wardAndSlowSpellIds, ...phbErrataNoteSpellIds, ...phbTargetsAndSummonsSpellIds,
  ...phbSpellBoundaryIds, ...darkvisionReferenceIds, ...sageAdviceSpellIds, ...sageAdviceSpellDetailIds,
  ...sageAdviceConjurationSpellIds, ...sageAdviceDamageAndActionSpellIds, ...sageAdviceSpellOptionIds, ...sageAdviceSpellCastingIds]);
const selected = entry => reviewedIds.has(entry.id);
const historicalElementals = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/conjure-minor-elementals-prior.json', import.meta.url), 'utf8'));
const historicalBinding = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/planar-binding-timing-prior.json', import.meta.url), 'utf8'));
const historicalWoodland = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/woodland-and-animal-forms-prior.json', import.meta.url), 'utf8'));
const historicalFindSteed = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/mounted-combat-references-prior.json', import.meta.url), 'utf8'));
const historicalFindFamiliar = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/chain-familiar-references-prior.json', import.meta.url), 'utf8'));
const historicalSuggestion = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/suggestion-charmed-prior.json', import.meta.url), 'utf8'));
const historicalMainRules = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-10/phb-errata-main-rules-prior.json', import.meta.url), 'utf8'));
const historicalMoreRules = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-10/phb-errata-targets-and-timing-prior.json', import.meta.url), 'utf8'));
const historicalCards = new Map([
  ...validateCatalog(historicalMoreRules),
  ...validateCatalog(historicalMainRules),
  ...validateCatalog(historicalSuggestion).filter(entry => entry.id === 'srd51:2014:spell:suggestion'),
  ...validateCatalog(historicalFindFamiliar),
  ...validateCatalog(historicalFindSteed).filter(entry => entry.id === 'srd51:2014:spell:find-steed'),
  ...validateCatalog(historicalElementals), ...validateCatalog(historicalBinding), ...validateCatalog(historicalWoodland),
]
  .map(entry => [entry.id, entry]));
const reviewedCards = validateCatalog(bundledCatalog().bundle).filter(selected)
  .map(entry => historicalCards.get(entry.id) ?? entry);
const priorBundleEntries = validateCatalog(oldBundle);
const priorById = new Map(priorBundleEntries.map(entry => [entry.id, entry]));
const fixtureIds = new Set(priorBundleEntries.filter(selected).map(entry => entry.id));
for (const card of reviewedCards) for (const link of card.links) fixtureIds.add(link);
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

test('2014 Sage Advice distinguishes a hit, actual damage, and a spent action', t => {
  const cards = sageAdviceDamageAndActionSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
  const [chill, guardian, cloud] = cards;
  assert.match(chill.text, /После попадания.*даже если некротический урон полностью предотвратил иммунитет/);
  assert.match(guardian.text, /вычитается фактически нанесённый урон.*Если при успешном спасброске цель получила 10 урона, запас уменьшается на 10/);
  assert.match(cloud.text, /может перемещаться, использовать бонусное действие и реакцию/);
  for (const card of cards) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.deepEqual({ ...card.source, version: old.source.version }, old.source);
  }
  const materials = spellMaterialReferences(cards);
  assert.deepEqual(materials.map(record => record.catalogId), [cloud.id]);
  assert.match(materials[0].materials.description, /яйцо/i);

  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'sage-advice-conjuration');
  const previous = rows();
  const batch = 'sage-advice-damage-and-actions';
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceDamageAndActionSpellIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  for (const card of cards) assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  assert.equal(update('--rollback').changed, 3);
  assert.deepEqual(rows(), previous);

  const personal = fixture(t, entries => entries.map(entry => entry.id === chill.id
    ? { ...entry, text: 'Условие мастера о лечении.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', batch), /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});

test('2014 Sage Advice distinguishes group choices from the lasting result of instant animation', t => {
  const cards = sageAdviceConjurationSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
  const [animals, elementals, woodland, animate] = cards;
  assert.match(animals.text, /Конкретных зверей определяет мастер.*отдельные существа, поэтому рой не подходит/);
  assert.match(animals.text, /Магический ли урон.*определяется его характеристиками и условиями заклинания/);
  assert.match(elementals.text, /Конкретных элементалей в рамках этого варианта определяет мастер/);
  assert.match(woodland.text, /Конкретных фей в рамках этого варианта определяет мастер/);
  assert.match(animate.text, /продолжает существовать после «Рассеивания магии» и в области «Преграды магии»/);
  for (const card of cards) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual({ ...card.source, version: old.source.version }, old.source);
  }
  const latestWoodland = validateCatalog(bundledCatalog().bundle).find(entry => entry.id === woodland.id);
  const materials = spellMaterialReferences([latestWoodland, animate]);
  assert.deepEqual(materials.map(record => record.catalogId), [woodland.id, animate.id]);
  assert.match(materials[0].materials.description, /падуб/i);
  assert.match(materials[1].materials.description, /кров/i);

  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'sage-advice-dispel-and-heroism');
  updateReviewedSpellClarifications(database, '--apply', 'sage-advice-spell-details');
  const previous = rows();
  const batch = 'sage-advice-conjuration';
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceConjurationSpellIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 4);
  assert.equal(update('--apply').changed, 0);
  for (const card of cards) assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  assert.deepEqual(catalog.lookup(new URLSearchParams({ id: animate.id })).related.map(card => card.id), [
    'srd51:2014:monster:skeleton', 'srd51:2014:monster:zombie',
    'srd51:2014:spell:antimagic-field', 'srd51:2014:spell:dispel-magic',
  ]);
  assert.equal(update('--rollback').changed, 4);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--rollback').changed, 0);

  const personal = fixture(t, entries => entries.map(entry => entry.id === 'srd51:2014:spell:dispel-magic'
    ? { ...entry, text: 'Условие мастера о рассеивании.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', batch),
    /Unreviewed linked catalog card/);
  assert.deepEqual(personal.rows(), edited);
});

test('2014 Sage Advice preserves five spells and explains their specific limits', t => {
  const currentCards = sageAdviceSpellDetailIds.map(id => reviewedCards.find(entry => entry.id === id));
  const priorHitPointCards = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/spell-hit-point-boundaries-prior.json', import.meta.url), 'utf8'));
  const priorPolymorph = validateCatalog(priorHitPointCards).find(entry => entry.id === 'srd51:2014:spell:polymorph');
  const cards = currentCards.map(card => card.id === priorPolymorph.id ? priorPolymorph : card);
  const [mistyStep, polymorph, illusion, suggestion, laughter] = cards;
  assert.match(mistyStep.text, /Вместе с тобой телепортируется надетое и несомое снаряжение/);
  assert.match(polymorph.text, /может продолжать концентрацию на заклинании, наложенном до превращения/);
  assert.match(polymorph.text, /Другие действующие на цели эффекты, в том числе заклинания, сохраняются при замене её характеристик/);
  assert.match(illusion.text, /неподвижный предмет.*Туман и другие атмосферные явления/);
  assert.match(suggestion.text, /Вначале произнеси словесный компонент.*Само внушение произнеси отдельно следом/);
  assert.match(laughter.text, /становится недееспособной, даже если она не может упасть ничком/);
  for (const card of cards) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.deepEqual({ ...card.source, version: old.source.version }, old.source);
  }
  const materials = new Map(spellMaterialReferences(currentCards).map(item => [item.catalogId, item.materials.description]));
  assert.deepEqual(new Set(materials.keys()), new Set(cards.slice(1).map(card => card.id)));
  assert.equal(materials.get(polymorph.id), 'Кокон гусеницы.');
  assert.match(materials.get(illusion.id), /шерст/i);
  assert.match(materials.get(suggestion.id), /язык змеи/i);
  assert.match(materials.get(laughter.id), /перо/i);

  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'sage-advice-dispel-and-heroism');
  const previous = rows();
  const batch = 'sage-advice-spell-details';
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceSpellDetailIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 5);
  assert.equal(update('--apply').changed, 0);
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  for (const card of cards) assert.deepEqual(lookup(card.id).entry, card);
  assert.deepEqual(lookup(polymorph.id).related.map(item => item.id), ['srd51:2014:mechanic:concentration']);
  assert.equal(update('--rollback').changed, 5);
  assert.deepEqual(rows(), previous);
  assert.equal(update('--rollback').changed, 0);

  const personal = fixture(t, entries => entries.map(entry => entry.id === polymorph.id
    ? { ...entry, text: 'Условие мастера о превращении.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', batch), /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});

test('2014 Sage Advice explains dispelling one target and suppression of fright', t => {
  const [dispel, heroism] = sageAdviceSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
  assert.match(dispel.text, /«Благословение» действует на троих, двое остальных сохраняют его/);
  assert.match(dispel.text, /сработать сразу после появления эффекта/);
  assert.match(dispel.text, /Урон и лечение от мгновенного заклинания уже произошли и сохраняются/);
  assert.match(heroism.text, /подавляет уже действующий испуг на время заклинания/);
  assert.match(heroism.text, /испуга ещё не истёк и его не сняли/);
  assert.match(heroism.text, /выбирает прежнее или новое значение/);
  for (const card of [dispel, heroism]) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual({ ...card.source, version: old.source.version }, old.source);
  }
  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'darkvision-reference');
  const before = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'sage-advice-dispel-and-heroism');
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  assert.deepEqual(lookup(dispel.id).related.map(card => card.id),
    ['srd51:2014:spell:bless', 'srd51:2014:spell:counterspell']);
  assert.deepEqual(lookup(heroism.id).related.map(card => card.id),
    ['srd51:2014:mechanic:frightened']);
  assert.equal(update('--rollback').changed, 2);
  assert.deepEqual(rows(), before);
  assert.equal(update('--rollback').changed, 0);
});

test('Darkvision opens the shared rule and its magical darkness exception', t => {
  const [spellId, ruleId] = darkvisionReferenceIds;
  const [spell, rule] = darkvisionReferenceIds.map(id => reviewedCards.find(entry => entry.id === id));
  const oldSpell = priorById.get(spellId);
  const oldRule = priorById.get(ruleId);
  const darknessId = 'srd51:2014:spell:darkness';

  assert.equal(spell.text, oldSpell.text);
  assert.match(spell.text, /60 футов/);
  assert.deepEqual(spell.spell, oldSpell.spell);
  assert.deepEqual(spell.links, [ruleId]);
  assert.match(spellMaterialReferences([spell])[0].materials.description, /морков/);
  assert.ok(rule.text.startsWith(oldRule.text + '\nИсправление Книги игрока 2014. '));
  assert.match(rule.text, /тусклый свет виден как яркий, а темнота — как тусклый свет/);
  assert.match(rule.text, /зрительное Восприятие всё ещё с помехой/);
  assert.match(rule.text, /не позволяет видеть сквозь заклинание «Тьма»/);
  assert.deepEqual(rule.mechanic, oldRule.mechanic);
  assert.deepEqual(rule.links, [...oldRule.links, darknessId].sort());

  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'phb-spell-boundaries');
  const before = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'darkvision-reference');
  assert.deepEqual(new Set(update('--preview').pending), new Set(darkvisionReferenceIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  assert.deepEqual(lookup(spellId).related.map(card => card.id), [ruleId]);
  assert.ok(lookup(ruleId).related.some(card => card.id === darknessId));
  assert.deepEqual(lookup(darknessId).entry, priorById.get(darknessId));
  assert.equal(update('--rollback').changed, 2);
  assert.deepEqual(rows(), before);
  assert.equal(update('--rollback').changed, 0);

  const personal = fixture(t, entries => entries.map(entry => entry.id === ruleId
    ? { ...entry, text: 'Условие мастера о тёмном зрении.' } : entry));
  const edited = personal.rows();
  assert.throws(() => updateReviewedSpellClarifications(personal.database, '--apply', 'darkvision-reference'),
    /Unreviewed version/);
  assert.deepEqual(personal.rows(), edited);
});

test('new links require an installed reviewed chain before preview or apply', t => {
  for (const [batch, id] of [
    ['darkvision-reference', 'srd51:2014:spell:darkness'],
    ['phb-spell-boundaries', 'srd51:2014:mechanic:poisoned'],
  ]) {
    for (const [changes, error] of [
      [entries => entries.filter(entry => entry.id !== id), /Missing linked catalog card/],
      [entries => entries.map(entry => entry.id === id ? { ...entry, text: 'Условие мастера.' } : entry),
        /Unreviewed linked catalog card/],
    ]) {
      const { database, rows } = fixture(t, changes);
      const before = rows();
      for (const mode of ['--preview', '--apply']) {
        assert.throws(() => updateReviewedSpellClarifications(database, mode, batch), error);
        assert.deepEqual(rows(), before);
      }
    }
  }
});

test('rollback can remove a newly broken link', t => {
  const { database, rows } = fixture(t);
  const id = 'srd51:2014:spell:darkness';
  const old = rows().filter(row => row.id !== id);
  const update = mode => updateReviewedSpellClarifications(database, mode, 'darkvision-reference');
  assert.equal(update('--apply').changed, 2);
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run(id);
  assert.throws(() => update('--preview'), /Missing linked catalog card/);
  assert.equal(update('--rollback').changed, 2);
  assert.deepEqual(rows(), old);
});

test('2014 spell boundaries show the alternative rule and keep the original card data', () => {
  const [contagion, levitate, sanctuary] = phbSpellBoundaryIds.map(id => reviewedCards.find(entry => entry.id === id));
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
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id })).entry, reviewedCards.find(entry => entry.id === id));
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
  const [detect, scrying] = spellIds.map(id => reviewedCards.find(entry => entry.id === id));
  assert.match(detect.text, /слабую ауру видимых в этой области существ и предметов, на которых есть магия/);
  assert.match(detect.text, /Присутствие магии можно почувствовать через большинство преград/);
  assert.match(scrying.text, /Через сенсор видишь и слышишь происходящее/);
  assert.match(scrying.text, /в пределах 10 футов от цели/);
  assert.match(scrying.text, /Сенсор появляется там и остаётся неподвижным/);
  const [material] = spellMaterialReferences([scrying]);
  assert.equal(material.catalogId, scrying.id);
  assert.match(material.materials.price.text, /1000 зм/);
  for (const card of reviewedCards.filter(allowlisted)) {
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
  for (const card of reviewedCards.filter(allowlisted)) {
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
    assert.throws(() => updateReviewedSpellClarifications(database, '--apply'), /Missing installed catalog card|Unreviewed version/);
    assert.deepEqual(rows(), old);
  }
});

test('teleportation and control cards explain their respective action and destination boundaries', () => {
  const [circle, door, dominate] = teleportationAndControlSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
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
  for (const card of reviewedCards.filter(affected)) {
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
  const card = reviewedCards.find(entry => entry.id === animalFriendshipSpellId);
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
  const [ward, slow] = wardAndSlowSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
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
  const [lightning, colors, sleet] = phbErrataNoteSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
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
  const [acid, familiar, steed, servant] = phbTargetsAndSummonsSpellIds.map(id => reviewedCards.find(entry => entry.id === id));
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


test('2014 spell option clarifications keep movement, AC, healing and action contexts distinct', () => {
  const [jump, armor, berries, haste, binding] = sageAdviceSpellOptionIds.map(id => reviewedCards.find(card => card.id === id));
  assert.match(jump.text, /Каждый фут прыжка расходует фут перемещения/);
  assert.match(jump.text, /разбег тратит его по обычным правилам.*Рывок/);
  assert.match(armor.text, /Щит можно использовать вместе с этим заклинанием/);
  assert.match(armor.text, /рассчитать базовый КД, выбери один/);
  assert.match(berries.text, /Поборник жизни.*ячейкой 1-го круга, каждая ягода восстанавливает 4 хита/);
  assert.match(berries.text, /Для обычного применения сохраняется 1 хит на ягоду/);
  assert.match(haste.text, /Активация магического предмета действием использует собственное действие активации/);
  assert.match(haste.text, /«Использование предмета», полученное от «Ускорения», для такой активации не подходит/);
  assert.match(binding.text, /Узы связывают уже присутствующую подходящую цель/);
  assert.match(binding.text, /Во время всего сотворения цель остаётся в пределах дистанции/);
  const cards = [jump, armor, berries, haste, binding];
  for (const card of cards) {
    const old = priorById.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual({ ...card, text: old.text, source: { ...card.source, version: old.source.version } }, old);
  }
  const materialCards = cards.map(card => card.id === binding.id
    ? validateCatalog(bundledCatalog().bundle).find(entry => entry.id === binding.id) : card);
  const materials = new Map(spellMaterialReferences(materialCards).map(ref => [ref.catalogId, ref.materials]));
  assert.match(materials.get(jump.id).description, /лапка кузнечика/);
  assert.match(materials.get(armor.id).description, /кожи/);
  assert.match(materials.get(berries.id).description, /омелы/);
  assert.match(materials.get(haste.id).description, /солодки/);
  assert.match(materials.get(binding.id).price.text, /не менее 1000 зм/);
  assert.equal(materials.get(binding.id).consumption.kind, 'consumed');
});

test('the spell option batch updates exactly five cards and preserves other published clarifications', t => {
  const { database, catalog, rows } = fixture(t);
  updateReviewedSpellClarifications(database, '--apply', 'sage-advice-damage-and-actions');
  const previous = rows();
  const batch = 'sage-advice-spell-options';
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceSpellOptionIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 5);
  assert.equal(update('--apply').changed, 0);
  const unrelated = row => !sageAdviceSpellOptionIds.includes(row.id);
  assert.deepEqual(rows().filter(unrelated), previous.filter(unrelated));
  for (const id of sageAdviceSpellOptionIds) assert.deepEqual(catalog.lookup(new URLSearchParams({ id })).entry, reviewedCards.find(card => card.id === id));
  assert.equal(update('--rollback').changed, 5);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), previous);
});


test('three 2014 combat spell notes distinguish area, casting and later effects', t => {
  const snapshot = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/spell-casting-boundaries-prior.json', import.meta.url), 'utf8'));
  const predecessors = new Map(validateCatalog(snapshot).map(card => [card.id, card]));
  const [fireball, weapon, counter] = sageAdviceSpellCastingIds.map(id => reviewedCards.find(card => card.id === id));
  assert.match(fireball.text, /Огонь может огибать углы внутри области.*предел остаётся 20 футов от точки происхождения/);
  assert.match(weapon.text, /В ход сотворения бонусным действием.*заговор со временем накладывания 1 действие/);
  assert.match(weapon.text, /В последующие ходы управление уже созданным оружием.*оставляет обычное действие для заклинания/);
  assert.match(counter.text, /видишь, как существо в пределах 60 футов от тебя накладывает заклинание/);
  assert.match(counter.text, /Реакцию можно потратить в свой ход при подходящем триггере/);
  assert.match(counter.text, /в свой ход ты сотворяешь заклинание бонусным действием.*только заговор со временем накладывания 1 действие.*«Контрзаклинание» в этот ход реакцией применить нельзя/);
  for (const card of [fireball, weapon, counter]) {
    const old = predecessors.get(card.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual({ ...card, text: old.text, source: { ...card.source, version: old.source.version } }, old);
    assert.ok(isReviewedCatalogEntry(old), old.id);
  }
  assert.ok(isReviewedCatalogEntry(priorById.get(counter.id)));
  const materials = spellMaterialReferences([fireball, weapon, counter]);
  assert.deepEqual(materials.map(ref => ref.catalogId), [fireball.id]);
  assert.match(materials[0].materials.description, /сер[аы]/);

  const { database, catalog, rows } = fixture(t, entries => entries.map(card => predecessors.get(card.id) ?? card));
  const previous = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'sage-advice-spell-casting');
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceSpellCastingIds));
  assert.deepEqual(rows(), previous);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(catalog.lookup(new URLSearchParams({ id: counter.id })).entry, counter);
  assert.equal(update('--rollback').changed, 3);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), previous);
  assert.match(catalog.lookup(new URLSearchParams({ id: counter.id })).entry.text, /в пределах 60 футов от тебя/);
});


test('the original Counterspell rollout reverses all three cards to their installed versions', t => {
  const { database, catalog, rows } = fixture(t);
  const old = rows();
  const id = 'srd51:2014:spell:counterspell';
  const batch = 'sage-advice-spell-casting-from-original';
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  assert.throws(() => updateReviewedSpellClarifications(database, '--apply', 'sage-advice-spell-casting'), /Unreviewed version/);
  assert.deepEqual(rows(), old);
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceSpellCastingIds));
  assert.equal(update('--apply').changed, 3);
  assert.match(catalog.lookup(new URLSearchParams({ id })).entry.text, /в пределах 60 футов от тебя/);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--rollback').changed, 3);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), old);
});
