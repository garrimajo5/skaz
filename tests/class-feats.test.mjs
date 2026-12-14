import { startupOptions } from '../server/startup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { previewClassLevel } from '../server/class-progression.mjs';
import { advancementView } from '../server/class-advancement-view.mjs';

const grapplerId = 'legacy:2014:mechanic:feat-grappler';
const readPack = name => JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8'));
const featPack = readPack('legacy-2014-phb-feats-first.json');
const install = store => store.catalog.importEntries(featPack, { apply: true, withBundledLinks: true });
const header = store => ({ mutationId: randomUUID(), expectedRevision: store.read().revision, characterId: store.read().context.characterId });
const lookup = store => id => store.catalog.lookup(new URLSearchParams({ id })).entry;

function prepare(store) {
  store.saveCharacterStats({ ...header(store), stats: { ...templateStats, abilities: { ...templateStats.abilities, str: 10 } } });
  store.saveCharacterSheet({ ...header(store), sheet: { ruleset: '5e-2014', ancestry: '', className: 'fighter', subclass: '', level: 5, counters: [] } });
}

function advancement(store, selected) {
  const snapshot = store.read();
  const classId = snapshot.advancement?.classId || 'fighter';
  const fromLevel = snapshot.characterSheet.level;
  const toLevel = fromLevel + 1;
  const plan = previewClassLevel({ classId, fromLevel, toLevel, constitution: snapshot.characterStats.abilities.con });
  return { ...header(store), classId, fromLevel, hpMethod: 'fixed', hpRoll: null,
    choices: selected ? { [classId + ':' + toLevel + ':ability-score-improvement-or-feat']: selected } : {},
    reviewedFeatures: plan.requiresFeatureReview };
}

test('Fighter level six selects a reviewed feat with an unmet prerequisite, persists once, and preserves it on later levels', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => { store.close(); receiver.close(); });
  prepare(store);
  install(store);
  const former = store.read();
  const view = advancementView(former, 'fighter', lookup(store));
  assert.equal(view.featOptions.length, 8);
  assert.match(view.featOptions.find(feat => feat.id === grapplerId).warnings[0], /Сила 13/);
  const command = advancement(store, { feat: { catalogId: grapplerId } });
  const saved = store.advanceCharacter(command);
  assert.equal(saved.characterSheet.level, 6);
  assert.deepEqual(saved.characterStats.abilities, former.characterStats.abilities);
  assert.equal(saved.state.maxHp, former.state.maxHp + 8);
  assert.deepEqual(saved.classFeats, [{ classId: 'fighter', classLevel: 6, name: 'Борец', catalogId: grapplerId, agreedWithGm: false }]);
  assert.equal(store.advanceCharacter(command).replayed, true);
  assert.throws(() => store.advanceCharacter({ ...command, mutationId: randomUUID() }), { status: 409 });

  const seven = advancementView(store.read(), 'fighter', lookup(store));
  assert.equal(seven.featOptions, undefined);
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId } })), { status: 422 });
  assert.deepEqual(store.advanceCharacter(advancement(store)).classFeats, saved.classFeats);
  const eight = advancementView(store.read(), 'fighter', lookup(store));
  assert.match(eight.featOptions.find(feat => feat.id === grapplerId).warnings.join(' '), /повторно/);
  const repeat = store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId, agreedWithGm: true } }));
  assert.equal(repeat.classFeats.length, 2);
  assert.equal(repeat.classFeats[1].agreedWithGm, true);
  assert.throws(() => store.exportActive(12), { status: 409 });
  for (const version of [13, 14, 15, 16]) {
    const file = store.exportActive(version);
    const expected = lookup(store)(grapplerId);
    assert.deepEqual(file.catalog.entries.filter(entry => entry.id === grapplerId), [expected]);
    assert.ok(expected.links.length > 0);
    for (const id of expected.links) assert.ok(file.catalog.entries.some(entry => entry.id === id));
    const imported = receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file });
    assert.deepEqual(imported.classFeats, repeat.classFeats);
    assert.deepEqual(receiver.catalog.lookup(new URLSearchParams({id:grapplerId})).entry, expected);
    assert.deepEqual(imported.advancement, repeat.advancement);
    assert.deepEqual(receiver.exportActive(version).advancement, file.advancement);
  }
  const bad = store.exportActive(15);
  bad.advancement.events.find(event => event.level === 7).feat = { catalogId: grapplerId, agreedWithGm: false };
  const before = receiver.read();
  assert.throws(() => receiver.importActive({ mutationId: randomUUID(), expectedRevision: before.revision, destination: 'new-campaign', file: bad }), { status: 422 });
  assert.deepEqual(receiver.read(), before);
});

test('v16 rejects an edited feat snapshot but still imports older files with only the recorded feat ID', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => { store.close(); receiver.close(); });
  prepare(store);
  install(store);
  const original = store.advanceCharacter(advancement(store, { feat: { catalogId: grapplerId } }));
  const file = store.exportActive(16);
  const change = structuredClone(file);
  const record = change.catalog.entries.find(entry => entry.id === grapplerId);
  assert.ok(record);
  record.text = 'Вымышленная локальная правка.';
  const before = receiver.read();
  const importFile = file => receiver.importActive({mutationId:randomUUID(), expectedRevision:receiver.read().revision, destination:'new-campaign', file});
  assert.throws(() => importFile(change), { status: 422 });
  assert.deepEqual(receiver.read(), before);
  assert.throws(() => lookup(receiver)(grapplerId), { status: 404 });

  const previous = {...file,catalog:{schemaVersion:1,entries:[]}};
  const restored = importFile(previous);
  assert.deepEqual(restored.classFeats, original.classFeats);
  assert.deepEqual(receiver.exportActive(16).catalog.entries, []);

  receiver.catalog.importEntries({schemaVersion:1,entries:[{...record,links:[]}]},{apply:true});
  const withLocalCard = receiver.read();
  assert.throws(() => importFile(file), {status:409});
  assert.deepEqual(receiver.read(),withLocalCard);
  assert.equal(lookup(receiver)(grapplerId).text,record.text);
  assert.deepEqual(receiver.exportActive(16).catalog.entries,[]);
});



test('v13 and v16 keep an updated feat card when an older checked snapshot is imported', t => {
  const source = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const localReceiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => { source.close(); receiver.close(); localReceiver.close(); });
  prepare(source);
  install(source);
  install(receiver);
  const original = source.advanceCharacter(advancement(source, { feat: { catalogId: grapplerId, agreedWithGm: true } }));
  const current = lookup(receiver)(grapplerId);
  const prior = readPack('history/2026-12-13/feat-usage-prior.json').entries.find(entry => entry.id === grapplerId);
  assert.notDeepEqual(prior, current);
  assert.deepEqual(prior.links, current.links);

  const local = { ...current, links: [], text: 'Личное правило вымышленного героя.' };
  localReceiver.catalog.importEntries({ schemaVersion: 1, entries: [local] }, { apply: true });
  const localBefore = localReceiver.read();

  for (const version of [13, 16]) {
    const file = source.exportActive(version);
    file.catalog.entries = file.catalog.entries.map(entry => entry.id === grapplerId ? prior : entry);
    const before = receiver.read();
    const command = { mutationId: randomUUID(), expectedRevision: before.revision, destination: 'new-campaign', file };
    const accepted = receiver.importActive(command);
    assert.notEqual(accepted.context.campaignId, before.context.campaignId);
    assert.equal(accepted.revision, before.revision + 1);
    assert.deepEqual(accepted.advancement, original.advancement);
    assert.deepEqual(accepted.classFeats, original.classFeats);
    assert.deepEqual(lookup(receiver)(grapplerId), current);
    assert.equal(receiver.importActive(command).replayed, true);
    assert.equal(receiver.history().filter(row => row.mutationId === command.mutationId).length, 1);
    assert.deepEqual(receiver.exportActive(version).catalog.entries.find(entry => entry.id === grapplerId), current);

    assert.throws(() => localReceiver.importActive({ ...command, expectedRevision: localBefore.revision }), { status: 409 });
    assert.deepEqual(localReceiver.read(), localBefore);
    assert.deepEqual(lookup(localReceiver)(grapplerId), local);

    const edited = structuredClone(file);
    edited.catalog.entries.find(entry => entry.id === grapplerId).text = local.text;
    const updated = receiver.read();
    assert.throws(() => receiver.importActive({ ...command, file: edited, mutationId: randomUUID(), expectedRevision: updated.revision }), { status: 422 });
    assert.deepEqual(receiver.read(), updated);
  }
});


test('an installed personal dependency does not make an exported acquired feat unverifiable', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-export-dependency-'));
  const filename = join(directory, 'fixture.sqlite');
  const source = openStore(filename, { classAdvancement: true, featWrites: true });
  const receiver = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const db = new DatabaseSync(filename);
  t.after(() => { db.close(); source.close(); receiver.close(); rmSync(directory, { recursive: true, force: true }); });
  const alertId = 'legacy:2014:mechanic:feat-alert';
  prepare(source);
  install(source);
  source.advanceCharacter(advancement(source, { feat: { catalogId: grapplerId, agreedWithGm: true } }));
  source.advanceCharacter(advancement(source));
  const saved = source.advanceCharacter(advancement(source, { feat: { catalogId: alertId } }));
  const [directRuleId] = lookup(source)(grapplerId).links;
  const [linkedId] = lookup(source)(directRuleId).links;
  const linked = lookup(source)(linkedId);
  const former = source.exportActive(16);
  const snapshot = former.catalog.entries.find(entry => entry.id === linkedId);
  assert.deepEqual(snapshot, linked);
  const altered = { ...linked, text: 'Personal replacement of a linked rule.' };
  snapshot.text = altered.text;
  const receiverBefore = receiver.read();
  assert.throws(() => receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiverBefore.revision, destination: 'new-campaign', file: former }), { status: 422 });
  assert.deepEqual(receiver.read(), receiverBefore);
  assert.throws(() => lookup(receiver)(linkedId), { status: 404 });

  const replace = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  replace.run(JSON.stringify(altered), linkedId);
  const readBeforeExport = source.read();
  for (const version of [13, 14, 15, 16]) {
    const file = source.exportActive(version);
    assert.deepEqual(file.advancement, saved.advancement);
    assert.deepEqual(file.catalog.entries.map(entry => entry.id), [alertId]);
    const imported = receiver.importActive({ mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file });
    assert.deepEqual(imported.classFeats, saved.classFeats);
    assert.equal(lookup(receiver)(alertId).id, alertId);
    assert.throws(() => lookup(receiver)(grapplerId), { status: 404 });
  }
  db.prepare('DELETE FROM catalog_entries WHERE id=?').run(linkedId);
  assert.deepEqual(source.exportActive(16).catalog.entries.map(entry => entry.id), [alertId]);
  assert.deepEqual(source.read(), readBeforeExport);

  const [base] = readPack('srd51-items.json').entries;
  const item = { ...base, id: 'test:item:feat-reference', links: [grapplerId] };
  db.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)').run(linkedId, JSON.stringify(altered));
  source.catalog.importEntries({ schemaVersion: 1, entries: [item] }, { apply: true });
  source.addInventory({ ...header(source), catalogId: item.id, quantity: 1 });
  const inventoryRead = source.read();
  assert.throws(() => source.exportActive(16), { status: 409, message: 'Связанная карточка приобретённой черты не прошла проверку: ' + grapplerId });
  assert.deepEqual(source.read(), inventoryRead);
  replace.run(JSON.stringify(linked), linkedId);
  const repaired = source.exportActive(16);
  assert.deepEqual(repaired.inventory, [{ catalogId: item.id, quantity: 1 }]);
  assert.ok(repaired.catalog.entries.some(entry => entry.id === grapplerId));
});

test('missing and personal same-ID cards fail the canonical command but the manual choice is available', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => store.close());
  prepare(store);
  const change = advancement(store, { feat: { catalogId: grapplerId } });
  const before = store.read();
  assert.throws(() => store.advanceCharacter(change), { status: 409 });
  const privateCard = { ...featPack.entries.find(entry => entry.id === grapplerId), links: [], text: 'Тестовое правило ведущего.' };
  store.catalog.importEntries({ schemaVersion: 1, entries: [privateCard] }, { apply: true });
  assert.deepEqual(advancementView(store.read(), 'fighter', lookup(store)).featOptions, []);
  assert.throws(() => store.advanceCharacter(change), { status: 409 });
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { catalogId: 'legacy:2014:mechanic:feat-unknown' } })), { status: 422 });
  assert.throws(() => store.advanceCharacter(advancement(store, { feat: { name: 'Вручную' }, increases: {} })), { status: 422 });
  assert.deepEqual(store.read().state, before.state);
  assert.equal(store.read().characterSheet.level, 5);
  const manual = store.advanceCharacter(advancement(store, { feat: { name: ' '.repeat(120) + 'Знак ветра  ', agreedWithGm: true } }));
  assert.deepEqual(manual.classFeats, [{ classId: 'fighter', classLevel: 6, name: 'Знак ветра', catalogId: null, agreedWithGm: true }]);
});

test('one transaction protects feat history, schema capability, receipt and rollback on a late failure', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-history-'));
  const filename = join(directory, 'fixture.sqlite');
  const store = openStore(filename, { classAdvancement: true, featWrites: true });
  const db = new DatabaseSync(filename);
  t.after(() => { db.close(); store.close(); rmSync(directory, { recursive: true, force: true }); });
  prepare(store);
  install(store);
  const before = store.read();
  const command = advancement(store, { feat: { catalogId: grapplerId } });
  db.exec("CREATE TRIGGER fail_feat_audit BEFORE INSERT ON advancement_changes BEGIN SELECT RAISE(ABORT,'late feat audit'); END");
  assert.throws(() => store.advanceCharacter(command), /late feat audit/);
  assert.deepEqual(store.read(), before);
  const marker = other => other.prepare('SELECT version FROM class_advancement_schema').get().version;
  assert.equal(marker(db), 1);
  db.exec('DROP TRIGGER fail_feat_audit');
  assert.equal(store.advanceCharacter(command).classFeats.length, 1);
  assert.equal(marker(db), 17);
  const backupPath = join(directory, 'backup.sqlite');
  await store.backup(backupPath);
  const restored = openStore(backupPath, { classAdvancement: true, featWrites: true });
  try {
    assert.deepEqual(restored.read(), store.read());
    assert.equal(restored.advanceCharacter(command).replayed, true);
  } finally { restored.close(); }
  const oldMarker = new DatabaseSync(backupPath);
  oldMarker.exec('UPDATE class_advancement_schema SET version=16');
  oldMarker.close();
  assert.throws(() => openStore(backupPath, { classAdvancement: true, featWrites: true }), { status: 409 });
});

test('the compatibility release reads existing feat history with acquisition paused', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-paused-'));
  const filename = join(directory, 'fixture.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const writer = openStore(filename, { classAdvancement: true, featWrites: true });
  let first, saved, transfer;
  try {
    prepare(writer);
    install(writer);
    first = advancement(writer, { feat: { catalogId: grapplerId } });
    saved = writer.advanceCharacter(first);
    transfer = writer.exportActive(15);
  } finally { writer.close(); }
  const paused = openStore(filename, { classAdvancement: true });
  try {
    assert.equal(paused.read().advancementFeatsEnabled, undefined);
    assert.deepEqual(paused.read().classFeats, saved.classFeats);
    assert.deepEqual(paused.exportActive(15).advancement, transfer.advancement);
    assert.equal(paused.advanceCharacter(first).replayed, true);
    assert.throws(() => paused.importActive({ mutationId: randomUUID(), expectedRevision: paused.read().revision, destination: 'new-campaign', file: transfer }), { status: 403 });
    paused.advanceCharacter(advancement(paused));
    assert.equal(advancementView(paused.read(), 'fighter', lookup(paused)).featOptions, undefined);
    const before = paused.read();
    assert.throws(() => paused.advanceCharacter(advancement(paused, { feat: { name: 'Пробный выбор' } })), { status: 403 });
    assert.deepEqual(paused.read(), before);
    const gains = { str: 2, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    assert.deepEqual(paused.advanceCharacter(advancement(paused, { increases: gains })).classFeats, saved.classFeats);
  } finally { paused.close(); }
});

test('server startup accepts feat acquisition only with class advancement explicitly enabled', () => {
  assert.equal(startupOptions({ database: ':memory:' }).featWrites, undefined);
  assert.equal(startupOptions({ database: ':memory:', classAdvancement: '1', featWrites: '1' }).featWrites, true);
  assert.throws(() => startupOptions({ database: ':memory:', featWrites: '1' }), /SKAZ_ADVANCEMENT_FEATS/);
  assert.throws(() => startupOptions({ database: ':memory:', classAdvancement: '1', featWrites: 'yes' }), /SKAZ_ADVANCEMENT_FEATS/);
});

test('pausing acquisition still allows replay of a previously accepted feat transfer', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-feat-import-replay-'));
  const filename = join(directory, 'fixture.sqlite');
  const source = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(filename, { classAdvancement: true, featWrites: true });
  t.after(() => { source.close(); rmSync(directory, { recursive: true, force: true }); });
  let command, saved;
  try {
    prepare(source);
    install(source);
    source.advanceCharacter(advancement(source, { feat: { catalogId: grapplerId } }));
    command = { mutationId: randomUUID(), expectedRevision: receiver.read().revision, destination: 'new-campaign', file: source.exportActive(15) };
    saved = receiver.importActive(command);
  } finally { receiver.close(); }
  const paused = openStore(filename, { classAdvancement: true });
  try {
    const replay = paused.importActive(command);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.advancement, saved.advancement);
    assert.equal(replay.revision, saved.revision);
    const before = paused.read();
    assert.throws(() => paused.importActive({ ...command, mutationId: randomUUID(), expectedRevision: before.revision }), { status: 403 });
    assert.deepEqual(paused.read(), before);
  } finally { paused.close(); }
});

test('protected v16 import preserves both manual feat choices and only the owner can replay while acquisition is paused', t => {
  const directory = mkdtempSync(join(tmpdir(), 'skaz-manual-feat-protected-import-'));
  const filename = join(directory, 'restored.sqlite');
  const source = openStore(':memory:', { classAdvancement: true, featWrites: true });
  const receiver = openStore(filename, { classAdvancement: true, featWrites: true });
  const ownerId = 'synthetic-manual-feat-owner';
  const otherId = 'synthetic-manual-feat-neighbor';
  const viewId = 'manual-feat-import-window';
  t.after(() => { source.close(); rmSync(directory, { recursive: true, force: true }); });

  let request, saved, otherBefore;
  const manualChoices = [
    { name: 'Страж мостов', agreedWithGm: false },
    { name: 'Знак ветра', agreedWithGm: true },
  ];
  try {
    prepare(source);
    source.advanceCharacter(advancement(source, { feat: manualChoices[0] }));
    source.advanceCharacter(advancement(source));
    source.advanceCharacter(advancement(source, { feat: manualChoices[1] }));
    const file = source.exportActive(16);
    assert.deepEqual(file.advancement.events.filter(event => event.feat).map(({feat}) => feat), manualChoices);
    assert.equal(file.catalog.entries.length, 0);

    const first = receiver.read();
    receiver.access.apply({ action: 'bootstrap-owner', userId: ownerId, displayName: 'Synthetic owner',
      campaignId: first.context.campaignId, characterId: first.context.characterId });
    const second = receiver.createCampaign({ mutationId: randomUUID(), expectedRevision: first.revision,
      state: { ...first.state, profile: { ...first.state.profile, name: 'Вымышленный сосед' } } });
    receiver.access.apply({ action: 'bootstrap-owner', userId: otherId, displayName: 'Synthetic neighbor',
      campaignId: second.context.campaignId, characterId: second.context.characterId });

    const owner = receiver.forUser(ownerId, viewId, { write: true });
    const other = receiver.forUser(otherId, viewId, { write: true });
    otherBefore = other.read();
    request = { mutationId: randomUUID(), expectedRevision: owner.read().revision, destination: 'new-campaign', file };
    saved = owner.importActive(request);
    assert.equal(saved.revision, request.expectedRevision + 1);
    assert.deepEqual(saved.classFeats, manualChoices.map((feat, index) => ({
      ...feat, classId: 'fighter', classLevel: index === 0 ? 6 : 8, catalogId: null,
    })));
    assert.deepEqual(other.read().context, otherBefore.context);
    assert.deepEqual(other.read().state, otherBefore.state);
  } finally { receiver.close(); }

  const paused = openStore(filename, { classAdvancement: true });
  try {
    const owner = paused.forUser(ownerId, viewId, { write: true });
    assert.equal(owner.read().advancementFeatsEnabled, undefined);
    const replay = owner.importActive(request);
    assert.equal(replay.replayed, true);
    assert.equal(replay.revision, saved.revision);
    assert.deepEqual(replay.affectedContext, saved.affectedContext);
    assert.deepEqual(replay.classFeats, saved.classFeats);
    assert.deepEqual(owner.exportActive(16).advancement, request.file.advancement);
    assert.equal(owner.history().filter(row => row.mutationId === request.mutationId).length, 1);

    const changed = structuredClone(request);
    changed.file.advancement.events.find(event => event.feat).feat.agreedWithGm = true;
    const before = owner.read();
    assert.throws(() => owner.importActive(changed), { status: 409 });
    assert.throws(() => owner.importActive({
      ...request, mutationId: randomUUID(), expectedRevision: before.revision,
    }), { status: 403 });
    assert.throws(() => paused.forUser(ownerId, 'manual-feat-other-window', { write: true }).importActive(request), { status: 409 });
    assert.throws(() => paused.forUser(ownerId, viewId).importActive(request), { status: 403 });

    const other = paused.forUser(otherId, viewId, { write: true });
    assert.throws(() => other.importActive(request), { status: 404 });
    assert.throws(() => other.selectContext({
      mutationId: randomUUID(), expectedRevision: other.read().revision, context: saved.context,
    }), { status: 404 });
    assert.deepEqual(other.read().context, otherBefore.context);
    assert.deepEqual(other.read().state, otherBefore.state);
    assert.deepEqual(owner.read(), before);
  } finally { paused.close(); }
});

test('campaign and ancestry prerequisites are displayed from the checked reference, and elemental repeat stays available', t => {
  const store = openStore(':memory:', { classAdvancement: true, featWrites: true });
  t.after(() => store.close());
  prepare(store);
  const elemental = 'legacy:2014:mechanic:feat-elemental-adept';
  const scion = 'legacy:2014:mechanic:feat-scion-of-the-outer-planes';
  const dragon = 'legacy:2014:mechanic:feat-dragon-fear';
  const normal = 'legacy:2014:mechanic:feat-lucky';
  const packs = ['phb-feats-first','phb-feats-remaining','planar-feats','xgte-feats'];
  const ids = new Set([elemental, scion, dragon, normal]);
  const entries = packs.flatMap(name => readPack('legacy-2014-' + name + '.json').entries).filter(card => ids.has(card.id));
  store.catalog.importEntries({ schemaVersion: 1, entries }, { apply: true, withBundledLinks: true });

  const options = () => new Map(advancementView(store.read(), 'fighter', lookup(store)).featOptions.map(feat => [feat.id, feat]));
  const first = options();
  assert.equal(first.get(scion).requirement, 'Требование: кампания Planescape.');
  assert.equal(first.get(dragon).requirement, 'Требование: драконорождённый.');
  assert.ok(first.get(scion).text.startsWith(first.get(scion).requirement + ' Выбери тип плана.'));
  assert.deepEqual(first.get(scion).warnings, []);
  assert.equal(first.get(normal).requirement, undefined);
  assert.deepEqual(first.get(elemental).warnings, []);

  store.advanceCharacter(advancement(store, { feat: { catalogId: elemental } }));
  store.advanceCharacter(advancement(store));
  assert.match(options().get(elemental).warnings[0], /повторно для другого типа урона/);
  const command = advancement(store, { feat: { catalogId: elemental } });
  const result = store.advanceCharacter(command);
  assert.deepEqual(result.classFeats.map(feat => [feat.catalogId, feat.agreedWithGm]), [[elemental, false], [elemental, false]]);
  assert.equal(store.advanceCharacter(command).replayed, true);
});
